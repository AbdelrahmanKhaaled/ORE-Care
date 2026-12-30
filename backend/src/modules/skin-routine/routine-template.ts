import type { RoutineComplexity } from '../../generated/prisma/enums.js';
import type { CarePath } from '../skin-profile/skin-answers.js';

export const PERIODS = ['MORNING', 'NIGHT'] as const;
export type Period = (typeof PERIODS)[number];

/** REQUIRED: a gap is reported. OPTIONAL: added only when a product matches something the customer asked for. */
export const REQUIREMENTS = ['REQUIRED', 'OPTIONAL', 'OFF'] as const;
export type Requirement = (typeof REQUIREMENTS)[number];

export interface TemplateStep {
  /** RoutineStepDefinition.code; its names are shown to the customer. */
  code: string;
  basic: Requirement;
  complete: Requirement;
  /** Whether the step is offered to customers under 18 or of unknown age. */
  generalCare: boolean;
  descriptionEn: string | null;
  descriptionAr: string | null;
}

export interface TemplatePeriod {
  titleEn: string;
  titleAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
  /** In order of use. */
  steps: TemplateStep[];
}

export interface RoutineTemplateConfig {
  morning: TemplatePeriod;
  evening: TemplatePeriod;
}

export interface StepDefinition {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  sortOrder: number;
  defaultMorning: boolean;
  defaultEvening: boolean;
  isCore: boolean;
  isActive: boolean;
}

/** Keeps the search for a combination small. */
export const MAX_STEPS_PER_PERIOD = 8;
export const MAX_REQUIRED_STEPS = 6;

const step = (code: string, basic: Requirement, complete: Requirement, generalCare: boolean, descriptionEn: string, descriptionAr: string): TemplateStep => ({
  code, basic, complete, generalCare, descriptionEn, descriptionAr,
});

/** Version 1, also stored by the migration. Structure only: how a product is used comes from its approved instructions. */
export const DEFAULT_TEMPLATE: RoutineTemplateConfig = {
  morning: {
    titleEn: 'Morning routine',
    titleAr: 'الروتين الصباحي',
    descriptionEn: 'Simple steps for the start of the day.',
    descriptionAr: 'خطوات بسيطة لبداية اليوم.',
    steps: [
      step('CLEANSER', 'REQUIRED', 'REQUIRED', true, 'Cleans the face.', 'ينظف الوجه.'),
      step('TONER', 'OFF', 'OPTIONAL', false, 'Used after cleansing.', 'يُستخدم بعد التنظيف.'),
      step('SERUM', 'OFF', 'OPTIONAL', false, 'Used before the moisturizer.', 'يُستخدم قبل المرطب.'),
      step('MOISTURIZER', 'REQUIRED', 'REQUIRED', true, 'Moisturizes the skin.', 'يرطب البشرة.'),
      step('SUNSCREEN', 'REQUIRED', 'REQUIRED', true, 'The last step of the morning.', 'الخطوة الأخيرة في الصباح.'),
    ],
  },
  evening: {
    titleEn: 'Evening routine',
    titleAr: 'الروتين المسائي',
    descriptionEn: 'Simple steps for the end of the day.',
    descriptionAr: 'خطوات بسيطة لنهاية اليوم.',
    steps: [
      step('CLEANSER', 'REQUIRED', 'REQUIRED', true, 'Cleans the face.', 'ينظف الوجه.'),
      step('TONER', 'OFF', 'OPTIONAL', false, 'Used after cleansing.', 'يُستخدم بعد التنظيف.'),
      step('SERUM', 'OFF', 'OPTIONAL', false, 'Used before the moisturizer.', 'يُستخدم قبل المرطب.'),
      step('MOISTURIZER', 'REQUIRED', 'REQUIRED', true, 'Moisturizes the skin.', 'يرطب البشرة.'),
    ],
  },
};

export const periodOf = (config: RoutineTemplateConfig, period: Period): TemplatePeriod => (period === 'MORNING' ? config.morning : config.evening);

const allowedIn = (definition: StepDefinition, period: Period) => (period === 'MORNING' ? definition.defaultMorning : definition.defaultEvening);

