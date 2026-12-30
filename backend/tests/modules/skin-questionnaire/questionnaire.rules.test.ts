import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { DEFAULT_CONFIG, QUESTION_KEYS, type QuestionKey } from '@/modules/skin-questionnaire/questionnaire.catalogue.js';
import { findConfigProblems, questionsOf, visibleQuestions } from '@/modules/skin-questionnaire/questionnaire.rules.js';
import type { QuestionConfig, QuestionnaireConfig } from '@/modules/skin-questionnaire/questionnaire.types.js';
import { questionnaireConfigSchema } from '@/modules/skin-questionnaire/questionnaire.validation.js';

const edited = (change: (questions: Record<QuestionKey, QuestionConfig>, config: QuestionnaireConfig) => void) => {
  const config = structuredClone(DEFAULT_CONFIG);
  change(Object.fromEntries(questionsOf(config).map((q) => [q.key, q])) as Record<QuestionKey, QuestionConfig>, config);
  return config;
};
const paths = (config: QuestionnaireConfig) => findConfigProblems(config).map((p) => p.path);

describe('questionnaire configuration', () => {
  it('ships a valid default with every question in both languages', () => {
    expect(findConfigProblems(DEFAULT_CONFIG)).toEqual([]);
    expect(questionnaireConfigSchema.safeParse(DEFAULT_CONFIG).success).toBe(true);
    expect(DEFAULT_CONFIG.screens).toHaveLength(8);
    expect(questionsOf(DEFAULT_CONFIG).map((q) => q.key).sort()).toEqual([...QUESTION_KEYS].sort());
    for (const question of questionsOf(DEFAULT_CONFIG)) {
      for (const text of [question.titleAr, ...question.options.map((o) => o.labelAr)]) expect(text).toMatch(/[\u0600-\u06ff]|\d/);
    }
  });

  it('is the version the migration stores', () => {
    const sql = readFileSync('prisma/migrations/20261229120000_skin_questionnaire_and_profile/migration.sql', 'utf8');
    const stored = /SELECT UUID\(\), 1, NULL, '(.*)', 1, CURRENT/.exec(sql)![1]!.replaceAll("''", "'").replaceAll('\\\\', '\\');
    expect(JSON.parse(stored)).toEqual(DEFAULT_CONFIG);
  });

  it.each<QuestionKey>(['ageRange', 'skinType', 'sensitivity', 'concerns', 'allergies'])('keeps %s active, visible and complete', (key) => {
    expect(paths(edited((q) => (q[key].isActive = false)))).toContain(`questions.${key}`);
    expect(paths(edited((q) => (q[key].visibleWhen = { question: 'currentRoutine', in: ['BASIC'] })))).toContain(`questions.${key}`);
    expect(paths(edited((q) => (q[key].options[0]!.isActive = false)))).toContain(`questions.${key}.options`);
  });

  it('lets an admin reorder, reword and switch off optional questions', () => {
    const config = edited((q, c) => {
      c.screens.reverse();
      q.goals.isActive = false;
      q.textures.options[0]!.isActive = false;
      q.budget.titleEn = 'New wording';
    });
    expect(findConfigProblems(config)).toEqual([]);
  });

  it('refuses missing, duplicated, moved or invented parts', () => {
    expect(paths(edited((_q, c) => c.screens.pop()))).toContain('screens');
    expect(paths(edited((_q, c) => c.screens[0]!.questions.pop()))).toContain('screens');
    expect(paths(edited((_q, c) => c.screens[1]!.questions.push(c.screens[3]!.questions.pop()!)))).toContain('questions.goals');
    expect(paths(edited((q) => q.sensitivity.options.pop()))).toContain('questions.sensitivity.options');
    expect(paths(edited((q) => (q.fragrance.options[2]!.isActive = false)))).toContain('questions.fragrance.options');
    const invented = { ...DEFAULT_CONFIG, screens: [{ ...DEFAULT_CONFIG.screens[0], questions: [{ ...DEFAULT_CONFIG.screens[0]!.questions[0], key: 'diagnosis' }] }] };
    expect(questionnaireConfigSchema.safeParse(invented).success).toBe(false);
  });

  it('refuses conditions that could never work', () => {
    const condition = (visibleWhen: QuestionConfig['visibleWhen']) => paths(edited((q) => (q.ownedProducts.visibleWhen = visibleWhen)));
    expect(condition({ question: 'sensitivity', in: ['LOW'] })).toContain('questions.ownedProducts.visibleWhen');
    expect(condition({ question: 'currentRoutine', in: ['NOPE'] })).toContain('questions.ownedProducts.visibleWhen');
    expect(condition({ question: 'currentRoutine', in: [] })).toContain('questions.ownedProducts.visibleWhen');
    expect(paths(edited((q) => (q.currentRoutine.isActive = false)))).toContain('questions.ownedProducts.visibleWhen');
    expect(paths(edited((_q, c) => c.screens[5]!.questions.reverse()))).toContain('questions.ownedProducts.visibleWhen');
  });

  it('shows a conditional question only for the answers it depends on', () => {
    const keys = (answer: string | null) => visibleQuestions(DEFAULT_CONFIG, (key) => (key === 'currentRoutine' && answer ? [answer] : [])).map((q) => q.key);
    expect(keys('BASIC')).toContain('ownedProducts');
    expect(keys('NONE')).not.toContain('ownedProducts');
    expect(keys(null)).not.toContain('ownedProducts');
  });
});
