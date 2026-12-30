/**
 * Fixed permission catalog. Roles stay on the UserRole enum.
 * SUPER_ADMIN bypasses these codes; ADMIN is granted a subset in admin_permissions.
 */
export interface CatalogPermission {
  code: string;
  name: string;
  description: string;
}

export interface CatalogModule {
  code: string;
  name: string;
  description: string;
  sortOrder: number;
  permissions: readonly CatalogPermission[];
}

export const PERMISSION_CATALOG: readonly CatalogModule[] = [
  {
    code: 'DASHBOARD',
    name: 'Dashboard',
    description: 'Store overview',
    sortOrder: 10,
    permissions: [
      { code: 'DASHBOARD_VIEW', name: 'View Dashboard', description: 'Open the admin dashboard overview' },
    ],
  },
  {
    code: 'USERS',
    name: 'Users',
    description: 'Customer and admin accounts',
    sortOrder: 20,
    permissions: [
      { code: 'USERS_VIEW', name: 'View Users', description: 'List and read user accounts' },
      { code: 'USERS_CREATE', name: 'Create Users', description: 'Create user accounts' },
      { code: 'USERS_UPDATE', name: 'Update Users', description: 'Change user status and profile data' },
      { code: 'USERS_DELETE', name: 'Delete Users', description: 'Remove user accounts' },
    ],
  },
  {
    code: 'PRODUCTS',
    name: 'Products',
    description: 'Catalog products',
    sortOrder: 30,
    permissions: [
      { code: 'PRODUCTS_VIEW', name: 'View Products', description: 'List and read products' },
      { code: 'PRODUCTS_CREATE', name: 'Create Products', description: 'Create products' },
      { code: 'PRODUCTS_UPDATE', name: 'Update Products', description: 'Update products' },
      { code: 'PRODUCTS_DELETE', name: 'Delete Products', description: 'Archive products' },
      {
        code: 'PRODUCT_INTELLIGENCE_APPROVE',
        name: 'Approve Product Intelligence',
        description: 'Approve product intelligence and compatibility rules',
      },
    ],
  },
  {
    code: 'SKIN_PROFILES',
    name: 'Skin Profiles',
    description: 'Skin questionnaire and customer skin profiles',
    sortOrder: 35,
    permissions: [
      { code: 'SKIN_QUESTIONNAIRE_MANAGE', name: 'Manage Skin Questionnaire', description: 'Edit and publish the skin questionnaire' },
      {
        code: 'SKIN_PROFILES_VIEW',
        name: 'View Customer Skin Profiles',
        description: 'Read the sensitive skin profile of a customer; every view is audited',
      },
      {
        code: 'ROUTINE_TEMPLATE_PUBLISH',
        name: 'Publish Routine Template',
        description: 'Put a new routine structure into force for every customer',
      },
      {
        code: 'SKIN_OPERATIONS_MANAGE',
        name: 'Run Skin Intelligence Jobs',
        description: 'Refresh recommendation totals and retry failed background jobs',
      },
    ],
  },
  {
    code: 'CATEGORIES',
    name: 'Categories',
    description: 'Product categories',
    sortOrder: 40,
    permissions: [
      { code: 'CATEGORIES_VIEW', name: 'View Categories', description: 'List and read categories' },
      { code: 'CATEGORIES_CREATE', name: 'Create Categories', description: 'Create categories' },
      { code: 'CATEGORIES_UPDATE', name: 'Update Categories', description: 'Update categories' },
      { code: 'CATEGORIES_DELETE', name: 'Delete Categories', description: 'Delete categories' },
    ],
  },
  {
    code: 'BRANDS',
    name: 'Brands',
    description: 'Product brands',
    sortOrder: 50,
    permissions: [
      { code: 'BRANDS_VIEW', name: 'View Brands', description: 'List and read brands' },
      { code: 'BRANDS_CREATE', name: 'Create Brands', description: 'Create brands' },
      { code: 'BRANDS_UPDATE', name: 'Update Brands', description: 'Update brands' },
      { code: 'BRANDS_DELETE', name: 'Delete Brands', description: 'Delete brands' },
    ],
  },
  {
    code: 'BANNERS',
    name: 'Banners',
    description: 'Home page slider banners',
    sortOrder: 55,
    permissions: [
      { code: 'BANNERS_VIEW', name: 'View Banners', description: 'List and read banners' },
      { code: 'BANNERS_CREATE', name: 'Create Banners', description: 'Create banners' },
      { code: 'BANNERS_UPDATE', name: 'Update Banners', description: 'Edit, schedule and reorder banners' },
      { code: 'BANNERS_DELETE', name: 'Delete Banners', description: 'Delete banners' },
    ],
  },
  {
    code: 'ORDERS',
    name: 'Orders',
    description: 'Customer orders',
    sortOrder: 60,
    permissions: [
      { code: 'ORDERS_VIEW', name: 'View Orders', description: 'List and read orders' },
      { code: 'ORDERS_UPDATE_STATUS', name: 'Update Order Status', description: 'Move an order to the next status' },
      { code: 'REFUNDS_REVEAL_PAYOUT', name: 'Reveal Refund Payout Destination', description: 'See the customer IBAN / e-wallet of a refund to pay it out (every access is audited)' },
    ],
  },
  {
    code: 'CARTS',
    name: 'Carts',
    description: 'Customer carts and abandoned carts',
    sortOrder: 62,
    permissions: [
      {
        code: 'CARTS_VIEW',
        name: 'View Carts',
        description: 'List abandoned carts and read their customer, items and value',
      },
    ],
  },
  {
    code: 'COUPONS',
    name: 'Coupons',
    description: 'Checkout discount codes',
    sortOrder: 65,
    permissions: [
      { code: 'COUPONS_VIEW', name: 'View Coupons', description: 'List coupons, their usage and redemption history' },
      { code: 'COUPONS_CREATE', name: 'Create Coupons', description: 'Create coupons' },
      { code: 'COUPONS_UPDATE', name: 'Update Coupons', description: 'Edit, enable and disable coupons' },
    ],
  },
  {
    code: 'INVENTORY',
    name: 'Inventory',
    description: 'Stock levels',
    sortOrder: 70,
    permissions: [
      { code: 'INVENTORY_VIEW', name: 'View Inventory', description: 'Read stock levels and movements' },
      { code: 'INVENTORY_ADJUST', name: 'Adjust Inventory', description: 'Manually adjust stock' },
    ],
  },
  {
    code: 'REVIEWS',
    name: 'Reviews',
    description: 'Product reviews',
    sortOrder: 80,
    permissions: [
      { code: 'REVIEWS_VIEW', name: 'View Reviews', description: 'List product reviews' },
      { code: 'REVIEWS_MODERATE', name: 'Moderate Reviews', description: 'Hide or publish a review' },
    ],
  },
  {
    code: 'ANALYTICS',
    name: 'Analytics',
    description: 'Sales and customer analytics',
    sortOrder: 90,
    permissions: [{ code: 'ANALYTICS_VIEW', name: 'View Analytics', description: 'Read analytics reports' }],
  },
  {
    code: 'NOTIFICATIONS',
    name: 'Notifications',
    description: 'Customer notifications',
    sortOrder: 100,
    permissions: [
      { code: 'NOTIFICATIONS_VIEW', name: 'View Notifications', description: 'Read notification activity' },
    ],
  },
  {
    code: 'LOYALTY',
    name: 'Loyalty',
    description: 'Customer loyalty points',
    sortOrder: 105,
    permissions: [
      { code: 'LOYALTY_VIEW', name: 'View Loyalty', description: 'Read customer points balances and history' },
    ],
  },
  {
    code: 'ERP',
    name: 'ERP synchronisation',
    description: 'INBUCO catalog, branch and stock synchronisation',
    sortOrder: 105,
    permissions: [
      { code: 'ERP_VIEW', name: 'View ERP Sync', description: 'Read ERP synchronisation status and history' },
      { code: 'ERP_SYNC', name: 'Run ERP Sync', description: 'Start a manual INBUCO synchronisation' },
    ],
  },
  {
    code: 'AUDIT',
    name: 'Audit',
    description: 'Administrative audit log',
    sortOrder: 110,
    permissions: [{ code: 'AUDIT_VIEW', name: 'View Audit Logs', description: 'Read sensitive admin action history' }],
  },
  {
    code: 'SETTINGS',
    name: 'Settings',
    description: 'Store settings such as shipping fees',
    sortOrder: 120,
    permissions: [
      { code: 'SETTINGS_VIEW', name: 'View Settings', description: 'Read store settings such as the shipping fee' },
      {
        code: 'SETTINGS_UPDATE',
        name: 'Update Settings',
        description: 'Change store settings such as the shipping fee and free-shipping threshold',
      },
    ],
  },
] as const;

