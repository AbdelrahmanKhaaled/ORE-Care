import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { PairRules, type Candidate } from '@/modules/skin-routine/routine-engine.js';
import { dayProblem, isDueOn, localMoment, nextOccurrence } from '@/modules/skin-routine/routine-schedule.js';
import { DEFAULT_TEMPLATE, effectiveComplexity, findTemplateProblems, resolveSlots, type RoutineTemplateConfig } from '@/modules/skin-routine/routine-template.js';
import { assessRoutine, type SavedRoutine } from '@/modules/skin-routine/routine-validity.js';
import { saveTemplateSchema, scheduleSchema } from '@/modules/skin-routine/routine.validation.js';

import { allowAll, candidate, context, SKIN_TYPES, STEPS, type ContextOptions } from '../../helpers/routine-fixtures.js';

describe('routine structure', () => {
  const change = (edit: (config: RoutineTemplateConfig) => void) => {
    const config = structuredClone(DEFAULT_TEMPLATE);
    edit(config);
    return findTemplateProblems(config, STEPS).map((p) => p.message);
  };
  const codes = (complexity: 'BASIC' | 'COMPLETE', path: 'STANDARD' | 'GENERAL_CARE' = 'STANDARD') =>
    resolveSlots(DEFAULT_TEMPLATE, STEPS, complexity, path).map((s) => `${s.period}${s.order} ${s.code}${s.required ? '' : '?'}`);

  it('is valid, passes its own request schema and equals version 1 in the migration', () => {
    expect(findTemplateProblems(DEFAULT_TEMPLATE, STEPS)).toEqual([]);
    expect(saveTemplateSchema.parse({ expectedVersion: 1, config: DEFAULT_TEMPLATE }).config).toEqual(DEFAULT_TEMPLATE);
    const sql = readFileSync(new URL('../../../prisma/migrations/20261230120000_skin_routines/migration.sql', import.meta.url), 'utf8');
    expect(JSON.parse(/VALUES \(1, '(.*)', 'Initial structure'\)/.exec(sql)![1]!)).toEqual(DEFAULT_TEMPLATE);
  });

  it('builds a basic, a complete and a general-care routine', () => {
    const basic = ['MORNING1 CLEANSER', 'MORNING2 MOISTURIZER', 'MORNING3 SUNSCREEN', 'NIGHT1 CLEANSER', 'NIGHT2 MOISTURIZER'];
    expect(codes('BASIC')).toEqual(basic);
    expect(codes('BASIC', 'GENERAL_CARE')).toEqual(basic);
    expect(codes('COMPLETE')).toEqual([
      'MORNING1 CLEANSER', 'MORNING2 TONER?', 'MORNING3 SERUM?', 'MORNING4 MOISTURIZER', 'MORNING5 SUNSCREEN',
      'NIGHT1 CLEANSER', 'NIGHT2 TONER?', 'NIGHT3 SERUM?', 'NIGHT4 MOISTURIZER',
    ]);
  });

  it('keeps it simple unless the customer asked for more and is on the standard path', () => {
    expect([null, 'NO_PREFERENCE', 'BASIC', 'COMPLETE'].map((p) => effectiveComplexity(p, 'STANDARD'))).toEqual(['BASIC', 'BASIC', 'BASIC', 'COMPLETE']);
    expect(effectiveComplexity('COMPLETE', 'GENERAL_CARE')).toBe('BASIC');
  });

  it.each<[string, (c: RoutineTemplateConfig) => void, string]>([
    ['an unknown step', (c) => c.morning.steps.push({ ...c.morning.steps[1]!, code: 'MASK' }), 'This step does not exist'],
    ['a step twice', (c) => c.evening.steps.push(c.evening.steps[1]!), 'A step can appear only once in the morning and once in the evening'],
    ['sunscreen in the evening', (c) => c.evening.steps.push(c.morning.steps[4]!), 'This step is not meant for the evening'],
    ['a morning without sunscreen', (c) => c.morning.steps.pop(), 'SUNSCREEN must stay a required step'],
    ['optional sunscreen', (c) => Object.assign(c.morning.steps[4]!, { basic: 'OPTIONAL' }), 'SUNSCREEN must stay a required step'],
    ['sunscreen before moisturizer', (c) => c.morning.steps.reverse(), 'Sunscreen must be the last step'],
    ['cleansing later', (c) => c.evening.steps.reverse(), 'Cleansing must be the first step'],
    ['serum for general care', (c) => Object.assign(c.morning.steps[2]!, { generalCare: true }), 'Only core steps can be offered to customers under 18 or of unknown age'],
    ['a basic routine with more than the complete one', (c) => Object.assign(c.morning.steps[1]!, { basic: 'OPTIONAL', complete: 'OFF' }), 'A complete routine cannot have fewer steps than a basic one'],
  ])('refuses %s', (_, edit, message) => expect(change(edit)).toContain(message));

  it('refuses a step that was switched off in the step list', () => {
    const problems = findTemplateProblems(DEFAULT_TEMPLATE, STEPS.map((s) => (s.code === 'SERUM' ? { ...s, isActive: false } : s)));
    expect(problems.map((p) => p.path)).toEqual(['morning.steps.2', 'evening.steps.2']);
  });
});

