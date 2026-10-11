import { api, unwrap } from "@/services/api";
import type { ProductReviewPage, ProductReviewSort } from "@/types/review";

interface ProductReviewQuery {
  page?: number;
  limit?: number;
  sort?: ProductReviewSort;
}

/** `GET /products/:productId/reviews`, public. */
export async function listProductReviews(productId: string, query: ProductReviewQuery = {}): Promise<ProductReviewPage> {
  const response = await api.get(`/products/${encodeURIComponent(productId)}/reviews`, { params: query });
  return unwrap<ProductReviewPage>(response.data);
}
