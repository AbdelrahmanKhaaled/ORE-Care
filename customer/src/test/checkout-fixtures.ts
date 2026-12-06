import type { Address, DeliveryCity } from "@/types/address";
import type { OrderDetail, OrderPreview } from "@/types/order";

export function address(overrides: Partial<Address> = {}): Address {
  return {
    id: "addr-1",
    areaId: "area-nasr",
    label: "Home",
    recipientName: "Nour Hassan",
    recipientPhone: "+201000000011",
    street: "Abbas El Akkad",
    building: "15",
    floor: "3",
    apartment: "7",
    landmark: "Near the pharmacy",
    shortAddress: "ABCD1234",
    isDefault: true,
    area: { id: "area-nasr", name: "Nasr City", cityId: "city-cairo", cityName: "Cairo", isDeliverable: true },
    ...overrides,
  };
}

export const workAddress = (overrides: Partial<Address> = {}) =>
  address({
    id: "addr-2",
    areaId: "area-maadi",
    label: "Work",
    street: "Road 9",
    building: "4",
    floor: null,
    apartment: null,
    landmark: null,
    shortAddress: "WXYZ5678",
    isDefault: false,
    area: { id: "area-maadi", name: "Maadi", cityId: "city-cairo", cityName: "Cairo", isDeliverable: true },
    ...overrides,
  });

export const deliveryCities: DeliveryCity[] = [
  {
    id: "city-cairo",
    name: "Cairo",
    areas: [
      { id: "area-maadi", name: "Maadi" },
      { id: "area-nasr", name: "Nasr City" },
    ],
  },
  { id: "city-giza", name: "Giza", areas: [{ id: "area-dokki", name: "Dokki" }] },
];

export function preview(overrides: Partial<OrderPreview> = {}): OrderPreview {
  return {
    currency: "SAR",
    fulfillmentType: "DELIVERY",
    paymentMethods: ["CASH_ON_DELIVERY"],
    itemCount: 3,
    subtotalAmount: 1210,
    discountAmount: 0,
    deliveryFee: 0,
    coupon: null,
    loyaltyDiscountAmount: 0,
    totalAmount: 1210,
    loyalty: {
      availablePoints: 0,
      maxRedeemablePoints: 0,
      pointsApplied: 0,
      discountAmount: 0,
      pointValue: 0.1,
      pointsToEarn: 242,
    },
    deliveryAddress: {
      recipientName: "Nour Hassan",
      recipientPhone: "+201000000011",
      cityName: "Cairo",
      areaName: "Nasr City",
      street: "Abbas El Akkad",
      building: "15",
      floor: "3",
      apartment: "7",
      landmark: "Near the pharmacy",
      shortAddress: "ABCD1234",
    },
    items: [
      {
        productId: "prod-1",
        productName: "Hydrating Cleanser",
        brandName: "CeraVe",
        sku: "CRV-HYD-236",
        sizeLabel: "236 ml",
        imageUrl: "https://cdn.test/cleanser.jpg",
        unitPrice: 430,
        quantity: 2,
        lineTotal: 860,
      },
      {
        productId: "prod-2",
        productName: "Niacinamide Serum",
        brandName: "The Ordinary",
        sku: "TO-NIA-30",
        sizeLabel: "30 ml",
        imageUrl: null,
        unitPrice: 350,
        quantity: 1,
        lineTotal: 350,
      },
    ],
    ...overrides,
  };
}

export function orderDetail(overrides: Partial<OrderDetail> = {}): OrderDetail {
  const priced = preview();
  return {
    id: "order-1",
    orderNumber: "ORE-20261003-0001",
    status: "PENDING",
    fulfillmentType: "DELIVERY",
    currency: "SAR",
    subtotalAmount: priced.subtotalAmount,
    discountAmount: 0,
    deliveryFee: 0,
    coupon: null,
    loyaltyPointsRedeemed: 0,
    loyaltyDiscountAmount: 0,
    loyaltyPointsEarned: 0,
    totalAmount: priced.totalAmount,
    notes: null,
    deliveryAddress: priced.deliveryAddress,
    payment: { method: "CASH_ON_DELIVERY", status: "PENDING", amount: priced.totalAmount, paidAt: null },
    items: priced.items.map((item, index) => ({ ...item, id: `oi-${index}` })),
    statusHistory: [{ fromStatus: null, toStatus: "PENDING", note: null, createdAt: "2026-10-03T10:00:00.000Z" }],
    placedAt: "2026-10-03T10:00:00.000Z",
    completedAt: null,
    cancelledAt: null,
    cancelReason: null,
    canCancel: true,
    canReview: false,
    review: null,
    ...overrides,
  };
}