export const PermissionCode = {
  DASHBOARD_VIEW: 'DASHBOARD_VIEW',
  USERS_VIEW: 'USERS_VIEW',
  USERS_CREATE: 'USERS_CREATE',
  USERS_UPDATE: 'USERS_UPDATE',
  USERS_DELETE: 'USERS_DELETE',
  PRODUCTS_VIEW: 'PRODUCTS_VIEW',
  PRODUCTS_CREATE: 'PRODUCTS_CREATE',
  PRODUCTS_UPDATE: 'PRODUCTS_UPDATE',
  PRODUCTS_DELETE: 'PRODUCTS_DELETE',
  PRODUCT_INTELLIGENCE_APPROVE: 'PRODUCT_INTELLIGENCE_APPROVE',
  SKIN_QUESTIONNAIRE_MANAGE: 'SKIN_QUESTIONNAIRE_MANAGE',
  SKIN_PROFILES_VIEW: 'SKIN_PROFILES_VIEW',
  ROUTINE_TEMPLATE_PUBLISH: 'ROUTINE_TEMPLATE_PUBLISH',
  SKIN_OPERATIONS_MANAGE: 'SKIN_OPERATIONS_MANAGE',
  CATEGORIES_VIEW: 'CATEGORIES_VIEW',
  CATEGORIES_CREATE: 'CATEGORIES_CREATE',
  CATEGORIES_UPDATE: 'CATEGORIES_UPDATE',
  CATEGORIES_DELETE: 'CATEGORIES_DELETE',
  BRANDS_VIEW: 'BRANDS_VIEW',
  BRANDS_CREATE: 'BRANDS_CREATE',
  BRANDS_UPDATE: 'BRANDS_UPDATE',
  BRANDS_DELETE: 'BRANDS_DELETE',
  BANNERS_VIEW: 'BANNERS_VIEW',
  BANNERS_CREATE: 'BANNERS_CREATE',
  BANNERS_UPDATE: 'BANNERS_UPDATE',
  BANNERS_DELETE: 'BANNERS_DELETE',
  ORDERS_VIEW: 'ORDERS_VIEW',
  ORDERS_UPDATE_STATUS: 'ORDERS_UPDATE_STATUS',
  REFUNDS_REVEAL_PAYOUT: 'REFUNDS_REVEAL_PAYOUT',
  CARTS_VIEW: 'CARTS_VIEW',
  COUPONS_VIEW: 'COUPONS_VIEW',
  COUPONS_CREATE: 'COUPONS_CREATE',
  COUPONS_UPDATE: 'COUPONS_UPDATE',
  INVENTORY_VIEW: 'INVENTORY_VIEW',
  INVENTORY_ADJUST: 'INVENTORY_ADJUST',
  REVIEWS_VIEW: 'REVIEWS_VIEW',
  REVIEWS_MODERATE: 'REVIEWS_MODERATE',
  ANALYTICS_VIEW: 'ANALYTICS_VIEW',
  NOTIFICATIONS_VIEW: 'NOTIFICATIONS_VIEW',
  LOYALTY_VIEW: 'LOYALTY_VIEW',
  AUDIT_VIEW: 'AUDIT_VIEW',
  ERP_VIEW: 'ERP_VIEW',
  ERP_SYNC: 'ERP_SYNC',
  SETTINGS_VIEW: 'SETTINGS_VIEW',
  SETTINGS_UPDATE: 'SETTINGS_UPDATE',
} as const;

export type PermissionCode = (typeof PermissionCode)[keyof typeof PermissionCode];
