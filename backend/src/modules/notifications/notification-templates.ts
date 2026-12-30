import { type AppLanguage, DEFAULT_LANGUAGE } from '../../common/utils/language.js';

/**
 * Every localized notification text, in one place. A producer (e.g. orders.notifications.ts) names a template and its
 * parameters; NotificationsService renders it in the recipient's language when the notification is stored and pushed.
 * Only title and body are translated: notification `data` (ids, status enums, types) is never localized.
 */
export const NOTIFICATION_TEMPLATE_KEYS = [
  'ORDER_CREATED',
  'ORDER_CONFIRMED_DELIVERY',
  'ORDER_CONFIRMED_PICKUP',
  'ORDER_PREPARING',
  'ORDER_OUT_FOR_DELIVERY',
  'ORDER_DELIVERED',
  'ORDER_READY_FOR_PICKUP',
  'ORDER_PICKED_UP',
  'ORDER_CANCELLED',
  'RETURN_APPROVED',
  'RETURN_REJECTED',
  'RETURN_RECEIVED',
  'REFUND_PAYOUT_DETAILS_NEEDED',
  'REFUND_SUCCEEDED',
  'REFUND_REQUEST_RECEIVED',
  'REFUND_REQUEST_APPROVED',
  'REFUND_REQUEST_REJECTED',
  'REFUND_REQUEST_PROCESSING',
  'REFUND_REQUEST_REFUNDED',
  'REFUND_REQUEST_FAILED',
  'REFUND_REQUEST_UNKNOWN',
  'ORDER_EXPECTED_DELIVERY',
  'ORDER_DELIVERY_POSTPONED',
  'ORDER_COMPLETED',
  'EXCHANGE_REQUEST_RECEIVED',
  'EXCHANGE_REQUEST_APPROVED',
  'EXCHANGE_REQUEST_REJECTED',
  'EXCHANGE_COMPLETED',
  'CANCELLATION_REQUEST_RECEIVED',
  'CANCELLATION_REQUEST_APPROVED',
  'CANCELLATION_REQUEST_REJECTED',
  'RETURN_ITEMS_INSPECTED',
  'ROUTINE_REMINDER_MORNING',
  'ROUTINE_REMINDER_EVENING',
] as const;

/**
 * Templates whose body ends with the customer-facing administrator note of the transition when the producer passes a
 * non-empty `note` parameter. Internal notes never reach a producer, so they can never reach a template.
 */
const NOTE_TEMPLATE_KEYS: ReadonlySet<NotificationTemplateKey> = new Set<NotificationTemplateKey>([
  'ORDER_CONFIRMED_DELIVERY',
  'ORDER_CONFIRMED_PICKUP',
  'ORDER_PREPARING',
  'ORDER_OUT_FOR_DELIVERY',
  'ORDER_DELIVERED',
  'ORDER_READY_FOR_PICKUP',
  'ORDER_PICKED_UP',
  'ORDER_CANCELLED',
  'REFUND_REQUEST_RECEIVED',
  'REFUND_REQUEST_APPROVED',
  'REFUND_REQUEST_REJECTED',
  'REFUND_REQUEST_PROCESSING',
  'REFUND_REQUEST_REFUNDED',
  'REFUND_REQUEST_FAILED',
  'REFUND_REQUEST_UNKNOWN',
  'EXCHANGE_REQUEST_RECEIVED',
  'EXCHANGE_REQUEST_APPROVED',
  'EXCHANGE_REQUEST_REJECTED',
  'EXCHANGE_COMPLETED',
  'CANCELLATION_REQUEST_RECEIVED',
  'CANCELLATION_REQUEST_APPROVED',
  'CANCELLATION_REQUEST_REJECTED',
  'RETURN_ITEMS_INSPECTED',
]);

export type NotificationTemplateKey = (typeof NOTIFICATION_TEMPLATE_KEYS)[number];

/** Template parameters are plain strings (already formatted by the producer). */
export type NotificationTemplateParams = Record<string, string>;

export interface NotificationTemplateRef {
  key: NotificationTemplateKey;
  params?: NotificationTemplateParams;
}

export interface RenderedNotification {
  title: string;
  body: string;
}

