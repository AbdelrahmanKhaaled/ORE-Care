import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { AdminAccountDeletionController } from '../users/account-deletion.admin.js';
import { AccountDeletionRepository } from '../users/account-deletion.repository.js';
import { AccountDeletionService } from '../users/account-deletion.service.js';
import { UsersRepository } from '../users/users.repository.js';
import { UsersService } from '../users/users.service.js';
import { AuditController } from '../audit/audit.controller.js';
import { AuditRepository } from '../audit/audit.repository.js';
import { AuditService } from '../audit/audit.service.js';
import { AdminBannersController } from '../banners/banners.controller.js';
import { BannersRepository } from '../banners/banners.repository.js';
import { BannersService } from '../banners/banners.service.js';
import { AdminCouponsController } from '../coupons/coupons.controller.js';
import { CouponsRepository } from '../coupons/coupons.repository.js';
import { CouponsService } from '../coupons/coupons.service.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import { AdminLoyaltyController } from '../loyalty/loyalty.controller.js';
import { LoyaltyRepository } from '../loyalty/loyalty.repository.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';
import type { OrdersService } from '../orders/orders.service.js';
import { createProductIntelligenceModule } from '../product-intelligence/product-intelligence.module.js';
import type { RecommendationsAdminService } from '../recommendations/recommendations.admin.js';
import type { SkinIntelligenceAdmin } from '../skin-intelligence/skin-intelligence.module.js';
import { createRoutineAdminService } from '../skin-routine/routine.module.js';
import { SkinProfileRepository } from '../skin-profile/skin-profile.repository.js';
import { QuestionnaireRepository } from '../skin-questionnaire/questionnaire.repository.js';
import { QuestionnaireService } from '../skin-questionnaire/questionnaire.service.js';
import { createPermissionsModule } from '../permissions/permissions.module.js';
import { AdminSettingsController } from '../settings/settings.controller.js';
import { createSettingsModule } from '../settings/settings.module.js';
import type { ShippingSettingsService } from '../settings/shipping-settings.service.js';
import type { ReviewsService } from '../reviews/reviews.service.js';
import { UploadsController } from '../uploads/uploads.controller.js';
import { UploadsService } from '../uploads/uploads.service.js';
import type { UploadsOptions } from '../uploads/uploads.types.js';
import { createAdminRoutes, type AdminControllers } from './admin.routes.js';
import { AnalyticsController } from './analytics/analytics.controller.js';
import { AnalyticsRepository } from './analytics/analytics.repository.js';
import { AnalyticsService } from './analytics/analytics.service.js';
import { AdminBranchesController } from './branches/branches.controller.js';
import { AdminBranchesRepository } from './branches/branches.repository.js';
import { AdminBranchesService } from './branches/branches.service.js';
import { AdminBrandsController } from './brands/brands.controller.js';
import { AdminBrandsRepository } from './brands/brands.repository.js';
import { AdminBrandsService } from './brands/brands.service.js';
import { AdminCartsController } from './carts/carts.controller.js';
import { AdminCartsRepository } from './carts/carts.repository.js';
import { AdminCartsService } from './carts/carts.service.js';
import { AdminCategoriesController } from './categories/categories.controller.js';
import { AdminCategoriesRepository } from './categories/categories.repository.js';
import { AdminCategoriesService } from './categories/categories.service.js';
import { DashboardController } from './dashboard/dashboard.controller.js';
import { DashboardRepository } from './dashboard/dashboard.repository.js';
import { DashboardService } from './dashboard/dashboard.service.js';
import { AdminInventoryController } from './inventory/inventory.controller.js';
import { AdminInventoryRepository } from './inventory/inventory.repository.js';
import { AdminInventoryService } from './inventory/inventory.service.js';
import { AdminOrdersController } from './orders/orders.controller.js';
import { AdminOrdersRepository } from './orders/orders.repository.js';
import { AdminOrdersService } from './orders/orders.service.js';
import { AdminProductsController } from './products/products.controller.js';
import { AdminProductsRepository } from './products/products.repository.js';
import { AdminProductsService } from './products/products.service.js';
import { AdminReviewsController } from './reviews/reviews.controller.js';
import { AdminReviewsRepository } from './reviews/reviews.repository.js';
import { AdminReviewsService } from './reviews/reviews.service.js';
import { AdminUsersController } from './users/users.controller.js';
import { AdminUsersRepository } from './users/users.repository.js';
import { AdminUsersService } from './users/users.service.js';

