import type {
  FulfillmentType,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from '../../generated/prisma/enums.js';

export interface OrderPaymentSummary {
  method: PaymentMethod;
  status: PaymentStatus;
  amount: number;
  paidAt: Date | string | null;
}

export interface OrderSummaryResponse {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  totalAmount: number;
  currency: string;
  itemCount: number;
  customerName: string;
  customerPhone: string;
  paymentMethod: PaymentMethod | null;
  paymentStatus: PaymentStatus | null;
  placedAt: Date | string;
}

export interface OrderItemResponse {
  id: string;
  productId: string | null;
  variantId: string | null;
  productName: string;
  brandName: string;
  sku: string;
  sizeLabel: string | null;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderAddressSnapshot {
  recipientName: string;
  recipientPhone: string;
  cityName: string;
  areaName: string;
  street: string;
  building: string;
  floor: string | null;
  apartment: string | null;
  landmark: string | null;
}

export interface OrderStatusHistoryEntry {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  note: string | null;
  createdAt: Date | string;
}

export interface OrderDetailResponse {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  currency: string;
  subtotalAmount: number;
  discountAmount: number;
  deliveryFee: number;
  totalAmount: number;
  customer: {
    name: string;
    phone: string;
    email: string | null;
  };
  notes: string | null;
  deliveryAddress: OrderAddressSnapshot | null;
  payment: OrderPaymentSummary | null;
  items: OrderItemResponse[];
  statusHistory: OrderStatusHistoryEntry[];
  placedAt: Date | string;
  completedAt: Date | string | null;
  cancelledAt: Date | string | null;
  cancelReason: string | null;
}

export interface PaginatedOrdersResponse {
  items: OrderSummaryResponse[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface CreateOrderInput {
  addressId: string;
  notes?: string;
}

export interface UpdateOrderStatusInput {
  status: OrderStatus;
  note?: string;
}
