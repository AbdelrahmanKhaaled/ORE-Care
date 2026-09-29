import type { SizeUnit } from '../../generated/prisma/enums.js';

export interface CartItemProductSummary {
  id: string;
  name: string;
  slug: string;
}

export interface CartItemResponse {
  id: string;
  variantId: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  product: CartItemProductSummary;
  image: string | null;
  quantity: number;
  unitPrice: number;
  compareAtPrice: number | null;
  subtotal: number;
  /** False when the variant/product was deactivated or stock dropped below the cart quantity. */
  isAvailable: boolean;
}

export interface CartSummary {
  totalItems: number;
  totalPrice: number;
}

export interface CartResponse {
  id: string;
  items: CartItemResponse[];
  summary: CartSummary;
}

export interface AddCartItemInput {
  variantId: string;
  quantity: number;
}

export interface UpdateCartItemInput {
  quantity: number;
}
