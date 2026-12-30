import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import type { PermissionGuard } from '../../common/middlewares/permission.middleware.js';
import { requireRole } from '../../common/middlewares/role.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { adminCancellationReasons } from '../orders/orders.cancellation.js';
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
import { createSkinQuestionnaireAdminRoutes } from '../skin-questionnaire/questionnaire.admin.js';
import type { QuestionnaireService } from '../skin-questionnaire/questionnaire.service.js';
import type { ProductIntelligenceController } from '../product-intelligence/product-intelligence.controller.js';
import { createProductIntelligenceRoutes } from '../product-intelligence/product-intelligence.routes.js';
import { createRecommendationsAdminRoutes, type RecommendationsAdminService } from '../recommendations/recommendations.admin.js';
import { createSkinIntelligenceRoutes, type SkinIntelligenceAdmin } from '../skin-intelligence/skin-intelligence.module.js';
import { createRoutineAdminRoutes, type RoutineAdminService } from '../skin-routine/routine.admin.js';
import type { AdminSettingsController } from '../settings/settings.controller.js';
import { createAdminSettingsRoutes } from '../settings/settings.routes.js';
import {
  type AdminAccountDeletionController,
  createAdminAccountDeletionRoutes,
} from '../users/account-deletion.admin.js';
import type { UploadsController } from '../uploads/uploads.controller.js';
import { createUploadsRoutes } from '../uploads/uploads.routes.js';
import type { AnalyticsController } from './analytics/analytics.controller.js';
import type { AdminBranchesController } from './branches/branches.controller.js';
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
  idParamSchema,
  inventoryListQuerySchema,
  movementListQuerySchema,
  productIdParamSchema,
  productListQuerySchema,
  reviewListQuerySchema,
  reviewStatusSchema,
  updateProductSchema,
  userListQuerySchema,
  userStatusSchema,
} from './admin.validation.js';

/**
 * Brand and category lists are lookups for the product screens (filters), so
 * product viewers/editors may read them without the brand/category view
 * permission. Detail endpoints keep their own codes. Brands and categories are
 * owned by INBUCO, so there are no write endpoints.
 */
const BRAND_LOOKUP_CODES = [
  PermissionCode.BRANDS_VIEW,
  PermissionCode.PRODUCTS_VIEW,
  PermissionCode.PRODUCTS_UPDATE,
] as const;

const CATEGORY_LOOKUP_CODES = [
  PermissionCode.CATEGORIES_VIEW,
  PermissionCode.PRODUCTS_VIEW,
  PermissionCode.PRODUCTS_UPDATE,
] as const;

/** ERP branches feed the branch dropdowns of the order and inventory screens. */
const BRANCH_READ_CODES = [PermissionCode.ORDERS_VIEW, PermissionCode.INVENTORY_VIEW] as const;

