import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import type { PermissionGuard } from '../../common/middlewares/permission.middleware.js';
import { requireRole } from '../../common/middlewares/role.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import { createAuditRoutes } from '../audit/audit.routes.js';
import type { AuditController } from '../audit/audit.controller.js';
import type { AdminBannersController } from '../banners/banners.controller.js';
import { createAdminBannersRoutes } from '../banners/banners.routes.js';
import type { AdminCouponsController } from '../coupons/coupons.controller.js';
import { createAdminCouponsRoutes } from '../coupons/coupons.routes.js';
import type { AdminLoyaltyController } from '../loyalty/loyalty.controller.js';
import { createAdminLoyaltyRoutes } from '../loyalty/loyalty.routes.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { PermissionsController } from '../permissions/permissions.controller.js';
import { createPermissionsRoutes } from '../permissions/permissions.routes.js';
import type { UploadsController } from '../uploads/uploads.controller.js';
import { createUploadsRoutes } from '../uploads/uploads.routes.js';
import type { AnalyticsController } from './analytics/analytics.controller.js';
import type { AdminBrandsController } from './brands/brands.controller.js';
import type { AdminCartsController } from './carts/carts.controller.js';
import type { AdminCategoriesController } from './categories/categories.controller.js';
import type { DashboardController } from './dashboard/dashboard.controller.js';
import type { AdminInventoryController } from './inventory/inventory.controller.js';
import type { AdminOrdersController } from './orders/orders.controller.js';
import type { AdminProductsController } from './products/products.controller.js';
import type { AdminReviewsController } from './reviews/reviews.controller.js';
import type { AdminUsersController } from './users/users.controller.js';
import {
  abandonedCartListQuerySchema,
  adminOrderListQuerySchema,
  adminOrderStatusSchema,
  analyticsQuerySchema,
  brandListQuerySchema,
  categoryListQuerySchema,
  createBrandSchema,
  createCategorySchema,
  createProductSchema,
  idParamSchema,
  inventoryListQuerySchema,
  movementListQuerySchema,
  productListQuerySchema,
  reviewListQuerySchema,
  reviewStatusSchema,
  stockAdjustmentSchema,
  updateBrandSchema,
  updateCategorySchema,
  updateProductSchema,
  userListQuerySchema,
  userStatusSchema,
  variantIdParamSchema,
} from './admin.validation.js';

/**
 * Brand and category lists are lookups for the product screens (filters and
 * the product form) and the category parent picker, so product and category
 * editors may read them without the brand/category view permission. Detail
 * and write endpoints keep their own codes.
 */
const BRAND_LOOKUP_CODES = [
  PermissionCode.BRANDS_VIEW,
  PermissionCode.PRODUCTS_VIEW,
  PermissionCode.PRODUCTS_CREATE,
  PermissionCode.PRODUCTS_UPDATE,
] as const;

const CATEGORY_LOOKUP_CODES = [
  PermissionCode.CATEGORIES_VIEW,
  PermissionCode.CATEGORIES_CREATE,
  PermissionCode.CATEGORIES_UPDATE,
  PermissionCode.PRODUCTS_VIEW,
  PermissionCode.PRODUCTS_CREATE,
  PermissionCode.PRODUCTS_UPDATE,
] as const;

export interface AdminControllers {
  dashboard: DashboardController;
  products: AdminProductsController;
  categories: AdminCategoriesController;
  brands: AdminBrandsController;
  orders: AdminOrdersController;
  users: AdminUsersController;
  inventory: AdminInventoryController;
  reviews: AdminReviewsController;
  analytics: AnalyticsController;
  carts: AdminCartsController;
  permissions: PermissionsController;
  audit: AuditController;
  loyalty: AdminLoyaltyController;
  coupons: AdminCouponsController;
  banners: AdminBannersController;
  uploads: UploadsController;
}

