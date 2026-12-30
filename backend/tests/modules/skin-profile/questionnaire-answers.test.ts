import { describe, expect, it } from 'vitest';

import { generateUuidV7 } from '@/common/utils/uuid.js';
import { assessAnswers } from '@/modules/skin-analysis/skin-assessment.js';
import { mergeAnswers } from '@/modules/skin-profile/questionnaire-answers.merge.js';
import { submitAnswersSchema, type SubmittedAnswers } from '@/modules/skin-profile/questionnaire-answers.validation.js';
import { ageRangeFromBirthDate, answerStatuses, carePathFor, EMPTY_ANSWERS, type AnswersRecord, type AnswersSnapshot } from '@/modules/skin-profile/skin-answers.js';
import { DEFAULT_CONFIG } from '@/modules/skin-questionnaire/questionnaire.catalogue.js';
import { questionsOf } from '@/modules/skin-questionnaire/questionnaire.rules.js';

import { unansweredColumns } from '../../helpers/skin-answers.js';

const type = generateUuidV7();
const acne = generateUuidV7();
const wrinkles = generateUuidV7();
const ingredient = generateUuidV7();
const optionCodes = new Map([[acne, 'ACNE'], [wrinkles, 'WRINKLES']]);
const complete: SubmittedAnswers = { ageRange: 'AGE_25_35', skinType: type, sensitivity: 'LOW', concerns: [acne], allergies: { selection: ['NONE'], ingredientIds: [] } };
const merge = (current: AnswersSnapshot, submitted: SubmittedAnswers, options: Partial<Parameters<typeof mergeAnswers>[2]> = {}) =>
  mergeAnswers(current, submitted, { config: DEFAULT_CONFIG, ageFromAccount: null, optionCodes, ...options });
const saved = (submitted: SubmittedAnswers = complete) => merge(EMPTY_ANSWERS, submitted).snapshot;
const valid = (answers: unknown) => submitAnswersSchema.safeParse({ questionnaireVersion: 1, expectedProfileVersion: 0, noticeVersion: 'n', answers }).success;

describe('answer validation', () => {
  it('accepts a complete set of answers', () => {
    expect(valid({ ...complete, goals: [], textures: ['GEL', 'CREAM'], budget: 250.5, morningTime: '07:30', timezone: 'Asia/Riyadh' })).toBe(true);
  });

  it.each<[string, unknown]>([
    ['none with another allergy answer', { allergies: { selection: ['NONE', 'KNOWN'], ingredientIds: [ingredient] } }],
    ['not sure with another allergy answer', { allergies: { selection: ['NOT_SURE', 'OTHER'] } }],
    ['a known allergy without an ingredient', { allergies: { selection: ['KNOWN'] } }],
    ['an ingredient without the known answer', { allergies: { selection: ['NONE'], ingredientIds: [ingredient] } }],
    ['an empty allergy answer', { allergies: { selection: [] } }],
    ['clearing the allergy answer', { allergies: null }],
    ['none with a concern', { concerns: ['NONE', acne] }],
    ['no preference with a texture', { textures: ['NO_PREFERENCE', 'GEL'] }],
    ['a duplicate', { concerns: [acne, acne] }],
    ['a negative budget', { budget: -5 }],
    ['three decimals', { budget: 10.123 }],
    ['an impossible time', { eveningTime: '25:00' }],
    ['an unknown time zone', { timezone: 'Mars/Base' }],
    ['a time zone offset', { timezone: '+03:00' }],
    ['a free-text field', { notes: 'my skin' }],
  ])('refuses %s', (_name, answers) => expect(valid(answers)).toBe(false));
});

