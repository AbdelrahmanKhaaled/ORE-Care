export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export interface RateLimitCheck {
  key: string;
  rule: RateLimitRule;
}

export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterMs: number };

const PRUNE_EVERY_OPERATIONS = 1_000;

/**
 * In-process sliding-window limiter. Every method is synchronous, so a check and the hit it
 * records cannot interleave with another request on the same Node.js process.
 */
export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private longestWindowMs = 0;
  private operations = 0;

  constructor(
    private readonly now: () => number = () => Date.now(),
    private readonly maxKeys = 100_000,
  ) {}

  /** Records one hit against every key only if all of them are under their limit. */
  consume(checks: readonly RateLimitCheck[]): RateLimitDecision {
    const now = this.now();
    this.maybePrune(now);

    let retryAfterMs = 0;
    for (const { key, rule } of checks) {
      this.longestWindowMs = Math.max(this.longestWindowMs, rule.windowMs);
      const recent = this.recentHits(key, rule.windowMs, now);
      if (recent.length >= rule.limit) {
        retryAfterMs = Math.max(retryAfterMs, recent[0]! + rule.windowMs - now);
      }
    }
    if (retryAfterMs > 0) return { allowed: false, retryAfterMs };

    for (const { key } of checks) {
      const recent = this.hits.get(key) ?? [];
      recent.push(now);
      this.hits.set(key, recent);
    }
    this.enforceKeyLimit();
    return { allowed: true };
  }

  /** Gives back the most recent hit for a key, e.g. after the guarded action succeeded. */
  refund(key: string): void {
    const recent = this.hits.get(key);
    if (!recent) return;
    recent.pop();
    if (recent.length === 0) this.hits.delete(key);
  }

  reset(key: string): void {
    this.hits.delete(key);
  }

  get size(): number {
    return this.hits.size;
  }

  private recentHits(key: string, windowMs: number, now: number): number[] {
    const recent = (this.hits.get(key) ?? []).filter((timestamp) => timestamp > now - windowMs);
    if (recent.length > 0) this.hits.set(key, recent);
    else this.hits.delete(key);
    return recent;
  }

  private maybePrune(now: number): void {
    this.operations += 1;
    if (this.operations % PRUNE_EVERY_OPERATIONS !== 0) return;
    for (const [key, recent] of this.hits) {
      const newest = recent[recent.length - 1];
      if (newest === undefined || newest <= now - this.longestWindowMs) this.hits.delete(key);
    }
  }

  private enforceKeyLimit(): void {
    while (this.hits.size > this.maxKeys) {
      const oldest = this.hits.keys().next().value;
      if (oldest === undefined) return;
      this.hits.delete(oldest);
    }
  }
}
