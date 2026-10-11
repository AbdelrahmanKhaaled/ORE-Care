import { describe, expect, it } from 'vitest';

import { SlidingWindowRateLimiter } from '@/common/utils/rate-limiter.js';

const rule = { limit: 3, windowMs: 1_000 };

function createLimiter(maxKeys?: number) {
  let now = 10_000;
  const limiter = new SlidingWindowRateLimiter(() => now, maxKeys);
  return { limiter, advance: (ms: number) => (now += ms) };
}

describe('SlidingWindowRateLimiter', () => {
  it('allows hits up to the limit and reports when the next one is possible', () => {
    const { limiter, advance } = createLimiter();
    for (let i = 0; i < 3; i += 1) {
      expect(limiter.consume([{ key: 'a', rule }])).toEqual({ allowed: true });
      advance(100);
    }
    expect(limiter.consume([{ key: 'a', rule }])).toEqual({ allowed: false, retryAfterMs: 700 });
  });

  it('slides the window instead of resetting it all at once', () => {
    const { limiter, advance } = createLimiter();
    limiter.consume([{ key: 'a', rule }]);
    advance(600);
    limiter.consume([{ key: 'a', rule }]);
    limiter.consume([{ key: 'a', rule }]);
    advance(401);
    expect(limiter.consume([{ key: 'a', rule }]).allowed).toBe(true);
    expect(limiter.consume([{ key: 'a', rule }]).allowed).toBe(false);
  });

  it('records nothing when any key in the group is over its limit', () => {
    const { limiter } = createLimiter();
    for (let i = 0; i < 3; i += 1) limiter.consume([{ key: 'ip', rule }]);

    expect(limiter.consume([{ key: 'phone', rule }, { key: 'ip', rule }]).allowed).toBe(false);
    for (let i = 0; i < 3; i += 1) {
      expect(limiter.consume([{ key: 'phone', rule }]).allowed).toBe(true);
    }
  });

  it('refunds and resets keys', () => {
    const { limiter } = createLimiter();
    for (let i = 0; i < 3; i += 1) limiter.consume([{ key: 'a', rule }]);
    limiter.refund('a');
    expect(limiter.consume([{ key: 'a', rule }]).allowed).toBe(true);
    limiter.reset('a');
    expect(limiter.size).toBe(0);
  });

  it('bounds memory by evicting the oldest keys', () => {
    const { limiter } = createLimiter(2);
    limiter.consume([{ key: 'a', rule }]);
    limiter.consume([{ key: 'b', rule }]);
    limiter.consume([{ key: 'c', rule }]);
    expect(limiter.size).toBe(2);
  });
});