type Text = (params: NotificationTemplateParams) => string;
type Template = Record<AppLanguage, { title: string; body: Text }>;

const p = (params: NotificationTemplateParams, name: string): string => params[name] ?? '';

/**
 * `expectedDeliveryDate` is a calendar date (YYYY-MM-DD, already expressed in the store's time zone by the producer). It is
 * rendered per language and never shifted by a time zone (the provider's date is the customer's date).
 */
function formatDeliveryDate(value: string | undefined, language: AppLanguage): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value ?? '';
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return value;
  const locale = language === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB';
  return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}
const expectedEn = (x: NotificationTemplateParams): string =>
  (x.expectedDeliveryDate ? ` Expected delivery: ${formatDeliveryDate(x.expectedDeliveryDate, 'en')}.` : '');
const expectedAr = (x: NotificationTemplateParams): string =>
  (x.expectedDeliveryDate ? ` موعد التوصيل المتوقع: ${formatDeliveryDate(x.expectedDeliveryDate, 'ar')}.` : '');

const noteEn = (x: NotificationTemplateParams): string => (x.note ? ` Note from ORE Care: ${x.note}` : '');
const noteAr = (x: NotificationTemplateParams): string => (x.note ? ` ملاحظة من ORE Care: ${x.note}` : '');