/**
 * @openapi
 * components:
 *   responses:
 *     AdminUnauthorized:
 *       description: Missing or invalid access token
 *     AdminForbidden:
 *       description: Authenticated user is not ADMIN or SUPER_ADMIN
 */
export function createAdminRoutes(
  controllers: AdminControllers,
  authMiddleware: RequestHandler = defaultAuthenticate,
  permit: PermissionGuard,
): Router {
  const router = Router();
  const {
    dashboard,
    products,
    categories,
    brands,
    orders,
    users,
    inventory,
    reviews,
    analytics,
    carts,
    permissions,
    audit,
    loyalty,
    coupons,
    banners,
    uploads,
  } = controllers;

  // Every admin endpoint requires an authenticated ADMIN or SUPER_ADMIN.
  // Route-level permit() runs before validate() so a missing permission never reaches Zod.
  router.use(authMiddleware, requireRole('ADMIN', 'SUPER_ADMIN'));
  router.use(createPermissionsRoutes(permissions, permit));
  router.use(createAuditRoutes(audit, permit));
  router.use(createAdminLoyaltyRoutes(loyalty, permit));
  router.use(createAdminCouponsRoutes(coupons, permit));
  router.use(createAdminBannersRoutes(banners, permit));
  router.use(createUploadsRoutes(uploads, permit));

  // ---------------------------------------------------------------------------
  // Dashboard & analytics
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /admin/dashboard:
   *   get:
   *     summary: Store overview (totals, low stock, recent orders)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Dashboard statistics
   *       401:
   *         $ref: '#/components/responses/AdminUnauthorized'
   *       403:
   *         $ref: '#/components/responses/AdminForbidden'
   */
  router.get('/dashboard', permit(PermissionCode.DASHBOARD_VIEW), dashboard.getDashboard);

  /**
   * @openapi
   * /admin/analytics:
   *   get:
   *     summary: Sales summary and trend, top products/categories, customer and skin statistics
   *     description: The sales trend is bucketed by day (≤ 62 days), week (≤ 1 year) or month, in UTC.
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: from, schema: { type: string, format: date-time } }
   *       - { in: query, name: to, schema: { type: string, format: date-time } }
   *       - { in: query, name: top, schema: { type: integer, default: 10, maximum: 50 } }
   *     responses:
   *       200:
   *         description: Analytics report
   *       401:
   *         $ref: '#/components/responses/AdminUnauthorized'
   *       403:
   *         $ref: '#/components/responses/AdminForbidden'
   *       422:
   *         description: Invalid query
   */
  router.get('/analytics', permit(PermissionCode.ANALYTICS_VIEW), validate({ query: analyticsQuerySchema }), analytics.getAnalytics);

  // ---------------------------------------------------------------------------
  // Products
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /admin/products:
   *   get:
   *     summary: List products (all statuses)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, default: 20, maximum: 100 } }
   *       - { in: query, name: search, schema: { type: string } }
   *       - { in: query, name: status, schema: { type: string, enum: [DRAFT, ACTIVE, ARCHIVED] } }
   *       - { in: query, name: brandId, schema: { type: string, format: uuid } }
   *       - { in: query, name: categoryId, schema: { type: string, format: uuid } }
   *       - { in: query, name: includeDeleted, schema: { type: boolean, default: false } }
   *     responses:
   *       200:
   *         description: Paginated products
   *   post:
   *     summary: Create a product with variants, images and skin attributes
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [brandId, name, variants]
   *     responses:
   *       201:
   *         description: Product created
   *       400:
   *         description: Referenced brand/category/skin attribute not found
   *       409:
   *         description: Slug or SKU already in use
   *       422:
   *         description: Validation error
   */
  router.get('/products', permit(PermissionCode.PRODUCTS_VIEW), validate({ query: productListQuerySchema }), products.list);
  router.post('/products', permit(PermissionCode.PRODUCTS_CREATE), validate({ body: createProductSchema }), products.create);

  /**
   * @openapi
   * /admin/products/{id}:
   *   get:
   *     summary: Get product details
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Product details
   *       404:
   *         description: Product not found
   *   patch:
   *     summary: Update product, status, variants (upsert by id) or images (replace)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Product updated
   *       404:
   *         description: Product not found
   *       409:
   *         description: Slug or SKU already in use
   *   delete:
   *     summary: Soft-delete (archive) a product
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Product deleted
   *       404:
   *         description: Product not found
   */
  router.get('/products/:id', permit(PermissionCode.PRODUCTS_VIEW), validate({ params: idParamSchema }), products.getById);
  router.patch(
    '/products/:id',
    permit(PermissionCode.PRODUCTS_UPDATE),
    validate({ params: idParamSchema, body: updateProductSchema }),
    products.update,
  );
  router.delete('/products/:id', permit(PermissionCode.PRODUCTS_DELETE), validate({ params: idParamSchema }), products.remove);

  // ---------------------------------------------------------------------------
  // Categories
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /admin/categories:
   *   get:
   *     summary: List categories
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: search, schema: { type: string } }
   *       - { in: query, name: parentId, schema: { type: string, format: uuid } }
   *       - { in: query, name: isActive, schema: { type: boolean } }
   *     responses:
   *       200:
   *         description: Paginated categories
   *   post:
   *     summary: Create a category
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       201:
   *         description: Category created
   *       409:
   *         description: Slug or name already in use
   * /admin/categories/{id}:
   *   get:
   *     summary: Get a category
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Category
   *       404:
   *         description: Category not found
   *   patch:
   *     summary: Update a category
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Category updated
   *       400:
   *         description: Parent not found or would create a cycle
   *   delete:
   *     summary: Soft-delete a category
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Category deleted
   *       409:
   *         description: Category has sub-categories
   */
  router.get('/categories', permit(CATEGORY_LOOKUP_CODES), validate({ query: categoryListQuerySchema }), categories.list);
  router.post('/categories', permit(PermissionCode.CATEGORIES_CREATE), validate({ body: createCategorySchema }), categories.create);
  router.get('/categories/:id', permit(PermissionCode.CATEGORIES_VIEW), validate({ params: idParamSchema }), categories.getById);
  router.patch(
    '/categories/:id',
    permit(PermissionCode.CATEGORIES_UPDATE),
    validate({ params: idParamSchema, body: updateCategorySchema }),
    categories.update,
  );
  router.delete('/categories/:id', permit(PermissionCode.CATEGORIES_DELETE), validate({ params: idParamSchema }), categories.remove);

  // ---------------------------------------------------------------------------
  // Brands
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /admin/brands:
   *   get:
   *     summary: List brands
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Paginated brands
   *   post:
   *     summary: Create a brand
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       201:
   *         description: Brand created
   *       409:
   *         description: Name or slug already in use
   * /admin/brands/{id}:
   *   get:
   *     summary: Get a brand
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Brand
   *       404:
   *         description: Brand not found
   *   patch:
   *     summary: Update a brand
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Brand updated
   *   delete:
   *     summary: Soft-delete a brand
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Brand deleted
   *       409:
   *         description: Brand still has products
   */
  router.get('/brands', permit(BRAND_LOOKUP_CODES), validate({ query: brandListQuerySchema }), brands.list);
  router.post('/brands', permit(PermissionCode.BRANDS_CREATE), validate({ body: createBrandSchema }), brands.create);
  router.get('/brands/:id', permit(PermissionCode.BRANDS_VIEW), validate({ params: idParamSchema }), brands.getById);
  router.patch(
    '/brands/:id',
    permit(PermissionCode.BRANDS_UPDATE),
    validate({ params: idParamSchema, body: updateBrandSchema }),
    brands.update,
  );
  router.delete('/brands/:id', permit(PermissionCode.BRANDS_DELETE), validate({ params: idParamSchema }), brands.remove);

  // ---------------------------------------------------------------------------
  // Abandoned carts
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /admin/carts/abandoned:
   *   get:
   *     summary: Abandoned carts, most recently abandoned first
   *     description: >
   *       A cart is abandoned 1 hour after its last product addition (adding an item or adding more of it,
   *       including reorders) while it still has items and belongs to a non-deleted customer. Quantity edits,
   *       removals and coupons do not restart the timer; checkout empties the cart, so ordered carts drop out.
   *       Values use today's prices after product discounts.
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, default: 20, maximum: 100 } }
   *       - { in: query, name: search, schema: { type: string, maxLength: 100 }, description: Customer name, phone or email }
   *     responses:
   *       200:
   *         description: "Paginated { cartId, customer, itemCount, totalUnits, currentSubtotal, unavailableItemCount, currency, lastActivityAt, abandonedSince }"
   *       401:
   *         $ref: '#/components/responses/AdminUnauthorized'
   *       403:
   *         description: Not an admin, or missing CARTS_VIEW
   *       422:
   *         description: Invalid query
   * /admin/carts/abandoned/{id}:
   *   get:
   *     summary: One abandoned cart with its customer, items at today's prices, totals and coupon
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid }, description: Cart ID }
   *     responses:
   *       200:
   *         description: Abandoned cart
   *       403:
   *         description: Not an admin, or missing CARTS_VIEW
   *       404:
   *         description: No such cart, or the cart is not abandoned right now
   */
  router.get(
    '/carts/abandoned',
    permit(PermissionCode.CARTS_VIEW),
    validate({ query: abandonedCartListQuerySchema }),
    carts.listAbandoned,
  );
  router.get('/carts/abandoned/:id', permit(PermissionCode.CARTS_VIEW), validate({ params: idParamSchema }), carts.getAbandoned);

  // ---------------------------------------------------------------------------
  // Orders
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /admin/orders:
   *   get:
   *     summary: List all orders with status counts
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: status, schema: { type: string } }
   *       - { in: query, name: search, schema: { type: string }, description: 'Order number, customer name or phone' }
   *       - { in: query, name: from, schema: { type: string, format: date-time } }
   *       - { in: query, name: to, schema: { type: string, format: date-time } }
   *     responses:
   *       200:
   *         description: Paginated orders
   * /admin/orders/{id}:
   *   get:
   *     summary: Get order details
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Order details
   *       404:
   *         description: Order not found
   * /admin/orders/{id}/status:
   *   patch:
   *     summary: Move an order to the next status
   *     description: CONFIRMED confirms a PENDING order (deducts stock); CANCELLED cancels a PENDING order (note becomes the cancel reason); later statuses follow the order flow.
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [status]
   *             properties:
   *               status: { type: string, enum: [CONFIRMED, PREPARING, OUT_FOR_DELIVERY, DELIVERED, CANCELLED] }
   *               note: { type: string, maxLength: 255 }
   *     responses:
   *       200:
   *         description: Status updated
   *       404:
   *         description: Order not found
   *       409:
   *         description: Invalid status transition, insufficient stock or concurrent update
   */
  router.get('/orders', permit(PermissionCode.ORDERS_VIEW), validate({ query: adminOrderListQuerySchema }), orders.list);
  router.get('/orders/:id', permit(PermissionCode.ORDERS_VIEW), validate({ params: idParamSchema }), orders.getById);
  router.patch(
    '/orders/:id/status',
    permit(PermissionCode.ORDERS_UPDATE_STATUS),
    validate({ params: idParamSchema, body: adminOrderStatusSchema }),
    orders.updateStatus,
  );

  // ---------------------------------------------------------------------------
  // Users
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /admin/users:
   *   get:
   *     summary: List users (customers by default)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: search, schema: { type: string } }
   *       - { in: query, name: status, schema: { type: string, enum: [ACTIVE, SUSPENDED] } }
   *       - { in: query, name: role, schema: { type: string, default: CUSTOMER } }
   *     responses:
   *       200:
   *         description: Paginated users (no credentials)
   * /admin/users/{id}:
   *   get:
   *     summary: Get a user profile
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: User details
   *       404:
   *         description: User not found
   * /admin/users/{id}/status:
   *   patch:
   *     summary: Activate or suspend a user
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [status]
   *             properties:
   *               status: { type: string, enum: [ACTIVE, SUSPENDED] }
   *     responses:
   *       200:
   *         description: Status updated
   *       403:
   *         description: Own account or insufficient role
   *       404:
   *         description: User not found
   */
  router.get('/users', permit(PermissionCode.USERS_VIEW), validate({ query: userListQuerySchema }), users.list);
  router.get('/users/:id', permit(PermissionCode.USERS_VIEW), validate({ params: idParamSchema }), users.getById);
  router.patch(
    '/users/:id/status',
    permit(PermissionCode.USERS_UPDATE),
    validate({ params: idParamSchema, body: userStatusSchema }),
    users.updateStatus,
  );

  // ---------------------------------------------------------------------------
  // Inventory
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /admin/inventory:
   *   get:
   *     summary: List variant stock levels
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: search, schema: { type: string }, description: SKU or product name }
   *       - { in: query, name: lowStock, schema: { type: boolean }, description: At or below threshold, including empty }
   *       - { in: query, name: stockStatus, schema: { type: string, enum: [low, out] }, description: "low = 1..threshold, out = 0" }
   *     responses:
   *       200:
   *         description: Paginated inventory
   * /admin/inventory/{variantId}/movements:
   *   get:
   *     summary: Stock movement history of a variant
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: variantId, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Variant stock summary plus paginated movements with performer names
   *       404:
   *         description: Variant not found
   * /admin/inventory/{variantId}/adjust:
   *   patch:
   *     summary: Manually adjust stock (RESTOCK, ADJUSTMENT, RETURN)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: variantId, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Stock adjusted
   *       400:
   *         description: Negative stock or inactive variant
   *       404:
   *         description: Variant not found
   */
  router.get('/inventory', permit(PermissionCode.INVENTORY_VIEW), validate({ query: inventoryListQuerySchema }), inventory.list);
  router.get(
    '/inventory/:variantId/movements',
    permit(PermissionCode.INVENTORY_VIEW),
    validate({ params: variantIdParamSchema, query: movementListQuerySchema }),
    inventory.getMovements,
  );
  router.patch(
    '/inventory/:variantId/adjust',
    permit(PermissionCode.INVENTORY_ADJUST),
    validate({ params: variantIdParamSchema, body: stockAdjustmentSchema }),
    inventory.adjust,
  );

  // ---------------------------------------------------------------------------
  // Reviews
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /admin/reviews:
   *   get:
   *     summary: List product reviews (published and hidden)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: search, schema: { type: string, maxLength: 100 }, description: Reviewer name, product name or comment }
   *       - { in: query, name: status, schema: { type: string, enum: [PUBLISHED, HIDDEN] } }
   *       - { in: query, name: productId, schema: { type: string, format: uuid } }
   *       - { in: query, name: rating, schema: { type: integer, minimum: 1, maximum: 5 } }
   *     responses:
   *       200:
   *         description: Paginated reviews
   * /admin/reviews/{id}/status:
   *   patch:
   *     summary: Hide or publish a review
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [status]
   *             properties:
   *               status: { type: string, enum: [PUBLISHED, HIDDEN] }
   *     responses:
   *       200:
   *         description: Review status updated (product rating refreshed)
   *       404:
   *         description: Review not found
   */
  router.get('/reviews', permit(PermissionCode.REVIEWS_VIEW), validate({ query: reviewListQuerySchema }), reviews.list);
  router.patch(
    '/reviews/:id/status',
    permit(PermissionCode.REVIEWS_MODERATE),
    validate({ params: idParamSchema, body: reviewStatusSchema }),
    reviews.updateStatus,
  );

  return router;
}
