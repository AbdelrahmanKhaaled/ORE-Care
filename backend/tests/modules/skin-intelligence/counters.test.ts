import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OperationalCounters } from '@/modules/skin-intelligence/counters.js';

const setup = () => {
  const written: unknown[][] = [];
  const execute = vi.fn(async (query: { values: unknown[] }) => { written.push(query.values); return 1; });
  let now = new Date('2027-03-15T23:59:58Z');
  const counters = new OperationalCounters({ $executeRaw: execute } as never, () => now);
  return { counters, written, execute, at: (value: string) => { now = new Date(value); } };
};

describe('operational counters', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('collects events and writes them together, never during the request', async () => {
    const { counters, written, execute } = setup();
    counters.add('ROUTINE_REQUEST', 'COMPLETE');
    counters.add('ROUTINE_REQUEST', 'COMPLETE', 2);
    counters.add('ROUTINE_REQUEST', 'PARTIAL', 0);
    expect(execute).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(written).toHaveLength(1);
    expect(written[0]!.slice(0, 4)).toEqual(['2027-03-15', 'ROUTINE_REQUEST', 'COMPLETE', 3]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('keeps the day on which something happened, not the day it is written', async () => {
    const { counters, written, at } = setup();
    counters.add('ROUTINE_REQUEST', 'COMPLETE');
    at('2027-03-16T00:00:03Z');
    counters.add('ROUTINE_REQUEST', 'COMPLETE');
    await counters.flush();
    expect(written[0]!.filter((value) => typeof value === 'string' && value.startsWith('2027'))).toEqual(['2027-03-15', '2027-03-16']);
  });

  it('keeps what could not be saved and does not count it twice', async () => {
    const { counters, written, execute } = setup();
    execute.mockRejectedValueOnce(new Error('database gone'));
    counters.add('ROUTINE_BLOCKED', 'ALLERGIES_UNKNOWN', 2);
    await expect(counters.flush()).resolves.toBeUndefined();
    counters.add('ROUTINE_BLOCKED', 'ALLERGIES_UNKNOWN');
    await counters.flush();
    expect(written).toHaveLength(1);
    expect(written[0]![3]).toBe(3);
  });
});