const TEMPLATES: Record<NotificationTemplateKey, Template> = {
  // Shown on a locked phone, so they never name a product or anything about the customer's skin.
  ROUTINE_REMINDER_MORNING: {
    en: { title: 'Morning routine', body: () => 'It is time for your morning routine. Open ORE Care to see your steps.' },
    ar: { title: 'الروتين الصباحي', body: () => 'حان وقت روتينك الصباحي. افتح ORE Care لعرض خطواتك.' },
  },
  ROUTINE_REMINDER_EVENING: {
    en: { title: 'Evening routine', body: () => 'It is time for your evening routine. Open ORE Care to see your steps.' },
    ar: { title: 'الروتين المسائي', body: () => 'حان وقت روتينك المسائي. افتح ORE Care لعرض خطواتك.' },
  },
  ORDER_CREATED: {
    en: { title: 'Order received', body: (x) => `We have received your order ${p(x, 'orderNumber')} and will confirm it shortly.` },
    ar: { title: 'استلمنا طلبك', body: (x) => `استلمنا طلبك رقم ${p(x, 'orderNumber')} وسنقوم بتأكيده قريبًا.` },
  },
  ORDER_CONFIRMED_DELIVERY: {
    en: {
      title: 'Order confirmed',
      body: (x) => `Your order ${p(x, 'orderNumber')} has been confirmed. Delivery: ${p(x, 'deliveryFee')} ${p(x, 'currency')}. Total: ${p(x, 'totalAmount')} ${p(x, 'currency')}.`,
    },
    ar: {
      title: 'تم تأكيد طلبك',
      body: (x) => `تم تأكيد طلبك رقم ${p(x, 'orderNumber')}. رسوم التوصيل: ${p(x, 'deliveryFee')} ${p(x, 'currency')}. الإجمالي: ${p(x, 'totalAmount')} ${p(x, 'currency')}.`,
    },
  },
  ORDER_CONFIRMED_PICKUP: {
    en: {
      title: 'Order confirmed',
      body: (x) => `Your order ${p(x, 'orderNumber')} has been confirmed. Collect from ${p(x, 'branchName')}, ${p(x, 'branchAddress')}.`
        + (x.estimatedReadyAt ? ` Expected ready: ${x.estimatedReadyAt}.` : ''),
    },
    ar: {
      title: 'تم تأكيد طلبك',
      body: (x) => `تم تأكيد طلبك رقم ${p(x, 'orderNumber')}. يمكنك استلامه من ${p(x, 'branchName')}، ${p(x, 'branchAddress')}.`
        + (x.estimatedReadyAt ? ` الموعد المتوقع لجاهزية الطلب: ${x.estimatedReadyAt}.` : ''),
    },
  },
  ORDER_PREPARING: {
    // The expected delivery is appended only when the carrier returned one; it is never estimated locally.
    en: { title: 'Your order is being prepared', body: (x) => `Your order ${p(x, 'orderNumber')} has been confirmed and is being prepared.${expectedEn(x)}` },
    ar: { title: 'جارٍ تجهيز طلبك', body: (x) => `تم تأكيد طلبك رقم ${p(x, 'orderNumber')} وجارٍ تجهيزه.${expectedAr(x)}` },
  },
  ORDER_OUT_FOR_DELIVERY: {
    en: { title: 'Your order is on the way', body: (x) => `Your order ${p(x, 'orderNumber')} is out for delivery.` },
    ar: { title: 'طلبك في الطريق إليك', body: (x) => `طلبك رقم ${p(x, 'orderNumber')} خرج للتوصيل.` },
  },
  ORDER_DELIVERED: {
    en: { title: 'Order delivered', body: (x) => `Your order ${p(x, 'orderNumber')} has been delivered. Enjoy!` },
    ar: { title: 'تم توصيل طلبك', body: (x) => `تم توصيل طلبك رقم ${p(x, 'orderNumber')}. نتمنى أن ينال إعجابك!` },
  },
  ORDER_READY_FOR_PICKUP: {
    en: { title: 'Ready for pickup', body: (x) => `Your order ${p(x, 'orderNumber')} is ready for collection at your confirmed branch.` },
    ar: { title: 'طلبك جاهز للاستلام', body: (x) => `طلبك رقم ${p(x, 'orderNumber')} جاهز للاستلام من الفرع المؤكد.` },
  },
  ORDER_PICKED_UP: {
    en: { title: 'Order collected', body: (x) => `Your order ${p(x, 'orderNumber')} has been collected. Enjoy!` },
    ar: { title: 'تم استلام طلبك من الفرع', body: (x) => `تم استلام طلبك رقم ${p(x, 'orderNumber')}. نتمنى أن ينال إعجابك!` },
  },
  ORDER_CANCELLED: {
    en: { title: 'Order cancelled', body: (x) => `Your order ${p(x, 'orderNumber')} has been cancelled.` },
    ar: { title: 'تم إلغاء طلبك', body: (x) => `تم إلغاء طلبك رقم ${p(x, 'orderNumber')}.` },
  },
  RETURN_APPROVED: {
    en: { title: 'Return approved', body: (x) => `Your return request for order ${p(x, 'orderNumber')} has been approved.` },
    ar: { title: 'تمت الموافقة على طلب الإرجاع', body: (x) => `تمت الموافقة على طلب الإرجاع الخاص بطلبك رقم ${p(x, 'orderNumber')}.` },
  },
  RETURN_REJECTED: {
    en: { title: 'Return request declined', body: (x) => `Your return request for order ${p(x, 'orderNumber')} could not be accepted.` },
    ar: { title: 'تعذّر قبول طلب الإرجاع', body: (x) => `تعذّر قبول طلب الإرجاع الخاص بطلبك رقم ${p(x, 'orderNumber')}.` },
  },
  RETURN_RECEIVED: {
    en: { title: 'Return received', body: (x) => `We received the returned items of order ${p(x, 'orderNumber')}.` },
    ar: { title: 'تم استلام المرتجع', body: (x) => `استلمنا المنتجات المرتجعة من طلبك رقم ${p(x, 'orderNumber')}.` },
  },
  REFUND_PAYOUT_DETAILS_NEEDED: {
    en: { title: 'Refund details needed', body: (x) => `Please add your refund payout details for order ${p(x, 'orderNumber')} so we can send your refund.` },
    ar: { title: 'نحتاج بيانات الاسترداد', body: (x) => `يرجى إضافة بيانات استلام المبلغ المسترد لطلبك رقم ${p(x, 'orderNumber')} حتى نتمكن من إرساله إليك.` },
  },
  REFUND_SUCCEEDED: {
    en: { title: 'Refund sent', body: (x) => `Your refund for order ${p(x, 'orderNumber')} has been sent.` },
    ar: { title: 'تم إرسال المبلغ المسترد', body: (x) => `تم إرسال المبلغ المسترد الخاص بطلبك رقم ${p(x, 'orderNumber')}.` },
  },
  REFUND_REQUEST_RECEIVED: {
    en: { title: 'Refund request received', body: (x) => `We received your refund request for order ${p(x, 'orderNumber')} and will review it shortly.` },
    ar: { title: 'استلمنا طلب الاسترداد', body: (x) => `استلمنا طلب الاسترداد الخاص بطلبك رقم ${p(x, 'orderNumber')} وسنراجعه قريبًا.` },
  },
  REFUND_REQUEST_APPROVED: {
    en: { title: 'Refund request approved', body: (x) => `Your refund request for order ${p(x, 'orderNumber')} was approved for ${p(x, 'amount')} ${p(x, 'currency')}. The money has not been sent yet; we will notify you when it is.` },
    ar: { title: 'تمت الموافقة على طلب الاسترداد', body: (x) => `تمت الموافقة على طلب الاسترداد الخاص بطلبك رقم ${p(x, 'orderNumber')} بمبلغ ${p(x, 'amount')} ${p(x, 'currency')}. لم يتم تحويل المبلغ بعد وسنخطرك عند إرساله.` },
  },
  REFUND_REQUEST_REJECTED: {
    en: { title: 'Refund request declined', body: (x) => `Your refund request for order ${p(x, 'orderNumber')} could not be accepted.` },
    ar: { title: 'تعذّر قبول طلب الاسترداد', body: (x) => `تعذّر قبول طلب الاسترداد الخاص بطلبك رقم ${p(x, 'orderNumber')}.` },
  },
  REFUND_REQUEST_PROCESSING: {
    en: { title: 'Refund in progress', body: (x) => `We started sending your refund for order ${p(x, 'orderNumber')}.` },
    ar: { title: 'جارٍ تنفيذ الاسترداد', body: (x) => `بدأنا إرسال المبلغ المسترد الخاص بطلبك رقم ${p(x, 'orderNumber')}.` },
  },
  REFUND_REQUEST_REFUNDED: {
    en: { title: 'Refund sent', body: (x) => `Your refund of ${p(x, 'amount')} ${p(x, 'currency')} for order ${p(x, 'orderNumber')} has been sent.` },
    ar: { title: 'تم إرسال المبلغ المسترد', body: (x) => `تم إرسال المبلغ المسترد ${p(x, 'amount')} ${p(x, 'currency')} الخاص بطلبك رقم ${p(x, 'orderNumber')}.` },
  },
  REFUND_REQUEST_FAILED: {
    en: { title: 'Refund delayed', body: (x) => `We could not send your refund for order ${p(x, 'orderNumber')} yet. We will try again and keep you posted.` },
    ar: { title: 'تأخر الاسترداد', body: (x) => `لم نتمكن من إرسال المبلغ المسترد لطلبك رقم ${p(x, 'orderNumber')} بعد. سنعيد المحاولة ونوافيك بالمستجدات.` },
  },
  REFUND_REQUEST_UNKNOWN: {
    en: { title: 'Refund under review', body: (x) => `Your refund for order ${p(x, 'orderNumber')} is being verified. We will confirm once it is complete.` },
    ar: { title: 'الاسترداد قيد المراجعة', body: (x) => `جارٍ التحقق من المبلغ المسترد لطلبك رقم ${p(x, 'orderNumber')}. سنؤكد لك فور اكتماله.` },
  },
  ORDER_EXPECTED_DELIVERY: {
    en: { title: 'Expected delivery date', body: (x) => `Your order ${p(x, 'orderNumber')} has been confirmed and is being prepared.${expectedEn(x)}` },
    ar: { title: 'موعد التوصيل المتوقع', body: (x) => `تم تأكيد طلبك رقم ${p(x, 'orderNumber')} وجارٍ تجهيزه.${expectedAr(x)}` },
  },
  ORDER_DELIVERY_POSTPONED: {
    en: { title: 'Delivery postponed', body: (x) => `The delivery of your order ${p(x, 'orderNumber')} has been postponed by the courier. You can follow it in your order tracking.` },
    ar: { title: 'تم تأجيل التوصيل', body: (x) => `أجّلت شركة الشحن توصيل طلبك رقم ${p(x, 'orderNumber')}. يمكنك متابعته من صفحة تتبع الطلب.` },
  },
  ORDER_COMPLETED: {
    en: { title: 'Order completed', body: (x) => `Your order ${p(x, 'orderNumber')} is complete. Thank you for shopping with ORE Care.` },
    ar: { title: 'اكتمل طلبك', body: (x) => `اكتمل طلبك رقم ${p(x, 'orderNumber')}. شكرًا لتسوقك من ORE Care.` },
  },
  EXCHANGE_REQUEST_RECEIVED: {
    en: { title: 'Exchange request received', body: (x) => `We received your exchange request for order ${p(x, 'orderNumber')} and will review it shortly.` },
    ar: { title: 'استلمنا طلب الاستبدال', body: (x) => `استلمنا طلب الاستبدال الخاص بطلبك رقم ${p(x, 'orderNumber')} وسنراجعه قريبًا.` },
  },
  EXCHANGE_REQUEST_APPROVED: {
    en: { title: 'Exchange request approved', body: (x) => `Your exchange request for order ${p(x, 'orderNumber')} was approved. We will contact you about returning the items.` },
    ar: { title: 'تمت الموافقة على طلب الاستبدال', body: (x) => `تمت الموافقة على طلب الاستبدال الخاص بطلبك رقم ${p(x, 'orderNumber')}. سنتواصل معك بخصوص إرجاع المنتجات.` },
  },
  EXCHANGE_REQUEST_REJECTED: {
    en: { title: 'Exchange request declined', body: (x) => `Your exchange request for order ${p(x, 'orderNumber')} could not be accepted.` },
    ar: { title: 'تعذّر قبول طلب الاستبدال', body: (x) => `تعذّر قبول طلب الاستبدال الخاص بطلبك رقم ${p(x, 'orderNumber')}.` },
  },
  EXCHANGE_COMPLETED: {
    en: { title: 'Exchange completed', body: (x) => `The exchange for order ${p(x, 'orderNumber')} is complete.` },
    ar: { title: 'اكتمل الاستبدال', body: (x) => `اكتمل استبدال المنتجات الخاص بطلبك رقم ${p(x, 'orderNumber')}.` },
  },
  CANCELLATION_REQUEST_RECEIVED: {
    en: { title: 'Cancellation request received', body: (x) => `We received your cancellation request for order ${p(x, 'orderNumber')}. Our team will review it.` },
    ar: { title: 'استلمنا طلب الإلغاء', body: (x) => `استلمنا طلب إلغاء طلبك رقم ${p(x, 'orderNumber')} وسيقوم فريقنا بمراجعته.` },
  },
  CANCELLATION_REQUEST_APPROVED: {
    en: { title: 'Cancellation request approved', body: (x) => `Your cancellation request for order ${p(x, 'orderNumber')} was approved. We will keep you updated.` },
    ar: { title: 'تمت الموافقة على طلب الإلغاء', body: (x) => `تمت الموافقة على طلب إلغاء طلبك رقم ${p(x, 'orderNumber')} وسنوافيك بالمستجدات.` },
  },
  CANCELLATION_REQUEST_REJECTED: {
    en: { title: 'Cancellation request declined', body: (x) => `Your cancellation request for order ${p(x, 'orderNumber')} could not be accepted.` },
    ar: { title: 'تعذّر قبول طلب الإلغاء', body: (x) => `تعذّر قبول طلب إلغاء طلبك رقم ${p(x, 'orderNumber')}.` },
  },
  RETURN_ITEMS_INSPECTED: {
    en: { title: 'Returned items received', body: (x) => `We received and inspected the returned items of order ${p(x, 'orderNumber')}.` },
    ar: { title: 'تم استلام المنتجات المرتجعة', body: (x) => `استلمنا المنتجات المرتجعة من طلبك رقم ${p(x, 'orderNumber')} وتم فحصها.` },
  },
};

/** Title and body of a template in `language` (English when the language has no text). */
export function renderNotificationTemplate(
  ref: NotificationTemplateRef,
  language: AppLanguage = DEFAULT_LANGUAGE,
): RenderedNotification {
  const template = TEMPLATES[ref.key];
  const text = template[language] ?? template[DEFAULT_LANGUAGE];
  const params = ref.params ?? {};
  const note = NOTE_TEMPLATE_KEYS.has(ref.key) ? (language === 'ar' ? noteAr(params) : noteEn(params)) : '';
  return { title: text.title, body: text.body(params) + note };
}
