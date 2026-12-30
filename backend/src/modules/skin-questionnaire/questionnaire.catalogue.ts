import type { QuestionnaireConfig, QuestionSpec } from './questionnaire.types.js';

/**
 * The questions the backend understands. Keys and option codes are stable: they are stored with every answer and must
 * never be renamed or reused. Admins can change wording, order, optional questions and permitted conditions, but they
 * cannot add a question here, because every question needs validation and a place in the profile.
 */
export const QUESTIONS = {
  ageRange: { screen: 'skinType', type: 'SINGLE_SELECT', required: true, protected: true, options: ['UNDER_18', 'AGE_18_25', 'AGE_25_35', 'AGE_35_PLUS'] },
  skinType: { screen: 'skinType', type: 'SINGLE_SELECT', required: true, protected: true, taxonomy: 'SKIN_TYPES', options: ['NOT_SURE'] },
  sensitivity: { screen: 'sensitivity', type: 'SINGLE_SELECT', required: true, protected: true, options: ['LOW', 'MODERATE', 'HIGH', 'NOT_SURE'] },
  concerns: { screen: 'concerns', type: 'MULTI_SELECT', required: true, protected: true, taxonomy: 'SKIN_CONCERNS', options: ['NONE'], exclusive: ['NONE'], maxSelections: 10 },
  goals: { screen: 'goals', type: 'MULTI_SELECT', required: false, protected: false, taxonomy: 'BEAUTY_GOALS', options: [], maxSelections: 10 },
  allergies: { screen: 'allergies', type: 'ALLERGIES', required: true, protected: true, options: ['NONE', 'KNOWN', 'OTHER', 'NOT_SURE'], exclusive: ['NONE', 'NOT_SURE'], maxSelections: 30 },
  currentRoutine: { screen: 'currentRoutine', type: 'SINGLE_SELECT', required: false, protected: false, options: ['NONE', 'BASIC', 'REGULAR'] },
  ownedProducts: { screen: 'currentRoutine', type: 'OWNED_PRODUCTS', required: false, protected: false, options: [], conditionOn: ['currentRoutine'] },
  routineComplexity: { screen: 'preferences', type: 'SINGLE_SELECT', required: false, protected: false, options: ['BASIC', 'COMPLETE', 'NO_PREFERENCE'], conditionOn: ['currentRoutine'] },
  textures: { screen: 'preferences', type: 'MULTI_SELECT', required: false, protected: false, options: ['GEL', 'LOTION', 'CREAM', 'NO_PREFERENCE'], exclusive: ['NO_PREFERENCE'], conditionOn: ['routineComplexity'] },
  fragrance: { screen: 'preferences', type: 'SINGLE_SELECT', required: false, protected: false, options: ['FRAGRANCE_FREE', 'LIGHT_FRAGRANCE', 'NO_PREFERENCE'], conditionOn: ['routineComplexity'] },
  productPreference: { screen: 'preferences', type: 'SINGLE_SELECT', required: false, protected: false, options: ['NATURAL', 'PREMIUM', 'SIMPLE_ROUTINE', 'NO_PREFERENCE'], conditionOn: ['routineComplexity'] },
  budget: { screen: 'schedule', type: 'NUMBER', required: false, protected: false, options: [], min: 1, max: 100_000 },
  morningTime: { screen: 'schedule', type: 'TIME', required: false, protected: false, options: [] },
  eveningTime: { screen: 'schedule', type: 'TIME', required: false, protected: false, options: [] },
  timezone: { screen: 'schedule', type: 'TIMEZONE', required: false, protected: false, options: [] },
} as const satisfies Record<string, QuestionSpec>;

export type QuestionKey = keyof typeof QUESTIONS;
export const QUESTION_KEYS = Object.keys(QUESTIONS) as QuestionKey[];
export const SCREEN_KEYS = ['skinType', 'sensitivity', 'concerns', 'goals', 'allergies', 'currentRoutine', 'preferences', 'schedule'] as const;
export type ScreenKey = (typeof SCREEN_KEYS)[number];

export const questionSpec = (key: QuestionKey): QuestionSpec => QUESTIONS[key];

/** Taxonomy options about ageing are not offered to customers under 18. */
export const ADULT_ONLY_OPTION_CODES: ReadonlySet<string> = new Set(['WRINKLES', 'AGING', 'ANTI_AGING']);

/**
 * Version of the data-use notice shown with the questionnaire. The wording is a draft: it needs the owner's legal and
 * privacy approval before customers see it, and a new version whenever its meaning changes.
 */
