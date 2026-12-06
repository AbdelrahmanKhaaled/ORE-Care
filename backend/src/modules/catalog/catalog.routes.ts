import { Router } from 'express';

import { validate } from '../../common/middlewares/validation.middleware.js';
import type { CatalogController } from './catalog.controller.js';
import {
  flashDealsQuerySchema,
  productListQuerySchema,
  slugParamSchema,
} from './catalog.validation.js';

export function createCatalogRoutes(controller: CatalogController): Router {
  const router = Router();

  /**
   * @openapi
   * /catalog/categories:
   *   get:
   *     summary: List all active product categories
   *     tags: [Catalog]
   *     responses:
   *       200:
   *         description: List of active categories
   */
  router.get('/categories', controller.listCategories);

  /**
   * @openapi
   * /catalog/categories/{slug}:
   *   get:
   *     summary: Get category details and subcategories by slug
   *     tags: [Catalog]
   *     parameters:
   *       - in: path
   *         name: slug
   *         required: true
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Category details retrieved
   *       404:
   *         description: Category not found
   */
  router.get(
    '/categories/:slug',
    validate({ params: slugParamSchema }),
    controller.getCategoryBySlug,
  );

  /**
   * @openapi
   * /catalog/brands:
   *   get:
   *     summary: List all active cosmetic and skincare brands
   *     tags: [Catalog]
   *     responses:
   *       200:
   *         description: List of active brands
   */
  router.get('/brands', controller.listBrands);

  /**
   * @openapi
   * /catalog/brands/{slug}:
   *   get:
   *     summary: Get brand details by slug
   *     tags: [Catalog]
   *     parameters:
   *       - in: path
   *         name: slug
   *         required: true
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Brand details retrieved
   *       404:
   *         description: Brand not found
   */
  router.get(
    '/brands/:slug',
    validate({ params: slugParamSchema }),
    controller.getBrandBySlug,
  );

  /**
   * @openapi
   * /catalog/products:
   *   get:
   *     summary: Search, filter, and paginate active products
   *     tags: [Catalog]
   *     parameters:
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           default: 20
   *       - in: query
   *         name: search
   *         schema:
   *           type: string
   *       - in: query
   *         name: category
   *         schema:
   *           type: string
   *       - in: query
   *         name: brand
   *         schema:
   *           type: string
   *       - in: query
   *         name: sort
   *         schema:
   *           type: string
   *           enum: [newest, price_asc, price_desc, popularity]
   *           default: newest
   *     responses:
   *       200:
   *         description: Paginated product list
   *       400:
   *         description: Invalid query parameters
   */
  router.get(
    '/products',
    validate({ query: productListQuerySchema }),
    controller.listProducts,
  );

  /**
   * @openapi
   * /catalog/products/{slug}:
   *   get:
   *     summary: Get full product details by slug including price, stock and images
   *     tags: [Catalog]
   *     parameters:
   *       - in: path
   *         name: slug
   *         required: true
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Product details retrieved
   *       404:
   *         description: Product not found
   */
  router.get(
    '/products/:slug',
    validate({ params: slugParamSchema }),
    controller.getProductBySlug,
  );

  return router;
}

/** Public product routes mounted at `/products` (flash deals, best sellers; before the reviews router). */
export function createFlashDealsRoutes(controller: CatalogController): Router {
  const router = Router();

  /**
   * @openapi
   * /products/flash-deals:
   *   get:
   *     summary: Active on-sale products (mobile Home flash deals), filtered in the database
   *     tags: [Catalog]
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, default: 20, maximum: 100 } }
   *     responses:
   *       200:
   *         description: Paginated product list (same item shape as /catalog/products)
   */
  router.get('/flash-deals', validate({ query: flashDealsQuerySchema }), controller.listFlashDeals);

  /**
   * @openapi
   * /products/best-sellers:
   *   get:
   *     summary: Best-selling products by total ordered quantity (confirmed and completed orders), aggregated in the database
   *     tags: [Catalog]
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, default: 20, maximum: 100 } }
   *     responses:
   *       200:
   *         description: Paginated product list (same item shape as /catalog/products), best seller first
   */
  router.get('/best-sellers', validate({ query: flashDealsQuerySchema }), controller.listBestSellers);
  return router;
}
