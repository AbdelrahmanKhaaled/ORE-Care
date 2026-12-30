import { AppError } from '../../common/errors/AppError.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { BackgroundJobStatus } from '../../generated/prisma/enums.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import type { FeatureFlags } from '../features/features.js';
import { JobType, jobWorkerConfigFromEnv, type JobQueue } from '../jobs/job-queue.js';
import type { RecommendationRefreshService } from '../recommendations/refresh.service.js';
import type { JobListQuery } from './skin-intelligence.validation.js';

/** The only jobs that can be seen and retried here. Orders and shipments have their own screens and permissions. */
const OWN_JOBS = [JobType.RECOMMENDATION_REFRESH, JobType.ROUTINE_REMINDER] as const;
/** A job that has been due for this long is not being picked up. */
const OVERDUE_MS = 10 * 60_000;

/**
 * Whether the background work behind skin intelligence is running. Job payloads name a customer's routine, so they are never
 * returned; neither is the text of an error that could repeat them.
 */
export class IntelligenceOperationsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly jobs: JobQueue,
    private readonly refresher: RecommendationRefreshService,
    private readonly features: FeatureFlags,
    private readonly audit: AuditService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async health() {
    const now = this.now();
    const types = [...OWN_JOBS];
    const [refresh, byStatus, overdue, expired, reminders, counters, sections] = await Promise.all([
      this.refresher.status(),
      this.prisma.backgroundJob.groupBy({ by: ['type', 'status'], where: { type: { in: types } }, _count: true }),
      this.prisma.backgroundJob.groupBy({ by: ['type'], where: { type: { in: types }, status: 'PENDING', runAt: { lt: new Date(now.getTime() - OVERDUE_MS) } }, _count: true }),
      this.prisma.backgroundJob.groupBy({ by: ['type'], where: { type: { in: types }, status: 'PROCESSING', lockedUntil: { lt: now } }, _count: true }),
      this.prisma.backgroundJob.aggregate({ where: { type: JobType.ROUTINE_REMINDER, status: 'PENDING' }, _min: { runAt: true } }),
      this.prisma.skinIntelligenceCounter.aggregate({ _max: { updatedAt: true } }),
      this.prisma.recommendationSectionDaily.aggregate({ _max: { computedAt: true, day: true } }),
    ]);
    const queues = types.map((type) => {
      const of = (status: BackgroundJobStatus) => byStatus.find((row) => row.type === type && row.status === status)?._count ?? 0;
      return {
        type, waiting: of('PENDING'), running: of('PROCESSING'), done: of('SUCCEEDED'), failed: of('DEAD'), cancelled: of('CANCELLED'),
        overdue: overdue.find((row) => row.type === type)?._count ?? 0,
        /** Started by a server that is gone. The next free one takes them over. */
        interrupted: expired.find((row) => row.type === type)?._count ?? 0,
      };
    });
    const { lastError: _lastError, ...totals } = refresh;
    const attention = [
      ...(this.jobs.paused ? (['JOBS_PAUSED'] as const) : []),
      ...(refresh.stale ? (['TOTALS_STALE'] as const) : []),
      ...(refresh.failuresSince > 0 ? (['REFRESH_FAILING'] as const) : []),
      ...(queues.some((queue) => queue.failed > 0) ? (['JOBS_FAILED'] as const) : []),
      ...(queues.some((queue) => queue.overdue > 0) ? (['JOBS_OVERDUE'] as const) : []),
    ];
    return {
      checkedAt: now,
      attention,
      features: { skinRoutine: this.features.skinRoutine, personalizedRecommendations: this.features.personalizedRecommendations },
      refresh: { ...totals, failed: refresh.failuresSince > 0 },
      queues,
      reminders: { nextAt: reminders._min.runAt },
      analytics: { sectionsComputedAt: sections._max.computedAt, sectionsLastDay: sections._max.day?.toISOString().slice(0, 10) ?? null, countersUpdatedAt: counters._max.updatedAt },
      /** Of the server that answered. Other servers can be set differently. */
      worker: { paused: this.jobs.paused, polling: jobWorkerConfigFromEnv().enabled },
    };
  }

  async listJobs({ type, status, page, limit }: JobListQuery) {
    const where = { type: type ?? { in: [...OWN_JOBS] }, ...(status && { status }) };
    const [rows, total] = await Promise.all([
      this.prisma.backgroundJob.findMany({
        where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit,
        select: { id: true, type: true, status: true, runAt: true, attempts: true, maxAttempts: true, lastError: true, updatedAt: true, completedAt: true },
      }),
      this.prisma.backgroundJob.count({ where }),
    ]);
    return {
      items: rows.map(({ lastError, ...row }) => ({ ...row, note: noteOf(lastError), retryable: row.status === 'DEAD' })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  /** Puts a failed job back in the queue. The queue makes sure that it runs once, and a reminder that is too late is skipped. */
  async retry(id: string, audit: AuditActorContext) {
    const job = await this.prisma.backgroundJob.findUnique({ where: { id }, select: { type: true, status: true } });
    if (!job || !(OWN_JOBS as readonly string[]).includes(job.type)) throw AppError.notFound('Job not found');
    if (job.status !== 'DEAD') throw AppError.conflict('Only a failed job can be retried.', { reason: 'JOB_NOT_RETRYABLE', status: job.status });
    await this.jobs.retry(id, { keepRunAt: job.type === JobType.ROUTINE_REMINDER });
    await this.audit.log({ ...audit, action: 'INTELLIGENCE_JOB_RETRIED', module: 'SETTINGS', entityType: 'BackgroundJob', entityId: id, oldValue: { status: job.status }, newValue: { type: job.type } });
    return { message: 'The job will run again shortly' };
  }
}

/** Outcome codes are safe to show. The text of an unexpected error stays in the server log. */
const noteOf = (error: string | null) => (error === null ? null : /^[A-Z][A-Z_]*$/.test(error) ? error : 'ERROR');
