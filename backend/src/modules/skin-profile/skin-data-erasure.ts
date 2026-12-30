import { AppError } from '../../common/errors/AppError.js';
import type { Prisma } from '../../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

/**
 * Locks the customer's row. Every change to skin data takes this lock first, as account deletion does, so a save can
 * never land after a deletion it raced with. It must be the first statement of the transaction: the reads after it then
 * see everything committed before the lock was granted.
 */
export async function lockCustomer(tx: Tx, userId: string): Promise<void> {
  const rows = await tx.$queryRaw<unknown[]>`SELECT id FROM users WHERE id = ${userId} AND deleted_at IS NULL FOR UPDATE`;
  if (rows.length === 0) throw AppError.unauthorized('This account no longer exists');
}

/**
 * Waiting reminder jobs of routines that are about to go. One that a worker is running right now is left to it: it checks
 * the routine again under the customer's lock before it stores a notification.
 */
export async function discardReminderJobs(tx: Tx, routineIds: string[]): Promise<void> {
  for (const id of routineIds) {
    await tx.backgroundJob.deleteMany({ where: { type: 'ROUTINE_REMINDER', dedupeKey: { startsWith: `routine-reminder:${id}:` }, status: { not: 'PROCESSING' } } });
  }
}

/** Routines (steps cascade), their waiting reminder jobs and the reminders already sent for them. */
export async function eraseRoutines(tx: Tx, userId: string): Promise<void> {
  const reminded = await tx.routine.findMany({ where: { userId, timezone: { not: null } }, select: { id: true } });
  await discardReminderJobs(tx, reminded.map((routine) => routine.id));
  await tx.routine.deleteMany({ where: { userId } });
  await tx.notification.deleteMany({ where: { userId, type: 'ROUTINE' } });
}

/** What the customer looked at, clicked and dismissed. Totals per product stay; they contain nobody. */
export async function eraseBehaviour(tx: Tx, userId: string): Promise<void> {
  await tx.recommendationEvent.deleteMany({ where: { userId } });
}

/**
 * Everything the platform derives from or stores about a customer's skin, in deletion order. This list is the single
 * place to extend. Both "delete my skin data" and account deletion use it.
 *
 * Orders, payments and reviews are not skin data and are never touched.
 */
const SKIN_DATA: ReadonlyArray<(tx: Tx, userId: string) => Promise<unknown>> = [
  eraseRoutines,
  (tx, userId) => tx.skinProfile.deleteMany({ where: { userId } }),
  // Stored scores (including the made-up ones of earlier versions) and suggestions cascade.
  (tx, userId) => tx.aiAnalysisSession.deleteMany({ where: { userId } }),
  // Concerns, goals and allergies cascade.
  (tx, userId) => tx.skinQuestionnaireResponse.deleteMany({ where: { userId } }),
  (tx, userId) => tx.customerOwnedProduct.deleteMany({ where: { userId } }),
  eraseBehaviour,
];

export async function eraseSkinData(tx: Tx, userId: string): Promise<void> {
  for (const erase of SKIN_DATA) await erase(tx, userId);
}