describe('merging answers', () => {
  it('needs every safety question the first time, and says which one is missing', () => {
    expect(merge(EMPTY_ANSWERS, { skinType: 'NOT_SURE' }).problems.map((p) => p.path)).toEqual([
      'answers.ageRange', 'answers.sensitivity', 'answers.concerns', 'answers.allergies',
    ]);
    expect(merge(EMPTY_ANSWERS, complete).problems).toEqual([]);
  });

  it('keeps everything that was not submitted, above all allergies', () => {
    const current = saved({ ...complete, allergies: { selection: ['KNOWN', 'OTHER'], ingredientIds: [ingredient] }, fragrance: 'FRAGRANCE_FREE', budget: 300 });
    const { snapshot, problems } = merge(current, { sensitivity: 'HIGH' });
    expect(problems).toEqual([]);
    expect(snapshot).toEqual({ ...current, sensitivity: 'HIGH' });
  });

  it('keeps "not sure", "none" and "not answered" apart', () => {
    const unsure = saved({ ...complete, skinType: 'NOT_SURE', concerns: ['NONE'], allergies: { selection: ['NOT_SURE'], ingredientIds: [] } });
    expect(unsure).toMatchObject({ skinTypeId: null, skinTypeUnknown: true, concernIds: [], noSpecificConcerns: true, allergyStatus: 'NOT_SURE' });
    expect(EMPTY_ANSWERS).toMatchObject({ skinTypeUnknown: false, noSpecificConcerns: false, allergyStatus: null });
    expect(merge(unsure, { skinType: type, concerns: [acne] }).snapshot).toMatchObject({ skinTypeId: type, skinTypeUnknown: false, concernIds: [acne], noSpecificConcerns: false });
  });

  it('clears an optional answer only when asked to', () => {
    const current = saved({ ...complete, budget: 300, goals: [generateUuidV7()] });
    expect(merge(current, { budget: null, goals: null }).snapshot).toMatchObject({ routineBudget: null, budgetCurrency: null, beautyGoalIds: [] });
    expect(merge(current, {}).snapshot).toMatchObject({ routineBudget: '300.00', budgetCurrency: 'SAR' });
  });

  it('refuses an answer to a hidden question and clears one that no longer applies', () => {
    const config = structuredClone(DEFAULT_CONFIG);
    questionsOf(config).find((q) => q.key === 'routineComplexity')!.visibleWhen = { question: 'currentRoutine', in: ['REGULAR'] };
    const current = merge(EMPTY_ANSWERS, { ...complete, currentRoutine: 'REGULAR', routineComplexity: 'COMPLETE' }, { config }).snapshot;
    expect(current.routineComplexity).toBe('COMPLETE');
    expect(merge(current, { currentRoutine: 'NONE', routineComplexity: 'BASIC' }, { config }).problems[0]?.path).toBe('answers.routineComplexity');
    expect(merge(current, { currentRoutine: 'NONE' }, { config }).snapshot.routineComplexity).toBeNull();
  });

  it('keeps the stored answer of a question that was switched off, but takes no new one', () => {
    const config = structuredClone(DEFAULT_CONFIG);
    questionsOf(config).find((q) => q.key === 'fragrance')!.isActive = false;
    const current = saved({ ...complete, fragrance: 'FRAGRANCE_FREE' });
    expect(merge(current, { sensitivity: 'LOW' }, { config }).snapshot.fragrancePreference).toBe('FRAGRANCE_FREE');
    expect(merge(current, { fragrance: 'NO_PREFERENCE' }, { config }).problems[0]?.path).toBe('answers.fragrance');
  });

  it('offers no ageing options to customers under 18, whether the age is answered or on the account', () => {
    expect(merge(EMPTY_ANSWERS, { ...complete, ageRange: 'UNDER_18', concerns: [wrinkles] }).problems[0]?.path).toBe('answers.concerns');
    const adult = saved({ ...complete, concerns: [acne, wrinkles] });
    const minor = merge(adult, { sensitivity: 'LOW' }, { ageFromAccount: 'UNDER_18' });
    expect(minor.problems).toEqual([]);
    expect(minor.snapshot).toMatchObject({ ageRange: 'UNDER_18', concernIds: [acne] });
  });
});

describe('age', () => {
  const now = new Date('2026-12-29T10:00:00Z');
  it.each<[string | null, string | null]>([
    ['2008-12-30', 'UNDER_18'], ['2008-12-29', 'AGE_18_25'], ['2001-12-30', 'AGE_18_25'], ['2001-12-29', 'AGE_25_35'], ['1991-12-29', 'AGE_35_PLUS'], ['2030-01-01', null], ['1850-01-01', null], [null, null],
  ])('reads %s as %s', (date, range) => expect(ageRangeFromBirthDate(date ? new Date(date) : null, now)).toBe(range));

  it('uses general care for minors and whenever the age is unknown', () => {
    expect([carePathFor('UNDER_18'), carePathFor(null), carePathFor('AGE_18_25')]).toEqual(['GENERAL_CARE', 'GENERAL_CARE', 'STANDARD']);
  });
});

describe('assessment', () => {
  const record = (overrides: object = {}) => ({ ...unansweredColumns(), skinType: null, concerns: [], goals: [], ...overrides }) as unknown as AnswersRecord;

  it('never invents a skin type or scores for a customer who is not sure', () => {
    const result = assessAnswers(record({ skinTypeUnknown: true, ageRange: 'AGE_18_25', sensitivity: 'NOT_SURE', noSpecificConcerns: true, allergyStatus: 'NOT_SURE', questionnaireVersion: 1 }));
    expect(result).toMatchObject({ skinType: null, concerns: [], confidenceScore: null, metrics: [], summary: 'Based on your answers: skin type not known.' });
    expect(result.assessment).toMatchObject({
      provenance: 'QUESTIONNAIRE', completion: { status: 'COMPLETE', missing: [] },
      skinType: { status: 'UNKNOWN', value: null }, sensitivity: { status: 'UNKNOWN', value: null }, concerns: { status: 'NONE' }, allergies: { status: 'UNKNOWN' },
    });
    expect(result.assessment.notices.map((n) => n.code)).toEqual(['NOT_MEDICAL', 'SKIN_TYPE_UNKNOWN', 'ALLERGY_UNKNOWN']);
    expect(JSON.stringify(result)).not.toMatch(/%|score":\d|detected/i);
  });

  it('warns when allergies cannot be checked, and never says a product is safe', () => {
    const notices = assessAnswers(record({ allergyStatus: 'DECLARED', hasUnlistedAllergy: true })).assessment.notices;
    expect(notices.map((n) => n.code)).toContain('ALLERGY_UNLISTED');
    for (const notice of notices) {
      expect(notice.textAr).toMatch(/[\u0600-\u06ff]/);
      expect(notice.textEn).not.toMatch(/\bsafe\b/i);
    }
  });

  it('reads unanswered allergies as unanswered, not as none', () => {
    expect(answerStatuses(record()).allergies).toBe('NOT_ANSWERED');
    expect(answerStatuses(record({ allergyStatus: 'NONE' })).allergies).toBe('NONE');
  });
});