export interface AdminModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
  /** Existing feature services reused so business rules live in one place. */
  ordersService: OrdersService;
  inventoryService: InventoryService;
  reviewsService: ReviewsService;
  auditService?: AuditService;
  loyaltyService?: LoyaltyService;
  couponsService?: CouponsService;
  bannersService?: BannersService;
  accountDeletionService?: AccountDeletionService;
  /** The checkout's shipping settings, so admin edits and checkout share one service. */
  shippingSettingsService?: ShippingSettingsService;
  uploads?: UploadsOptions;
  recommendations?: RecommendationsAdminService;
  skinIntelligence?: SkinIntelligenceAdmin;
}

export interface AdminServices {
  dashboard: DashboardService;
  products: AdminProductsService;
  categories: AdminCategoriesService;
  brands: AdminBrandsService;
  branches: AdminBranchesService;
  orders: AdminOrdersService;
  users: AdminUsersService;
  inventory: AdminInventoryService;
  reviews: AdminReviewsService;
  analytics: AnalyticsService;
  carts: AdminCartsService;
}

export interface AdminModule {
  router: Router;
  services: AdminServices;
  controllers: AdminControllers;
}

/**
 * Initializes and wires the Admin Feature Module (all sub-modules).
 */
export function createAdminModule({
  database,
  authMiddleware,
  ordersService,
  inventoryService,
  reviewsService,
  auditService = new AuditService(new AuditRepository(database)),
  loyaltyService = new LoyaltyService(new LoyaltyRepository(database)),
  couponsService = new CouponsService(new CouponsRepository(database), auditService),
  bannersService = new BannersService(new BannersRepository(database), auditService),
  accountDeletionService,
  shippingSettingsService,
  uploads = { directory: 'uploads' },
  recommendations,
  skinIntelligence,
}: AdminModuleDependencies): AdminModule {
  const usersRepository = new UsersRepository(database);
  const deletionService =
    accountDeletionService ??
    new AccountDeletionService(
      new AccountDeletionRepository(database),
      new UsersService(usersRepository),
      usersRepository,
      auditService,
    );
  const permissions = createPermissionsModule({ database, auditService });
  const shippingSettings = shippingSettingsService ?? createSettingsModule({ database, auditService }).shippingSettings;

  const intelligence = createProductIntelligenceModule({ database, auditService });

  const services: AdminServices = {
    dashboard: new DashboardService(new DashboardRepository(database), ordersService),
    products: new AdminProductsService(new AdminProductsRepository(database), auditService, intelligence.service),
    categories: new AdminCategoriesService(new AdminCategoriesRepository(database)),
    brands: new AdminBrandsService(new AdminBrandsRepository(database)),
    branches: new AdminBranchesService(new AdminBranchesRepository(database)),
    orders: new AdminOrdersService(new AdminOrdersRepository(database), ordersService, auditService),
    users: new AdminUsersService(new AdminUsersRepository(database), auditService, new SkinProfileRepository(database)),
    inventory: new AdminInventoryService(new AdminInventoryRepository(database), inventoryService),
    reviews: new AdminReviewsService(new AdminReviewsRepository(database), reviewsService, auditService),
    analytics: new AnalyticsService(new AnalyticsRepository(database)),
    carts: new AdminCartsService(new AdminCartsRepository(database), couponsService),
  };

  const controllers: AdminControllers = {
    dashboard: new DashboardController(services.dashboard),
    products: new AdminProductsController(services.products),
    categories: new AdminCategoriesController(services.categories),
    brands: new AdminBrandsController(services.brands),
    branches: new AdminBranchesController(services.branches),
    orders: new AdminOrdersController(services.orders),
    users: new AdminUsersController(services.users),
    inventory: new AdminInventoryController(services.inventory),
    reviews: new AdminReviewsController(services.reviews),
    analytics: new AnalyticsController(services.analytics),
    carts: new AdminCartsController(services.carts),
    permissions: permissions.controller,
    audit: new AuditController(auditService),
    loyalty: new AdminLoyaltyController(loyaltyService),
    coupons: new AdminCouponsController(couponsService),
    banners: new AdminBannersController(bannersService),
    uploads: new UploadsController(new UploadsService(uploads)),
    accountDeletion: new AdminAccountDeletionController(deletionService),
    settings: new AdminSettingsController(shippingSettings),
    productIntelligence: intelligence.controller,
    skinRoutine: createRoutineAdminService(database, auditService),
    ...(recommendations && { recommendations }),
    ...(skinIntelligence && { skinIntelligence }),
    skinQuestionnaire: new QuestionnaireService(new QuestionnaireRepository(database), auditService),
  };

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createAdminRoutes(controllers, auth, permissions.permit);

  return { router, services, controllers };
}
