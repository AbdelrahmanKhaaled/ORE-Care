import type { ProfileReason } from './personal-eligibility.js';
import type { Section } from './recommendation-settings.js';

/** Customer wording. It says why a product is shown, never how well it works or that it is safe. */
type Text = { textEn: string; textAr: string };
const t = (textEn: string, textAr: string): Text => ({ textEn, textAr });

export type ReasonCode =
  | ProfileReason
  | 'SIMILAR_TO_INTEREST' | 'CATEGORY_INTEREST' | 'BRAND_INTEREST'
  | 'STORE_LINK' | 'SAME_STEP' | 'SAME_CATEGORY' | 'SAME_BRAND' | 'SIMILAR_PRICE'
  | 'BOUGHT_TOGETHER' | 'POPULAR' | 'FEATURED' | 'NEW'
  | 'VIEWED' | 'BOUGHT_BEFORE' | 'IN_YOUR_ROUTINE' | 'FILLS_ROUTINE_STEP';

const REASONS: Record<ReasonCode, Text> = {
  MATCHES_SKIN_TYPE: t('Meant for your skin type', 'مخصص لنوع بشرتك'),
  SUPPORTS_CONCERN: t('Meant for something you want help with', 'مخصص لأمر ترغب في المساعدة فيه'),
  SUPPORTS_GOAL: t('Fits a goal you chose', 'يناسب هدفًا اخترته'),
  SIMILAR_TO_INTEREST: t('Similar to products you showed interest in', 'مشابه لمنتجات أبديت اهتمامًا بها'),
  CATEGORY_INTEREST: t('From a category you use', 'من فئة تهتم بها'),
  BRAND_INTEREST: t('From a brand you like', 'من علامة تجارية تهتم بها'),
  STORE_LINK: t('Chosen by our store', 'من اختيار متجرنا'),
  SAME_STEP: t('For the same step', 'لنفس خطوة العناية'),
  SAME_CATEGORY: t('Same category', 'من نفس الفئة'),
  SAME_BRAND: t('Same brand', 'من نفس العلامة التجارية'),
  SIMILAR_PRICE: t('Similar price', 'سعر مشابه'),
  BOUGHT_TOGETHER: t('Often bought together', 'يُشترى معه كثيرًا'),
  POPULAR: t('Popular in our store', 'رائج في متجرنا'),
  FEATURED: t('Featured in our store', 'مميز في متجرنا'),
  NEW: t('New in our store', 'جديد في متجرنا'),
  VIEWED: t('You looked at it recently', 'شاهدته مؤخرًا'),
  BOUGHT_BEFORE: t('You bought it before', 'اشتريته من قبل'),
  IN_YOUR_ROUTINE: t('In your routine', 'ضمن روتينك'),
  FILLS_ROUTINE_STEP: t('Fits an empty step of your routine', 'يناسب خطوة فارغة في روتينك'),
};
export const reason = <T extends ReasonCode>(code: T) => ({ code, ...REASONS[code] });

/** What the choice is based on. Only PERSONAL uses anything about the customer beyond their own history. */
export type Basis = 'PERSONAL' | 'OWN_HISTORY' | 'OWN_ROUTINE' | 'PRODUCT' | 'SALES' | 'FEATURED' | 'NEWEST';

const TITLES: Record<Section, { titleEn: string; titleAr: string }> = {
  FOR_YOU: { titleEn: 'Recommended for you', titleAr: 'مقترح لك' },
  COMPLETE_ROUTINE: { titleEn: 'Complete your routine', titleAr: 'أكمل روتينك' },
  ROUTINE_PRODUCTS: { titleEn: 'Your routine products', titleAr: 'منتجات روتينك' },
  RECENTLY_VIEWED: { titleEn: 'Recently viewed', titleAr: 'شاهدته مؤخرًا' },
  BUY_AGAIN: { titleEn: 'Buy again', titleAr: 'اشترِ مرة أخرى' },
  POPULAR: { titleEn: 'Popular products', titleAr: 'المنتجات الرائجة' },
  SIMILAR: { titleEn: 'Similar products', titleAr: 'منتجات مشابهة' },
  COMPLEMENTARY: { titleEn: 'Goes with this product', titleAr: 'منتجات مكمّلة' },
  BOUGHT_TOGETHER: { titleEn: 'Frequently bought together', titleAr: 'تُشترى معًا كثيرًا' },
  ALSO_LIKE: { titleEn: 'You may also like', titleAr: 'قد يعجبك أيضًا' },
};

/** A substitute never carries the personal title. */
export function titleOf(section: Section, basis: Basis) {
  if (section === 'FOR_YOU' && basis === 'SALES') return TITLES.POPULAR;
  if (basis === 'FEATURED') return { titleEn: 'Featured products', titleAr: 'منتجات مميزة' };
  if (basis === 'NEWEST') return { titleEn: 'New in our store', titleAr: 'جديد في متجرنا' };
  return TITLES[section];
}

const NOTES = {
  NOT_A_COMPATIBILITY_CHECK: t(
    'We have not checked whether these products can be used together on your skin.',
    'لم نتحقق مما إذا كان يمكن استخدام هذه المنتجات معًا على بشرتك.',
  ),
  NOT_MEDICAL_ADVICE: t('Chosen from your answers and activity. This is not medical advice.', 'اختيارات بناءً على إجاباتك ونشاطك، وليست نصيحة طبية.'),
};
export function noteOf(section: Section, personalized: boolean) {
  const code = section === 'COMPLEMENTARY' || section === 'BOUGHT_TOGETHER' ? 'NOT_A_COMPATIBILITY_CHECK' : personalized ? 'NOT_MEDICAL_ADVICE' : null;
  return code ? { code, ...NOTES[code] } : null;
}
