import { QUESTION_KEYS, SCREEN_KEYS, questionSpec, type QuestionKey } from './questionnaire.catalogue.js';
import type { QuestionConfig, QuestionnaireConfig } from './questionnaire.types.js';

export interface Problem {
  path: string;
  message: string;
}

export const questionsOf = (config: QuestionnaireConfig): QuestionConfig[] => config.screens.flatMap((screen) => screen.questions);

/**
 * Checks everything that must hold before a configuration can be published (and before a draft is saved, so a draft is
 * always publishable). Safety questions stay active, visible and complete; questions and options are never missing.
 */
export function findConfigProblems(config: QuestionnaireConfig): Problem[] {
  const problems: Problem[] = [];
  const add = (path: string, message: string) => problems.push({ path, message });

  if (!sameSet(config.screens.map((s) => s.key), SCREEN_KEYS)) add('screens', 'Every screen must appear exactly once');
  const all = questionsOf(config);
  if (!sameSet(all.map((q) => q.key), QUESTION_KEYS)) {
    add('screens', 'Every question must appear exactly once');
    return problems;
  }

  const position = new Map(all.map((q, index) => [q.key, index]));
  const byKey = new Map(all.map((q) => [q.key, q]));
  for (const screen of config.screens) {
    for (const question of screen.questions) {
      const spec = questionSpec(question.key);
      const path = `questions.${question.key}`;
      if (spec.screen !== screen.key) add(path, 'This question belongs to another screen');
      if (!sameSet(question.options.map((o) => o.code), spec.options)) add(`${path}.options`, 'The answers of a question are fixed');

      if (spec.protected) {
        if (!question.isActive) add(path, 'This question is needed for safe suggestions and cannot be switched off');
        if (question.visibleWhen) add(path, 'This question is needed for safe suggestions and must always be shown');
        if (question.options.some((o) => !o.isActive)) add(`${path}.options`, 'All answers of this question must stay available');
      } else if (spec.options.length > 0 && question.isActive) {
        const active = question.options.filter((o) => o.isActive).map((o) => o.code);
        if (active.length < 2) add(`${path}.options`, 'Keep at least two answers');
        if (spec.options.includes('NO_PREFERENCE') && !active.includes('NO_PREFERENCE')) {
          add(`${path}.options`, 'Customers must be able to answer “No preference”');
        }
      }

      const condition = question.visibleWhen;
      if (!condition) continue;
      if (!spec.conditionOn?.includes(condition.question)) {
        add(`${path}.visibleWhen`, 'This question cannot depend on that answer');
        continue;
      }
      const source = byKey.get(condition.question)!;
      if (!source.isActive) add(`${path}.visibleWhen`, 'The question it depends on is switched off');
      if (position.get(condition.question)! > position.get(question.key)!) add(`${path}.visibleWhen`, 'The question it depends on must come first');
      if (condition.in.length === 0 || new Set(condition.in).size !== condition.in.length) add(`${path}.visibleWhen`, 'Choose at least one answer');
      if (condition.in.some((code) => !source.options.some((o) => o.code === code && o.isActive))) {
        add(`${path}.visibleWhen`, 'An answer it depends on does not exist or is switched off');
      }
    }
  }
  return problems;
}

/** The questions a customer with these answers sees, in order. `codesOf` returns the answer codes given so far. */
export function visibleQuestions(config: QuestionnaireConfig, codesOf: (key: QuestionKey) => string[]): QuestionConfig[] {
  const visible = new Set<QuestionKey>();
  const result: QuestionConfig[] = [];
  for (const question of questionsOf(config)) {
    const condition = question.visibleWhen;
    const shown =
      question.isActive &&
      (!condition || (visible.has(condition.question) && codesOf(condition.question).some((code) => condition.in.includes(code))));
    if (!shown) continue;
    visible.add(question.key);
    result.push(question);
  }
  return result;
}

function sameSet(values: readonly string[], expected: readonly string[]): boolean {
  return values.length === expected.length && new Set(values).size === values.length && expected.every((value) => values.includes(value));
}
