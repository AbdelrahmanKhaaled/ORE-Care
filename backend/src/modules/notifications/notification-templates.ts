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
] as const;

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

const TEMPLATES: Record<NotificationTemplateKey, Template> = {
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
    en: { title: 'Your order is being prepared', body: (x) => `We are preparing your order ${p(x, 'orderNumber')}.` },
    ar: { title: 'جارٍ تجهيز طلبك', body: (x) => `نقوم الآن بتجهيز طلبك رقم ${p(x, 'orderNumber')}.` },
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
};

/** Title and body of a template in `language` (English when the language has no text). */
export function renderNotificationTemplate(
  ref: NotificationTemplateRef,
  language: AppLanguage = DEFAULT_LANGUAGE,
): RenderedNotification {
  const template = TEMPLATES[ref.key];
  const text = template[language] ?? template[DEFAULT_LANGUAGE];
  return { title: text.title, body: text.body(ref.params ?? {}) };
}
