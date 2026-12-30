import { describe, expect, it } from 'vitest';

import { momentsOf, periodOf, rate, seriesOf, suppress } from '@/modules/skin-intelligence/periods.js';
import { rangeQuerySchema } from '@/modules/skin-intelligence/skin-intelligence.validation.js';

const now = new Date('2027-03-15T23:30:00Z');

describe('periods', () => {
  it('covers the last 30 whole UTC days unless asked otherwise', () => {
    const period = periodOf({}, now);
    expect(period).toEqual({ from: '2027-02-14', to: '2027-03-15', interval: 'day', timezone: 'UTC' });
    expect(momentsOf(period)).toEqual({ since: new Date('2027-02-14T00:00:00Z'), until: new Date('2027-03-16T00:00:00Z') });
  });

  it('changes to weeks after a quarter, unless told not to', () => {
    expect(periodOf({ from: '2027-01-01', to: '2027-04-02' }, now).interval).toBe('day');
    expect(periodOf({ from: '2027-01-01', to: '2027-04-03' }, now).interval).toBe('week');
    expect(periodOf({ from: '2027-01-01', to: '2027-12-31', interval: 'day' }, now).interval).toBe('day');
  });

  it('tells unknown days from quiet days', () => {
    const period = periodOf({ from: '2027-03-01', to: '2027-03-04' }, now);
    const rows = [{ day: '2027-03-03', views: 5 }];
    expect(seriesOf(period, ['views'], rows, '2027-03-02')).toEqual([{ start: '2027-03-01', views: null }, { start: '2027-03-02', views: 0 }, { start: '2027-03-03', views: 5 }, { start: '2027-03-04', views: 0 }]);
    expect(seriesOf(period, ['views'], [], null).every((point) => point.views === null)).toBe(true);
  });

  it('adds days up to weeks that start on Monday, across a new year', () => {
    const period = periodOf({ from: '2026-12-30', to: '2027-01-05', interval: 'week' }, now);
    const rows = [{ day: '2026-12-30', n: 1 }, { day: '2027-01-03', n: 2 }, { day: '2027-01-04', n: 4 }];
    expect(seriesOf(period, ['n'], rows, '2026-01-01')).toEqual([{ start: '2026-12-28', n: 3 }, { start: '2027-01-04', n: 4 }]);
  });

  it('refuses dates that do not exist, half a range, a reversed one and more than a year', () => {
    const valid = (query: object) => rangeQuerySchema.safeParse(query).success;
    expect(valid({})).toBe(true);
    expect(valid({ from: '2028-02-29', to: '2028-02-29' })).toBe(true);
    expect(valid({ from: '2027-01-01', to: '2028-01-01' })).toBe(true);
    for (const bad of [{ from: '2027-02-29', to: '2027-03-01' }, { from: '2027-01-01' }, { to: '2027-01-01' }, { from: '2027-01-02', to: '2027-01-01' }, { from: '2027-01-01', to: '2028-01-02' }, { from: '1-1-2027', to: '2027-01-02' }]) {
      expect(valid(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('rates and small groups', () => {
  it('has no rate without a whole', () => {
    expect([rate(0, 0), rate(0, 4), rate(1, 3)]).toEqual([null, 0, 0.3333]);
  });

  it('hides small groups, and a second one when the first could be worked out', () => {
    const counts = (...list: number[]) => suppress(list.map((count) => ({ count }))).map((row) => row.count);
    expect(counts(50, 30, 20)).toEqual([50, 30, 20]);
    expect(counts(50, 30, 9)).toEqual([50, null, null]);
    expect(counts(50, 3, 9)).toEqual([50, null, null]);
    expect(counts(50, 10, 0)).toEqual([50, 10, 0]);
    expect(counts(4)).toEqual([null]);
    expect(counts()).toEqual([]);
  });
});
