import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AgeRange } from '../../generated/prisma/enums.js';
import { BEHAVIOUR_NOTICE_VERSIONS } from '../skin-questionnaire/questionnaire.catalogue.js';
import { ageRangeFromBirthDate } from './skin-answers.js';
import { eraseBehaviour } from './skin-data-erasure.js';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Whether what a customer does in the shop may be recorded and used for them. Everything that is not clearly allowed is not:
 * under 18, an unknown age, no choice yet, and a choice made before the notice mentioned activity.
 */
export type ActivityPermission = 'ALLOWED' | 'AGE_RESTRICTED' | 'NOT_ALLOWED' | 'NOTICE_OUTDATED';

/** An unknown age is not an adult's. Only adults get anything that is chosen for them personally, whatever they agreed to. */
export const isAdult = (age: AgeRange | null): boolean => age !== null && age !== 'UNDER_18';

export function activityPermissionFor(age: AgeRange | null, consent: { granted: boolean; noticeVersion: string } | null | undefined): ActivityPermission {
  if (!isAdult(age)) return 'AGE_RESTRICTED';
  if (!consent?.granted) return 'NOT_ALLOWED';
  return BEHAVIOUR_NOTICE_VERSIONS.has(consent.noticeVersion) ? 'ALLOWED' : 'NOTICE_OUTDATED';
}

/** The account's date of birth when there is one, otherwise the answer in the skin profile. Never guessed from anything else. */
export async function ageOf(db: Db, userId: string): Promise<AgeRange | null> {
  const [account, profile] = await Promise.all([
    db.userProfile.findUnique({ where: { userId }, select: { dateOfBirth: true } }),
    db.skinProfile.findUnique({ where: { userId }, select: { currentResponse: { select: { ageRange: true } } } }),
  ]);
  return ageRangeFromBirthDate(account?.dateOfBirth) ?? profile?.currentResponse.ageRange ?? null;
}

const latestConsent = (db: Db, userId: string) =>
  db.skinPersonalizationConsent.findFirst({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { granted: true, noticeVersion: true } });

export async function activityPermission(db: Db, userId: string): Promise<ActivityPermission> {
  const [consent, age] = await Promise.all([latestConsent(db, userId), ageOf(db, userId)]);
  return activityPermissionFor(age, consent);
}

/** Said yes to the current kind of notice, whatever the age. Tells a customer apart who only has to say how old they are. */
export async function agreedToActivity(db: Db, userId: string): Promise<boolean> {
  const consent = await latestConsent(db, userId);
  return consent !== null && consent.granted && BEHAVIOUR_NOTICE_VERSIONS.has(consent.noticeVersion);
}

/**
 * Call after anything that can change the known age, in the same transaction and under the customer's lock. A stored row that
 * names a customer therefore always belongs to an adult who agreed, and totals need no further check.
 */
export async function eraseBehaviourUnlessAdult(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  if (!isAdult(await ageOf(tx, userId))) await eraseBehaviour(tx, userId);
}