/** Everything that must hold before a template can be used. Shape and text lengths are checked by the request schema. */
export function findTemplateProblems(config: RoutineTemplateConfig, definitions: readonly StepDefinition[]): Array<{ path: string; message: string }> {
  const problems: Array<{ path: string; message: string }> = [];
  const byCode = new Map(definitions.map((definition) => [definition.code, definition]));

  for (const [name, period] of [['morning', 'MORNING'], ['evening', 'NIGHT']] as const) {
    const { steps } = config[name];
    const add = (message: string, index?: number) => problems.push({ path: index === undefined ? `${name}.steps` : `${name}.steps.${index}`, message });
    if (steps.length > MAX_STEPS_PER_PERIOD) add(`No more than ${MAX_STEPS_PER_PERIOD} steps are allowed`);
    if (new Set(steps.map((s) => s.code)).size !== steps.length) add('A step can appear only once in the morning and once in the evening');

    steps.forEach((templateStep, index) => {
      const definition = byCode.get(templateStep.code);
      const used = templateStep.basic !== 'OFF' || templateStep.complete !== 'OFF';
      if (!definition) return add('This step does not exist', index);
      if (used && !definition.isActive) add('This step is switched off in the step list', index);
      if (used && !allowedIn(definition, period)) add(`This step is not meant for the ${name}`, index);
      if (templateStep.basic === 'REQUIRED' && templateStep.complete !== 'REQUIRED') add('A step required in the basic routine must be required in the complete one', index);
      if (templateStep.basic === 'OPTIONAL' && templateStep.complete === 'OFF') add('A complete routine cannot have fewer steps than a basic one', index);
      if (templateStep.generalCare && !definition.isCore) add('Only core steps can be offered to customers under 18 or of unknown age', index);
    });
    for (const complexity of ['basic', 'complete'] as const) {
      const required = steps.filter((s) => s[complexity] === 'REQUIRED');
      if (required.length === 0) add(`Choose at least one required step for the ${complexity} routine`);
      if (required.length > MAX_REQUIRED_STEPS) add(`No more than ${MAX_REQUIRED_STEPS} steps can be required`);
    }
    // A missing core step would go unnoticed, so it stays in the template and shows up as a gap instead.
    for (const definition of definitions) {
      if (definition.isCore && definition.isActive && allowedIn(definition, period) && !steps.some((s) => s.code === definition.code && s.basic === 'REQUIRED')) {
        add(`${definition.nameEn} must stay a required step`);
      }
    }
    const used = steps.filter((s) => s.basic !== 'OFF' || s.complete !== 'OFF').map((s) => s.code);
    if (used.includes('CLEANSER') && used[0] !== 'CLEANSER') add('Cleansing must be the first step');
    if (used.includes('SUNSCREEN') && used.at(-1) !== 'SUNSCREEN') add('Sunscreen must be the last step');
  }
  return problems;
}

export interface RoutineSlot {
  period: Period;
  order: number;
  code: string;
  required: boolean;
  definition: StepDefinition;
}

/** Undecided customers get the basic routine: fewer products is the cautious choice. */
export const effectiveComplexity = (preference: string | null, carePath: CarePath): RoutineComplexity =>
  preference === 'COMPLETE' && carePath !== 'GENERAL_CARE' ? 'COMPLETE' : 'BASIC';

/** The steps this customer's routine has, in order. */
export function resolveSlots(config: RoutineTemplateConfig, definitions: readonly StepDefinition[], complexity: RoutineComplexity, carePath: CarePath): RoutineSlot[] {
  const byCode = new Map(definitions.map((definition) => [definition.code, definition]));
  return PERIODS.flatMap((period) =>
    periodOf(config, period)
      .steps.map((templateStep) => ({ templateStep, requirement: complexity === 'COMPLETE' ? templateStep.complete : templateStep.basic, definition: byCode.get(templateStep.code) }))
      .filter(({ templateStep, requirement, definition }) => requirement !== 'OFF' && definition?.isActive && (carePath !== 'GENERAL_CARE' || templateStep.generalCare))
      .map(({ templateStep, requirement, definition }, index) => ({
        period,
        order: index + 1,
        code: templateStep.code,
        required: requirement === 'REQUIRED',
        definition: definition as StepDefinition,
      })),
  );
}