describe('whether a saved routine still holds', () => {
  const products = [candidate('a'), candidate('b', { step: 'MOISTURIZER' })];
  const saved: SavedRoutine = {
    profileVersion: 1, templateVersion: 1, carePath: 'STANDARD',
    steps: [{ id: '1', period: 'MORNING', productId: 'a', safetyVersion: 1 }, { id: '2', period: 'MORNING', productId: 'b', safetyVersion: 1 }, { id: '3', period: 'MORNING', productId: null, safetyVersion: null }],
  };
  const assess = ({ now = products, rules = allowAll(products), customer = {}, templateVersion = 1 }: { now?: Candidate[]; rules?: ReturnType<typeof allowAll>; customer?: ContextOptions | null; templateVersion?: number } = {}) => {
    const { state, reasons, steps } = assessRoutine(saved, {
      context: customer && context(customer), candidates: new Map(now.map((c) => [c.productId, c])), pairs: new PairRules(rules), activeSkinTypeIds: SKIN_TYPES, templateVersion,
    });
    return { state, reasons, steps: Object.fromEntries(steps) };
  };
  const replaceA = (options: Parameters<typeof candidate>[1]) => assess({ now: [candidate('a', options), products[1]!] });

  it('is current when nothing has changed', () => expect(assess()).toEqual({ state: 'CURRENT', reasons: [], steps: {} }));
  it('is not affected by stock', () => expect(replaceA({ inStock: false }).state).toBe('CURRENT'));

  it.each<[string, () => ReturnType<typeof assess>, string, string[]]>([
    ['new answers', () => assess({ customer: { profileVersion: 2 } }), 'OUTDATED', ['PROFILE_CHANGED']],
    ['another care path at the same answers', () => assess({ customer: { carePath: 'GENERAL_CARE' } }), 'OUTDATED', ['PROFILE_CHANGED']],
    ['a new structure', () => assess({ templateVersion: 2 }), 'OUTDATED', ['TEMPLATE_CHANGED']],
    ['a withdrawn approval', () => replaceA({ reasons: ['APPROVAL_STALE'] }), 'NEEDS_REVIEW', ['PRODUCT_INFORMATION_CHANGED']],
    ['changed information that was approved again', () => replaceA({ safetyVersion: 2 }), 'NEEDS_REVIEW', ['PRODUCT_INFORMATION_CHANGED']],
    ['a product that is gone', () => assess({ now: [products[1]!] }), 'NEEDS_REVIEW', ['NO_LONGER_OFFERED']],
    ['a newly declared allergy', () => assess({ now: [candidate('a', { ingredients: ['nut'] }), products[1]!], customer: { profileVersion: 2, allergies: { ingredientIds: ['nut'] } } }), 'NEEDS_REVIEW', ['NO_LONGER_MATCHES_PROFILE', 'PROFILE_CHANGED']],
    ['a withdrawn combination rule', () => assess({ rules: [] }), 'NEEDS_REVIEW', ['COMBINATION_NOT_CONFIRMED']],
    ['withdrawn permission', () => assess({ customer: { personalization: { status: 'WITHDRAWN', allowed: false } as never } }), 'NEEDS_REVIEW', ['PERSONALIZATION_NOT_ALLOWED']],
    ['a deleted profile', () => assess({ customer: null }), 'NEEDS_REVIEW', ['NO_PROFILE']],
  ])('%s', (_, run, state, reasons) => expect(run()).toMatchObject({ state, reasons }));

  it('names the step concerned', () => expect(replaceA({ reasons: ['PRODUCT_INACTIVE'] }).steps).toEqual({ 1: ['NO_LONGER_OFFERED'] }));
});

