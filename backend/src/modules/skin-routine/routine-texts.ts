import type { BlockReason, GapReason, SelectionReason } from './routine-engine.js';
import type { ReviewReason } from './routine-validity.js';

/** Customer wording for every code the API returns. Cosmetic guidance only: no diagnosis, score or promise of results. */
type Text = { textEn: string; textAr: string };
const t = (textEn: string, textAr: string): Text => ({ textEn, textAr });

export type NoticeCode = 'NOT_MEDICAL_ADVICE' | 'PREFERENCES_NOT_CHECKED' | 'SKIN_TYPE_UNKNOWN' | 'GENERAL_CARE_ONLY' | 'NO_BUDGET_SET';

const TEXTS: Record<BlockReason | GapReason | SelectionReason | ReviewReason | NoticeCode | 'NO_ELIGIBLE_PRODUCTS', Text> = {
  // why nothing was generated
  NO_PROFILE: t('Answer the skin questionnaire first.', 'أجب عن استبيان البشرة أولًا.'),
  PERSONALIZATION_NOT_ALLOWED: t('Allow personal suggestions in your privacy choices to get a routine.', 'اسمح بالاقتراحات الشخصية في خيارات الخصوصية للحصول على روتين.'),
  PROFILE_INCOMPLETE: t('Some required answers are missing. Complete your skin profile.', 'بعض الإجابات المطلوبة ناقصة. أكمل ملف بشرتك.'),
  ALLERGY_INFORMATION_INSUFFICIENT: t(
    'We cannot check products against an allergy that is unknown or not in our list, so we do not choose any for you. Please ask a pharmacist or doctor.',
    'لا يمكننا فحص المنتجات في حالة حساسية غير معروفة أو غير موجودة في قائمتنا، لذلك لا نختار لك أي منتج. يُرجى سؤال صيدلي أو طبيب.',
  ),
  NO_ELIGIBLE_PRODUCTS: t('We have no checked product that fits your answers yet. Please try again later.', 'لا يوجد لدينا حتى الآن منتج تمت مراجعته ويناسب إجاباتك. يُرجى المحاولة لاحقًا.'),
  // why a step is empty
  NO_APPROVED_PRODUCT: t('No product has been checked for this step yet.', 'لم تتم مراجعة أي منتج لهذه الخطوة بعد.'),
  NO_SUITABLE_PRODUCT: t('No checked product fits your answers.', 'لا يوجد منتج تمت مراجعته ويناسب إجاباتك.'),
  GENERAL_CARE_RESTRICTION: t('No product has been confirmed for gentle general care.', 'لم يتم تأكيد أي منتج للعناية العامة اللطيفة.'),
  OUT_OF_STOCK: t('The suitable products are out of stock.', 'المنتجات المناسبة غير متوفرة حاليًا.'),
  PRODUCTS_NOT_COMPATIBLE: t('The suitable products should not be used with the rest of your routine.', 'لا يُنصح باستخدام المنتجات المناسبة مع بقية روتينك.'),
  COMPATIBILITY_NOT_CONFIRMED: t('It has not been confirmed that a suitable product can be used with the rest of your routine.', 'لم يتم التأكد من إمكانية استخدام منتج مناسب مع بقية روتينك.'),
  BUDGET_LIMIT: t('A suitable product would go over your budget.', 'سيتجاوز المنتج المناسب ميزانيتك.'),
  // why a product was selected
  MATCHES_SKIN_TYPE: t('Meant for your skin type', 'مخصص لنوع بشرتك'),
  SUITS_ALL_SKIN_TYPES: t('Meant for all skin types', 'مخصص لجميع أنواع البشرة'),
  SUITS_SENSITIVE_SKIN: t('Also meant for sensitive skin', 'مخصص أيضًا للبشرة الحساسة'),
  SUPPORTS_CONCERN: t('Meant for something you want help with', 'مخصص لأمر ترغب في المساعدة فيه'),
  SUPPORTS_GOAL: t('Fits a goal you chose', 'يناسب هدفًا اخترته'),
  GENERAL_CARE: t('Confirmed for gentle general care', 'مؤكد للعناية العامة اللطيفة'),
  ALREADY_OWNED: t('You already have it', 'لديك هذا المنتج بالفعل'),
  // why a saved routine needs attention
  PROFILE_CHANGED: t('Your answers have changed since this routine was made.', 'تغيرت إجاباتك منذ إنشاء هذا الروتين.'),
  TEMPLATE_CHANGED: t('We have changed how routines are built. You can make a new one.', 'غيّرنا طريقة بناء الروتين. يمكنك إنشاء روتين جديد.'),
  NO_LONGER_OFFERED: t('We no longer offer this product.', 'لم نعد نوفر هذا المنتج.'),
  PRODUCT_INFORMATION_CHANGED: t('The information about this product has changed and must be checked again.', 'تغيرت معلومات هذا المنتج ويجب مراجعتها من جديد.'),
  NO_LONGER_MATCHES_PROFILE: t('This product no longer fits your answers.', 'لم يعد هذا المنتج يناسب إجاباتك.'),
  COMBINATION_NOT_CONFIRMED: t('It is no longer confirmed that this product can be used with the others.', 'لم يعد مؤكدًا إمكانية استخدام هذا المنتج مع المنتجات الأخرى.'),
  // notices
  NOT_MEDICAL_ADVICE: t(
    'This is general cosmetic guidance based on your answers, not medical advice. Stop using a product that irritates your skin.',
    'هذه إرشادات تجميلية عامة بناءً على إجاباتك وليست نصيحة طبية. توقف عن استخدام أي منتج يهيج بشرتك.',
  ),
  GENERAL_CARE_ONLY: t('This routine contains gentle general care only.', 'يحتوي هذا الروتين على عناية عامة لطيفة فقط.'),
  PREFERENCES_NOT_CHECKED: t('We cannot check your texture, fragrance or product style preferences yet.', 'لا يمكننا حاليًا التحقق من تفضيلاتك للقوام أو العطر أو نوع المنتجات.'),
  SKIN_TYPE_UNKNOWN: t('You are not sure about your skin type, so we only used products meant for every skin type.', 'لست متأكدًا من نوع بشرتك، لذلك استخدمنا فقط المنتجات المخصصة لجميع أنواع البشرة.'),
  NO_BUDGET_SET: t('You did not set a budget, so none was applied.', 'لم تحدد ميزانية، لذلك لم يتم تطبيق أي حد.'),
};

export type TextCode = keyof typeof TEXTS;
export const explain = <T extends TextCode>(code: T) => ({ code, ...TEXTS[code] });