export const NOTICE_VERSION = 'draft-2026-12-b';

/**
 * Notices that also say what customers do in the store is used. Earlier permissions cover the answers only, so they never
 * allow behaviour to be recorded or used.
 */
export const BEHAVIOUR_NOTICE_VERSIONS: ReadonlySet<string> = new Set(['draft-2026-12-b']);

const label = (labelEn: string, labelAr: string) => ({ labelEn, labelAr });
const text = (titleEn: string, titleAr: string, descriptionEn: string | null = null, descriptionAr: string | null = null) => ({ titleEn, titleAr, descriptionEn, descriptionAr });

/** Version 1. Also stored by the Phase 02 migration, so that later edits of this file never change what was published. */
export const DEFAULT_CONFIG: QuestionnaireConfig = {
  screens: [
    {
      key: 'skinType',
      ...text('Your skin', 'بشرتك', 'Choose what describes you best. It is fine not to be sure.', 'اختر الأقرب إليك. لا بأس إن لم تكن متأكدًا.'),
      questions: [
        {
          key: 'ageRange', isActive: true, visibleWhen: null,
          ...text('Your age range', 'فئتك العمرية', 'We use it only to keep suggestions suitable for your age.', 'نستخدمها فقط لتكون الاقتراحات مناسبة لعمرك.'),
          options: [
            { code: 'UNDER_18', isActive: true, ...label('Under 18', 'أقل من 18') },
            { code: 'AGE_18_25', isActive: true, ...label('18–25', '18–25') },
            { code: 'AGE_25_35', isActive: true, ...label('25–35', '25–35') },
            { code: 'AGE_35_PLUS', isActive: true, ...label('35 or older', '35 أو أكثر') },
          ],
        },
        {
          key: 'skinType', isActive: true, visibleWhen: null,
          ...text('How would you describe your skin type?', 'كيف تصف نوع بشرتك؟'),
          options: [{ code: 'NOT_SURE', isActive: true, ...label('Not sure', 'لست متأكدًا') }],
        },
      ],
    },
    {
      key: 'sensitivity',
      ...text('Skin sensitivity', 'حساسية البشرة'),
      questions: [
        {
          key: 'sensitivity', isActive: true, visibleWhen: null,
          ...text('How easily does your skin react to products?', 'إلى أي حد تتأثر بشرتك بالمنتجات؟'),
          options: [
            { code: 'LOW', isActive: true, ...label('Rarely', 'نادرًا') },
            { code: 'MODERATE', isActive: true, ...label('Sometimes', 'أحيانًا') },
            { code: 'HIGH', isActive: true, ...label('Often', 'غالبًا') },
            { code: 'NOT_SURE', isActive: true, ...label('Not sure', 'لست متأكدًا') },
          ],
        },
      ],
    },
    {
      key: 'concerns',
      ...text('What would you like help with?', 'ما الذي ترغب في العناية به؟'),
      questions: [
        {
          key: 'concerns', isActive: true, visibleWhen: null,
          ...text('Skin concerns', 'اهتمامات البشرة', 'Choose any that matter to you, or none.', 'اختر ما يهمك، أو لا شيء.'),
          options: [{ code: 'NONE', isActive: true, ...label('No specific concerns', 'لا توجد اهتمامات محددة') }],
        },
      ],
    },
    {
      key: 'goals',
      ...text('Your skincare goals', 'أهدافك للعناية بالبشرة'),
      questions: [
        { key: 'goals', isActive: true, visibleWhen: null, ...text('Goals', 'الأهداف', 'Optional. Choose as many as you like.', 'اختياري. اختر ما تشاء.'), options: [] },
      ],
    },
    {
      key: 'allergies',
      ...text('Known allergies', 'الحساسية المعروفة', 'Tell us only what you already know, for example from your doctor or a product you reacted to.', 'أخبرنا بما تعرفه فقط، مثلًا من طبيبك أو من منتج سبّب لك حساسية.'),
      questions: [
        {
          key: 'allergies', isActive: true, visibleWhen: null,
          ...text('Are you allergic to any skincare ingredient?', 'هل لديك حساسية من أي مكوّن في منتجات العناية؟'),
          options: [
            { code: 'NONE', isActive: true, ...label('No known allergies', 'لا توجد حساسية معروفة') },
            { code: 'KNOWN', isActive: true, ...label('Yes, I know the ingredient', 'نعم، أعرف المكوّن') },
            { code: 'OTHER', isActive: true, ...label('Yes, but it is not in the list', 'نعم، لكنه غير موجود في القائمة') },
            { code: 'NOT_SURE', isActive: true, ...label('Not sure', 'لست متأكدًا') },
          ],
        },
      ],
    },
    {
      key: 'currentRoutine',
      ...text('Your routine today', 'روتينك الحالي'),
      questions: [
        {
          key: 'currentRoutine', isActive: true, visibleWhen: null,
          ...text('Do you follow a skincare routine?', 'هل تتبع روتينًا للعناية بالبشرة؟', 'Optional.', 'اختياري.'),
          options: [
            { code: 'NONE', isActive: true, ...label('No routine yet', 'لا يوجد روتين حتى الآن') },
            { code: 'BASIC', isActive: true, ...label('A basic one', 'روتين بسيط') },
            { code: 'REGULAR', isActive: true, ...label('A regular one', 'روتين منتظم') },
          ],
        },
        {
          key: 'ownedProducts', isActive: true, visibleWhen: { question: 'currentRoutine', in: ['BASIC', 'REGULAR'] },
          ...text('Products you already own', 'منتجات تملكها بالفعل', 'Optional. Add products from our store that you have at home.', 'اختياري. أضف منتجات من متجرنا موجودة لديك.'),
          options: [],
        },
      ],
    },
    {
      key: 'preferences',
      ...text('Your preferences', 'تفضيلاتك', 'All optional.', 'جميعها اختيارية.'),
      questions: [
        {
          key: 'routineComplexity', isActive: true, visibleWhen: null,
          ...text('How simple should a routine be?', 'ما مدى بساطة الروتين الذي تفضّله؟'),
          options: [
            { code: 'BASIC', isActive: true, ...label('Basic: a few steps', 'بسيط: خطوات قليلة') },
            { code: 'COMPLETE', isActive: true, ...label('Complete: more steps', 'كامل: خطوات أكثر') },
            { code: 'NO_PREFERENCE', isActive: true, ...label('No preference', 'لا تفضيل') },
          ],
        },
        {
          key: 'textures', isActive: true, visibleWhen: null,
          ...text('Textures you like', 'القوام الذي تفضّله'),
          options: [
            { code: 'GEL', isActive: true, ...label('Light gel', 'جل خفيف') },
            { code: 'LOTION', isActive: true, ...label('Lotion', 'لوشن') },
            { code: 'CREAM', isActive: true, ...label('Rich cream', 'كريم غني') },
            { code: 'NO_PREFERENCE', isActive: true, ...label('No preference', 'لا تفضيل') },
          ],
        },
        {
          key: 'fragrance', isActive: true, visibleWhen: null,
          ...text('Fragrance', 'العطر'),
          options: [
            { code: 'FRAGRANCE_FREE', isActive: true, ...label('Fragrance-free', 'خالٍ من العطور') },
            { code: 'LIGHT_FRAGRANCE', isActive: true, ...label('A light fragrance', 'عطر خفيف') },
            { code: 'NO_PREFERENCE', isActive: true, ...label('No preference', 'لا تفضيل') },
          ],
        },
        {
          key: 'productPreference', isActive: true, visibleWhen: null,
          ...text('Kind of products', 'نوع المنتجات'),
          options: [
            { code: 'NATURAL', isActive: true, ...label('Natural products', 'منتجات طبيعية') },
            { code: 'PREMIUM', isActive: true, ...label('Premium products', 'منتجات فاخرة') },
            { code: 'SIMPLE_ROUTINE', isActive: true, ...label('Quick and simple', 'سريعة وبسيطة') },
            { code: 'NO_PREFERENCE', isActive: true, ...label('No preference', 'لا تفضيل') },
          ],
        },
      ],
    },
    {
      key: 'schedule',
      ...text('Budget and time', 'الميزانية والوقت', 'All optional.', 'جميعها اختيارية.'),
      questions: [
        { key: 'budget', isActive: true, visibleWhen: null, ...text('Total budget for a routine', 'الميزانية الإجمالية للروتين'), options: [] },
        { key: 'morningTime', isActive: true, visibleWhen: null, ...text('Preferred morning time', 'الوقت المفضّل صباحًا'), options: [] },
        { key: 'eveningTime', isActive: true, visibleWhen: null, ...text('Preferred evening time', 'الوقت المفضّل مساءً'), options: [] },
        { key: 'timezone', isActive: true, visibleWhen: null, ...text('Your time zone', 'منطقتك الزمنية'), options: [] },
      ],
    },
  ],
};