describe('schedule', () => {
  it.each<[string, Parameters<typeof dayProblem>, boolean]>([
    ['every day needs no days', ['DAILY', null, [1]], false],
    ['every other day', ['EVERY_OTHER_DAY', null, [0, 2, 4]], true],
    ['two days in a row', ['EVERY_OTHER_DAY', null, [2, 3]], false],
    ['Saturday and Sunday are in a row too', ['EVERY_OTHER_DAY', null, [6, 0]], false],
    ['within the weekly limit', ['WEEKLY_LIMIT', 2, [1, 4]], true],
    ['over the weekly limit', ['WEEKLY_LIMIT', 2, [1, 3, 5]], false],
    ['only when needed', ['AS_NEEDED', null, [1]], false],
    ['no approved frequency', [null, null, [1]], false],
  ])('%s', (_, args, allowed) => expect(dayProblem(...args) === null).toBe(allowed));

  it('never makes a limited product due before the customer chose days', () => {
    expect(isDueOn({ usageFrequency: 'WEEKLY_LIMIT', scheduledDays: null }, 1)).toBe(false);
    expect(isDueOn({ usageFrequency: 'WEEKLY_LIMIT', scheduledDays: [1] }, 1)).toBe(true);
    expect(isDueOn({ usageFrequency: 'WEEKLY_LIMIT', scheduledDays: [1] }, 2)).toBe(false);
    expect(isDueOn({ usageFrequency: 'DAILY', scheduledDays: null }, 2)).toBe(true);
    expect(isDueOn({ usageFrequency: 'AS_NEEDED', scheduledDays: null }, 2)).toBe(false);
  });

  const next = (time: string, zone: string, after: string) => nextOccurrence(time, zone, new Date(after)).toISOString();
  it('uses the customer’s own clock', () => {
    expect(next('08:00', 'Asia/Riyadh', '2027-01-10T04:59:59Z')).toBe('2027-01-10T05:00:00.000Z');
    expect(next('08:00', 'Asia/Riyadh', '2027-01-10T05:00:00Z')).toBe('2027-01-11T05:00:00.000Z');
    expect(localMoment(new Date('2027-01-09T22:30:00Z'), 'Asia/Riyadh')).toEqual({ date: '2027-01-10', weekday: 0 });
  });
  it('keeps the time of day when the clocks change', () => {
    // New York: 14 March 2027 skips 02:00-03:00, 7 November 2027 repeats 01:00-02:00.
    expect(next('08:00', 'America/New_York', '2027-03-13T13:00:00Z')).toBe('2027-03-14T12:00:00.000Z');
    expect(next('08:00', 'America/New_York', '2027-11-06T12:00:00Z')).toBe('2027-11-07T13:00:00.000Z');
    // A time that does not exist that day still gives one reminder, close to it.
    const skipped = new Date(next('02:30', 'America/New_York', '2027-03-14T05:00:00Z')).getTime();
    expect(Math.abs(skipped - Date.parse('2027-03-14T07:00:00Z'))).toBeLessThanOrEqual(30 * 60_000);
  });
  it('gives one reminder a day through a whole year', () => {
    for (const zone of ['America/New_York', 'Africa/Cairo', 'Asia/Riyadh']) {
      let at = new Date('2027-01-01T00:00:00Z');
      const days = new Set<string>();
      for (let i = 0; i < 365; i += 1) {
        at = nextOccurrence('01:30', zone, at);
        days.add(localMoment(at, zone).date);
      }
      expect(days.size, zone).toBe(365);
    }
  });

  it('refuses unknown fields, wrong days and invalid times', () => {
    const base = { expectedVersion: 1, morningTime: '07:30', eveningTime: null, timezone: 'Asia/Riyadh', remindersEnabled: true };
    expect(scheduleSchema.safeParse(base).success).toBe(true);
    for (const bad of [{ morningTime: '25:00' }, { timezone: 'Mars/One' }, { userId: 'x' }, { steps: [{ stepId: '0191d2a0-0000-7000-8000-000000000001', days: [7] }] }, { expectedVersion: undefined }]) {
      expect(scheduleSchema.safeParse({ ...base, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