export interface AdminControllers {
  dashboard: DashboardController;
  products: AdminProductsController;
  categories: AdminCategoriesController;
  brands: AdminBrandsController;
  branches: AdminBranchesController;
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
  accountDeletion: AdminAccountDeletionController;
  settings: AdminSettingsController;
  productIntelligence: ProductIntelligenceController;
  skinQuestionnaire: QuestionnaireService;
  skinRoutine: RoutineAdminService;
  /** Absent when the admin module is built without the recommendations module. */
  recommendations?: RecommendationsAdminService;
  skinIntelligence?: SkinIntelligenceAdmin;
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
    branches,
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
    accountDeletion,
    settings,
    productIntelligence,
    skinQuestionnaire,
    skinRoutine,
    recommendations,
    skinIntelligence,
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
  router.use(createAdminSettingsRoutes(settings, permit));
  router.use('/product-intelligence', createProductIntelligenceRoutes(productIntelligence, permit));
  router.use('/skin-questionnaire', createSkinQuestionnaireAdminRoutes(skinQuestionnaire, permit));
  router.use('/skin-routine', createRoutineAdminRoutes(skinRoutine, permit));
  if (recommendations) router.use('/recommendations', createRecommendationsAdminRoutes(recommendations, permit));
  if (skinIntelligence) router.use('/skin-intelligence', createSkinIntelligenceRoutes(skinIntelligence, permit));
  router.use('/account-deletion-requests', createAdminAccountDeletionRoutes(accountDeletion, permit));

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
   *     summary: List ERP products (all statuses) with price and availability
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, default: 20, maximum: 100 } }
   *       - { in: query, name: search, schema: { type: string }, description: 'Name (Arabic/English), SKU, barcode, slug or ERP id' }
   *       - { in: query, name: status, schema: { type: string, enum: [ACTIVE, ARCHIVED] } }
   *       - { in: query, name: brandId, schema: { type: string, format: uuid } }
   *       - { in: query, name: categoryId, schema: { type: string, format: uuid } }
   *       - { in: query, name: includeDeleted, schema: { type: boolean, default: false } }
   *     responses:
   *       200:
   *         description: Paginated products
   * /admin/products/{id}:
   *   get:
   *     summary: Get product details (ERP fields, local enrichment, branch stock)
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
   *     summary: Update the local enrichment of a product (howToUse, ingredients, keyIngredient, isFeatured, tags, skinTypeIds, skinConcernIds, beautyGoalIds)
   *     description: ERP-owned fields (name, sku, barcode, price, brand, categories, images, status) are rejected with 422.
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
   *       422:
   *         description: Validation error or ERP-owned field supplied
   */
  router.get('/products', permit(PermissionCode.PRODUCTS_VIEW), validate({ query: productListQuerySchema }), products.list);
  router.get('/products/:id', permit(PermissionCode.PRODUCTS_VIEW), validate({ params: idParamSchema }), products.getById);
  router.patch(
    '/products/:id',
    permit(PermissionCode.PRODUCTS_UPDATE),
    validate({ params: idParamSchema, body: updateProductSchema }),
    products.updateEnrichment,
  );

  // ---------------------------------------------------------------------------
  // Categories
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /admin/categories:
   *   get:
   *     summary: List ERP categories (hierarchy via parentId, read-only)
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
   * /admin/categories/{id}:
   *   get:
   *     summary: Get a category with its parent and counts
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
   */
  router.get('/categories', permit(CATEGORY_LOOKUP_CODES), validate({ query: categoryListQuerySchema }), categories.list);
  router.get('/categories/:id', permit(PermissionCode.CATEGORIES_VIEW), validate({ params: idParamSchema }), categories.getById);

  // ---------------------------------------------------------------------------
  // Brands
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /admin/brands:
   *   get:
   *     summary: List brands with product counts (derived from ERP products, read-only)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Paginated brands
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
   */
  router.get('/brands', permit(BRAND_LOOKUP_CODES), validate({ query: brandListQuerySchema }), brands.list);
  router.get('/brands/:id', permit(PermissionCode.BRANDS_VIEW), validate({ params: idParamSchema }), brands.getById);

  // ---------------------------------------------------------------------------
  // Branches
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /admin/branches:
   *   get:
   *     summary: List ERP branches (read-only)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: "Array of { id, erpExternalId, code, name, nameAr, nameEn, isDefault, address, district, city, phone, latitude, longitude, isActive, erpSyncedAt }"
   *       403:
   *         description: Missing ORDERS_VIEW or INVENTORY_VIEW
   */
  router.get('/branches', permit(BRANCH_READ_CODES), branches.list);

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
   *       Values use today's ERP prices.
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, default: 20, maximum: 100 } }
   *       - { in: query, name: search, schema: { type: string, maxLength: 100 }, description: "Customer name, phone or email" }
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
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid }, description: "Cart ID" }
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
   *               status: { type: string, enum: [CONFIRMED, PREPARING, READY_FOR_PICKUP, PICKED_UP, OUT_FOR_DELIVERY, DELIVERED, CANCELLED] }
   *               note: { type: string, maxLength: 255, description: 'Customer-visible note (shown in tracking and sent in the notification)' }
   *               reasonCode:
   *                 type: string
   *                 description: REQUIRED when status is CANCELLED (see GET /admin/orders/cancellation-reasons); refused otherwise.
   *                 enum: [CUSTOMER_REQUEST, LATE_DELIVERY, PRODUCT_UNAVAILABLE, PRICE_OR_DATA_ERROR, SUSPECTED_FRAUD, CUSTOMER_UNREACHABLE]
   *           example: { status: CANCELLED, reasonCode: CUSTOMER_REQUEST, note: 'Cancelled at your request by phone.' }
   *     responses:
   *       200:
   *         description: Status updated
   *       404:
   *         description: Order not found
   *       409:
   *         description: Invalid status transition, insufficient stock or concurrent update
   */
  /**
   * @openapi
   * /admin/orders/cancellation-reasons:
   *   get:
   *     summary: The cancellation reason codes PATCH /admin/orders/{id}/status accepts with status CANCELLED (localized labels)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: "[{ code, label: { en, ar }, policy, requiresNote }]"
   */
  router.get('/orders/cancellation-reasons', permit(PermissionCode.ORDERS_VIEW), (_req, res) => {
    sendSuccess(res, adminCancellationReasons(), 'Cancellation reasons retrieved');
  });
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
  router.get(
    '/users/:id/skin-profile',
    permit(PermissionCode.SKIN_PROFILES_VIEW),
    validate({ params: idParamSchema }),
    users.getSkinProfile,
  );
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
   *     summary: List product stock levels (ERP availability, reservations, sellable, branch stock)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: search, schema: { type: string }, description: 'Name, SKU or barcode' }
   *       - { in: query, name: lowStock, schema: { type: boolean }, description: "Sellable at or below threshold, including empty" }
   *       - { in: query, name: stockStatus, schema: { type: string, enum: [low, out] }, description: "low = 1..threshold, out = 0" }
   *     responses:
   *       200:
   *         description: Paginated inventory
   * /admin/inventory/{productId}/movements:
   *   get:
   *     summary: Reservation movement history of a product (SALE / ORDER_CANCELLED)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: productId, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Product stock summary plus paginated movements with performer names
   *       404:
   *         description: Product not found
   */
  router.get('/inventory', permit(PermissionCode.INVENTORY_VIEW), validate({ query: inventoryListQuerySchema }), inventory.list);
  router.get(
    '/inventory/:productId/movements',
    permit(PermissionCode.INVENTORY_VIEW),
    validate({ params: productIdParamSchema, query: movementListQuerySchema }),
    inventory.getMovements,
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
   *       - { in: query, name: search, schema: { type: string, maxLength: 100 }, description: "Reviewer name, product name or comment" }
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
