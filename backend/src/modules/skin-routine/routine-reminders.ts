import type { Prisma } from '../../generated/prisma/client.js';
import type { CountEvent } from '../skin-intelligence/counters.js';
import { JobType, type JobOutcome, type JobQueue, type JobRecord } from '../jobs/job-queue.js';
import { notificationEventKey, type NotificationPublisher } from '../notifications/notification-events.js';
import { isDueOn, localMoment, nextOccurrence } from './routine-schedule.js';
import { PERIODS, type Period } from './routine-template.js';
import type { RoutineRecord, RoutineRepository, Tx } from './routine.repository.js';
import type { Assessment } from './routine-validity.js';

interface ReminderPayload {
  routineId: string;
  period: Period;
  revision: number;
}

const timeOf = (routine: Pick<RoutineRecord, 'morningTime' | 'eveningTime'>, period: Period) => (period === 'MORNING' ? routine.morningTime : routine.eveningTime);

/**
 * Reminders on the existing durable queue. One waiting job per routine and period; after each run it is moved to the next
 * day. Every change of the schedule or the active routine raises `reminderRevision`, which ends the jobs made before it.
 */
export class RoutineReminders {
  constructor(
    private readonly repository: RoutineRepository,
    private readonly jobs: JobQueue,
    private readonly notifications: NotificationPublisher,
    private readonly assess: (routine: RoutineRecord) => Promise<Assessment>,
    /** Under the customer's lock: the account exists and suggestions are still allowed. */
    private readonly stillAllowed: (userId: string, tx: Tx) => Promise<boolean>,
    private readonly released: boolean,
    /** After this a reminder (server down, long queue) is skipped rather than sent at an odd time. */
    private readonly maxDelayMs: () => Promise<number>,
    private readonly count: CountEvent,
  ) {
    jobs.register(JobType.ROUTINE_REMINDER, (job, { now }) => this.run(job, now));
  }

  /** Call inside the transaction that saved the routine or its schedule. */
  async schedule(routine: RoutineRecord, now: Date, tx: Tx): Promise<void> {
    if (!routine.remindersEnabled || !routine.timezone) return;
    for (const period of PERIODS) {
      const time = timeOf(routine, period);
      if (!time || !routine.steps.some((step) => step.period === period && step.productId)) continue;
      const payload: ReminderPayload = { routineId: routine.id, period, revision: routine.reminderRevision };
      const key = `routine-reminder:${routine.id}:${period}:${routine.reminderRevision}`;
      await this.jobs.enqueue(JobType.ROUTINE_REMINDER, key, payload as unknown as Prisma.InputJsonValue, { runAt: nextOccurrence(time, routine.timezone, now), maxAttempts: 5 }, tx);
    }
  }

  private async run(job: JobRecord, now: Date): Promise<JobOutcome> {
    const { routineId, period, revision } = job.payload as unknown as ReminderPayload;
    const ended = (reason: string): JobOutcome => ({ kind: 'done', result: { ended: reason } });
    const routine = await this.repository.findById(routineId);
    if (!routine || !routine.activeUserId || !routine.remindersEnabled || routine.reminderRevision !== revision) return ended('REPLACED');
    if (routine.user.deletedAt || routine.user.status !== 'ACTIVE') return ended('ACCOUNT');
    const time = timeOf(routine, period);
    if (!time || !routine.timezone) return ended('NO_TIME');

    let note: string;
    try {
      note = await this.send(routine, period, job.runAt, now, routine.timezone);
    } catch (error) {
      this.count('ROUTINE_REMINDER', 'FAILED');
      throw error;
    }
    this.count('ROUTINE_REMINDER', note);
    return { kind: 'reschedule', runAt: nextOccurrence(time, routine.timezone, now), note, repeats: true };
  }

  private async send(routine: RoutineRecord, period: Period, due: Date, now: Date, timezone: string): Promise<string> {
    if (!this.released) return 'FEATURE_OFF';
    if (now.getTime() - due.getTime() > (await this.maxDelayMs())) return 'SKIPPED_LATE';
    const { date, weekday } = localMoment(due, timezone);
    if (!routine.steps.some((step) => step.period === period && step.productId && isDueOn(step, weekday))) return 'NOTHING_DUE';
    // Never remind anyone of products that are under review, or after they withdrew permission.
    if ((await this.assess(routine)).state === 'NEEDS_REVIEW') return 'NEEDS_REVIEW';

    const morning = period === 'MORNING';
    const sent = await this.notifications.notify!({
      userId: routine.userId,
      type: 'ROUTINE',
      title: morning ? 'Morning routine' : 'Evening routine',
      message: `It is time for your ${morning ? 'morning' : 'evening'} routine. Open ORE Care to see your steps.`,
      template: { key: morning ? 'ROUTINE_REMINDER_MORNING' : 'ROUTINE_REMINDER_EVENING' },
      data: { event: 'ROUTINE_REMINDER', routineId: routine.id, period },
      // One per routine, period and day, however often the job runs.
      eventKey: notificationEventKey('ROUTINE_REMINDER', `${routine.id}:${period}:${date}`, routine.userId),
    }, async (tx) => {
      // Deleting, turning off or changing the routine takes the same lock: it is either seen here or removes what was stored.
      if (!(await this.stillAllowed(routine.userId, tx))) return false;
      const latest = await this.repository.findActive(routine.userId, tx);
      return latest?.id === routine.id && latest.remindersEnabled && latest.reminderRevision === routine.reminderRevision;
    });
    return sent ? 'SENT' : 'CHANGED_MEANWHILE';
  }
}
