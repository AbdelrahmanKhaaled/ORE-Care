# ORÈ CARE — Phase 20.2 Preparation & Implementation Plan

This document establishes the architectural baseline, design inventory, frontend/backend integration blueprint, and execution roadmap for Phase 20.2 (Admin Dashboard Core Modules Implementation).

---

## 1. Current State

### Existing Dashboard Foundation
- **Framework & Runtime**: Next.js 16.3.6 (App Router), React 19.2.8, Node.js >= 22.12.0, strict TypeScript (~5.9.3).
- **Styling Architecture**: Tailwind CSS 4 with `@tailwindcss/postcss`, `tw-animate-css`, and brand CSS custom variables defined in `src/app/globals.css`.
- **UI Primitives**: Installed shadcn/ui components based on `@base-ui/react`, `class-variance-authority`, and Lucide icons (19 core primitives including `sidebar`, `card`, `dialog`, `sheet`, `dropdown-menu`, `avatar`, `badge`, `button`, `input`, `field`, `table`, etc.).
- **State Management**:
  - **Client Session**: Zustand (`src/stores/auth.store.ts`) for memory-only storage of authenticated `AdminUser` and short-lived `accessToken`. Tokens are never written to `localStorage` or `sessionStorage`.
  - **Server State**: `@tanstack/react-query` v5 (`QueryProvider` wrapped at the root) configured for query caching, retries, and background synchronization.
  - **Form Management**: `react-hook-form` coupled with `@hookform/resolvers/zod` and `zod` 4.
  - **Theme**: `next-themes` with `class` strategy (light by default, full dark mode CSS token overrides).
  - **Notifications**: `sonner` wrapped through `src/lib/notify.ts` (`notifySuccess`, `notifyError`, `notifyInfo`).

### Existing Routes
- **Page Routes**:
  - `/login`: Public admin login page (`src/app/(auth)/login/page.tsx`).
  - `/`: Admin dashboard root overview (`src/app/(dashboard)/page.tsx`), wrapped by `DashboardShell` and `AppSidebar`.
  - Navigation entries currently defined in `MAIN_NAV` (`src/lib/constants.ts`):
    - `Dashboard` (`/`) — *Enabled*
    - `Products` (`/products`) — *Disabled (Phase 20.2 target)*
    - `Categories` (`/categories`) — *Disabled (Phase 20.2 target)*
    - `Brands` (`/brands`) — *Disabled (Phase 20.2 target)*
    - `Orders` (`/orders`) — *Disabled (Phase 20.2 target)*
    - `Inventory` (`/inventory`) — *Disabled (Phase 20.2 target)*
    - `Users` (`/users`) — *Disabled (Phase 20.2 target)*
    - `Reviews` (`/reviews`) — *Disabled (Phase 20.2 target)*
    - `Analytics` (`/analytics`) — *Disabled (Phase 20.2 target)*
- **Route Handlers (BFF Auth Gate)**:
  - `POST /api/auth/login`: Forwards credentials to backend `POST /auth/admin/login`, validates `ADMIN` or `SUPER_ADMIN` role, sets httpOnly `ore_refresh` cookie, and returns user + access token.
  - `GET /api/auth/session`: Reads `ore_refresh` cookie, forwards to backend `POST /auth/refresh`, rotates cookie, returns new access token + decoded user.
  - `POST /api/auth/logout`: Best-effort backend notification and immediately clears `ore_refresh` cookie.
- **Proxy Gate**:
  - `src/proxy.ts`: Next.js 16 proxy gate (middleware replacement). Redirects unauthenticated sessions without `ore_refresh` cookie to `/login`, and redirects authenticated sessions on `/login` to `/`.

### Current Authentication Flow
1. Admin enters email and password on `/login`.
2. Browser issues `POST /api/auth/login` to Next.js route handler.
3. Next.js handler calls backend `POST /auth/admin/login` (`http://localhost:4000/api/v1/auth/admin/login`).
4. On success, backend returns `{ user, accessToken, refreshToken }`.
5. Route handler attaches `ore_refresh` cookie (`httpOnly`, `SameSite=Lax`, `path=/`, `maxAge=30 days`, `secure` in production) and responds to browser with `{ user, accessToken }`.
6. Client stores `accessToken` and `user` in memory via Zustand `useAuthStore`.
7. Axios client (`src/services/api.ts`) automatically attaches `Authorization: Bearer <accessToken>` to every outbound request.
8. Upon receiving a `401 Unauthorized`, an Axios response interceptor triggers `refreshAccessToken()` via `GET /api/auth/session`, seamlessly rotating the token and retrying the failed request once.
9. Session restore is deduplicated with an in-flight promise to prevent React 19 Strict Mode race conditions from triggering token reuse detection.

---

## 2. Design References

### Verified Location
- **Path**: `docs/designs/screens/`
- **File Count**: 38 files total (0 subdirectories, unmodified).
- **Supported Formats**:
  - **JPEG/JPG**: 27 files
  - **PNG**: 11 files

### Discovered Assets & Categorization

| Category | Filenames | Format & Purpose |
| --- | --- | --- |
| **Brand Identity & Splash** | `Splash-1.png`, `d7f14457e6674f4a013c2d3c370a762f8306336c.png`, `Celebration Card.png` | Primary brand logos, emblems, gold/emerald motifs, celebration graphics. |
| **Onboarding & Auth Screens** | `Intro.jpg`, `Onboarding-1.png`, `Onboarding-1 (1).png`, `Log In.png`, `Sign up.png`, `OTP.png`, `iOS Face ID - Prompt.png`, `Location Permission.png` | Visual reference for typography, form layouts, spacing, inputs, buttons, and state cards. |
| **Storefront & Catalog Screens** | `Home.jpg`, `Categories.jpg`, `Categoy result.jpg`, `All Brands.jpg`, `Brand Store.jpg`, `Beauty Deals.jpg`, `Results.jpg`, `Details.jpg` | Product card hierarchy, badges, category nesting, brand cards, pricing displays, and image ratios. |
| **Cart & Checkout Flows** | `Cart Screen - Empty.jpg`, `Cart Screen - Filled (1).jpg`, `Step 1 of 3.jpg`, `Step 2 of 3.jpg`, `Step 3 of 3.jpg`, `Delivery Address.jpg`, `Order Review.jpg`, `Order Review (1).jpg`, `Order Success Screen.jpg`, `Order Success Screen (1).jpg` | Multi-step workflows, status pills, address cards, order summary blocks, and item breakdowns. |
| **Orders & Tracking** | `Current Orders.jpg`, `Previous Orders.jpg`, `Track Your Order.jpg`, `Rate Your Order.png` | Order card states, timelines, tracking steppers, review ratings, and delivery statuses. |
| **Account & System Feedback** | `Profile.jpg`, `My Wishlist.jpg`, `Notifications.jpg`, `Empty.jpg`, `AI Analyzing.jpg` | Customer profile attributes, empty state illustrations, alert notifications, and AI analysis loaders. |

### Expected Design Direction for Admin Dashboard
- **Palette**:
  - **Primary (Deep Emerald)**: `#0F766E` / `--color-brand-500` — conveys clinical care, reliability, and botanical elegance.
  - **Accent (Luxury Gold)**: `#C8A951` / `--color-gold-500` — conveys luxury skincare, premium tier highlights, and rating stars.
  - **Canvas & Card**: Canvas `#F8FAFC` (`bg-background`), pure card `#FFFFFF` (`bg-card`), crisp borders `#E2E8F0` (`border-border`).
  - **Typography**: Geist Sans UI typography with clear weight hierarchy (Medium 500 headers, Regular 400 body, Semibold 600 metrics).
  - **Dark Mode**: Deep slate background (`#0F172A`) with emerald glow accents and muted borders (`#1E293B`).
- **Dashboard UI Style**:
  - High-density yet clean administrative tables with pagination, search, and status chips.
  - KPI Stat Cards featuring trend badges (+12.5%), sparklines or icon accents, and clear micro-labels.
  - Clean modal sheets for inspection and edit actions (preserving user context without full-page disorientation).
  - High aesthetic polish, avoiding generic designs, with smooth transitions and subtle hover elevations.

---

## 3. Frontend Architecture

### Current Structure
```text
frontend/src/
├── app/
│   ├── (auth)/
│   │   └── login/page.tsx
│   ├── (dashboard)/
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── api/auth/
│   │   ├── login/route.ts
│   │   ├── logout/route.ts
│   │   └── session/route.ts
│   ├── favicon.ico
│   ├── globals.css
│   └── layout.tsx
├── components/
│   ├── layout/
│   │   ├── app-footer.tsx
│   │   ├── app-header.tsx
│   │   ├── app-sidebar.tsx
│   │   ├── dashboard-header.tsx
│   │   ├── dashboard-shell.tsx
│   │   └── theme-toggle.tsx
│   ├── shared/
│   │   ├── chart-card.tsx
│   │   ├── confirm-dialog.tsx
│   │   ├── data-card.tsx
│   │   ├── empty-state.tsx
│   │   ├── error-state.tsx
│   │   ├── loading-spinner.tsx
│   │   ├── page-header.tsx
│   │   ├── stats-card.tsx
│   │   └── table-card.tsx
│   └── ui/                     # 19 shadcn primitives
├── features/
│   ├── auth/components/login-form.tsx
│   └── system-status/components/
├── hooks/
│   ├── use-backend-health.ts
│   └── use-mobile.ts
├── lib/
│   ├── constants.ts
│   ├── env.ts
│   ├── notify.ts
│   ├── permissions.ts
│   ├── server-api.ts
│   └── utils.ts
├── providers/
│   ├── app-providers.tsx
│   ├── auth-provider.tsx
│   ├── query-provider.tsx
│   └── theme-provider.tsx
├── proxy.ts
├── services/
│   ├── api.ts
│   ├── api-client.ts
│   ├── auth.service.ts
│   └── health.service.ts
├── stores/
│   └── auth.store.ts
└── types/
    ├── api.ts
    ├── api-error.ts
    └── auth.ts
```

### Recommended Feature Structure (Phase 20.2)
To keep the codebase modular, testable, and maintainable, each domain will be encapsulated in `src/features/<domain>` with its own components, hooks, and types:

```text
src/
├── app/
│   └── (dashboard)/
│       ├── page.tsx                    # Overview Dashboard
│       ├── products/page.tsx           # Products catalog management
│       ├── categories/page.tsx         # Category taxonomy management
│       ├── brands/page.tsx             # Brand management
│       ├── orders/
│       │   ├── page.tsx                # Order list & filters
│       │   └── [id]/page.tsx           # Order details & fulfillment
│       ├── inventory/page.tsx          # Stock levels & manual adjustments
│       ├── users/page.tsx              # Customer & admin account directory
│       ├── reviews/page.tsx            # Review moderation
│       └── analytics/page.tsx          # Store analytics & reports
├── features/
│   ├── dashboard/
│   │   ├── components/                 # MetricGrid, RevenueChart, LowStockWidget, RecentOrdersTable
│   │   └── hooks/use-dashboard-data.ts
│   ├── products/
│   │   ├── components/                 # ProductTable, ProductFilters, ProductFormDialog, VariantEditor
│   │   └── hooks/use-products.ts
│   ├── categories/
│   │   ├── components/                 # CategoryTable, CategoryFormDialog
│   │   └── hooks/use-categories.ts
│   ├── brands/
│   │   ├── components/                 # BrandGrid, BrandFormDialog
│   │   └── hooks/use-brands.ts
│   ├── orders/
│   │   ├── components/                 # OrderTable, OrderStatusBadge, OrderDetailSheet, StatusUpdateDialog
│   │   └── hooks/use-orders.ts
│   ├── inventory/
│   │   ├── components/                 # InventoryTable, StockAdjustDialog, MovementsDrawer
│   │   └── hooks/use-inventory.ts
│   ├── users/
│   │   ├── components/                 # UserTable, UserStatusDialog, UserDetailDrawer
│   │   └── hooks/use-users.ts
│   ├── reviews/
│   │   ├── components/                 # ReviewTable, ReviewStatusToggle, ReviewDetailDialog
│   │   └── hooks/use-reviews.ts
│   └── analytics/
│       ├── components/                 # RevenueChart, TopProductsChart, SkinDistributionChart, DateRangePicker
│       └── hooks/use-analytics.ts
├── services/
│   ├── dashboard.service.ts
│   ├── products.service.ts
│   ├── categories.service.ts
│   ├── brands.service.ts
│   ├── orders.service.ts
│   ├── inventory.service.ts
│   ├── users.service.ts
│   ├── reviews.service.ts
│   └── analytics.service.ts
└── types/
    ├── dashboard.ts
    ├── product.ts
    ├── category.ts
    ├── brand.ts
    ├── order.ts
    ├── inventory.ts
    ├── user.ts
    ├── review.ts
    └── analytics.ts
```

---

## 4. API Integration Plan

Backend API Base URL: `NEXT_PUBLIC_API_URL` (default: `http://localhost:4000/api/v1`).
All endpoints are secured with Bearer token authentication and require `ADMIN` or `SUPER_ADMIN` role with corresponding fine-grained permissions.

### 1. Dashboard
- **`GET /admin/dashboard`**
  - **Permission**: `DASHBOARD_VIEW`
  - **Response Payload**:
    - `totals`: `{ users: number, orders: number, revenue: number, pendingOrders: number, deliveredOrders: number, lowStockVariants: number }`
    - `currency`: string (`SAR`)
    - `lowStock`: Array of `{ variantId, sku, productId, productName, quantityOnHand, lowStockThreshold }`
    - `recentOrders`: Array of recent 5 orders with items, customer details, and total.

### 2. Analytics
- **`GET /admin/analytics`**
  - **Permission**: `ANALYTICS_VIEW`
  - **Query Parameters**: `from` (ISO date), `to` (ISO date), `top` (number, default 10, max 50).
  - **Response Payload**:
    - `period`: `{ from: string, to: string }`
    - `sales`: `{ totalRevenue: number, totalOrders: number, averageOrderValue: number, completedOrders: number, cancelledOrders: number }`
    - `topProducts`: Array of `{ productId, productName, unitsSold, revenue }`
    - `topCategories`: Array of `{ categoryId, categoryName, unitsSold, revenue }`
    - `customers`: `{ totalRegistered: number, newInPeriod: number, activeWithOrders: number }`
    - `skinStats`: Skin type distributions and top concerns for curated marketing insights.

### 3. Products
- **`GET /admin/products`**: Query: `{ page, limit, search, status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED', brandId, categoryId, includeDeleted }`. Paginated list with variants and stock counts.
- **`POST /admin/products`**: Create product with multilingual name/description, brandId, categoryId, variants (SKU, price, compareAtPrice, attributes), images, and skin tags.
- **`GET /admin/products/:id`**: Complete product aggregate including variants, stock levels, images, and category hierarchy.
- **`PATCH /admin/products/:id`**: Update product attributes, status transitions, variant upserts, and image ordering.
- **`DELETE /admin/products/:id`**: Soft-delete/archive product.

### 4. Categories & Brands
- **Categories**:
  - `GET /admin/categories`: Query `{ search, parentId, isActive }`
  - `POST /admin/categories`: Create category (name, slug, description, image, parentId)
  - `GET /admin/categories/:id`: Get single category details
  - `PATCH /admin/categories/:id`: Update category
  - `DELETE /admin/categories/:id`: Soft delete category (validates no subcategories exist)
- **Brands**:
  - `GET /admin/brands`: Query `{ search, isActive }`
  - `POST /admin/brands`: Create brand (name, slug, logoUrl, description, website)
  - `GET /admin/brands/:id`: Get brand details
  - `PATCH /admin/brands/:id`: Update brand
  - `DELETE /admin/brands/:id`: Soft delete brand (validates no linked products exist)

### 5. Orders
- **`GET /admin/orders`**: Query: `{ page, limit, status, search, from, to }`. Returns paginated orders with customer info, item count, payment status, and order total. Includes status counter aggregations.
- **`GET /admin/orders/:id`**: Detailed order breakdown with full customer profile, delivery address, ordered item variants, prices, timeline, and fulfillment tracking.
- **`PATCH /admin/orders/:id/status`**: Move order through status machine (`CONFIRMED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`) with optional admin note. Automatically manages inventory deduction upon confirmation.

### 6. Inventory
- **`GET /admin/inventory`**: Query: `{ page, limit, search, lowStock: boolean }`. Variant stock inventory table showing SKU, product name, quantity on hand, allocated quantity, and low-stock threshold.
- **`GET /admin/inventory/:variantId/movements`**: Query: `{ page, limit, type, from, to }`. Historical audit trail of stock adjustments (RESTOCK, ORDER_DEDUCTION, ADJUSTMENT, RETURN, ORDER_CANCELLATION).
- **`PATCH /admin/inventory/:variantId/adjust`**: Body: `{ quantityDelta: number, type: 'RESTOCK' | 'ADJUSTMENT' | 'RETURN', reason: string, notes?: string }`. Atomic stock updates with optimistic updates and inventory validation.

### 7. Users
- **`GET /admin/users`**: Query: `{ page, limit, search, status: 'ACTIVE' | 'SUSPENDED', role: 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN' }`. Paginated user directory with order counts and registration date.
- **`GET /admin/users/:id`**: Detailed customer profile, verified phone, delivery addresses, recent orders, and skin profile history.
- **`PATCH /admin/users/:id/status`**: Body: `{ status: 'ACTIVE' | 'SUSPENDED' }`. Account status toggle with permission and self-modification safeguards.

### 8. Reviews
- **`GET /admin/reviews`**: Query: `{ page, limit, status: 'PUBLISHED' | 'HIDDEN', productId, rating }`. Product reviews with customer name, rating (1-5), comment, and creation timestamp.
- **`PATCH /admin/reviews/:id/status`**: Body: `{ status: 'PUBLISHED' | 'HIDDEN' }`. Moderation action to show/hide reviews with automatic background recalculation of product average rating.

---

## 5. Next Implementation Phase Checklist

### Phase 20.2 Execution Checklist

- [ ] **1. Design System Extraction & Refinement**
  - [ ] Extract and verify CSS variable tokens for emerald, gold, neutral slate, and semantic status colors.
  - [ ] Standardize status badge styles (`StatusBadge`) for Orders (`PENDING`, `CONFIRMED`, `PREPARING`, `DELIVERED`, `CANCELLED`), Users (`ACTIVE`, `SUSPENDED`), and Reviews (`PUBLISHED`, `HIDDEN`).
  - [ ] Standardize typography, card shadows, button variants, and table cell formatting.

- [ ] **2. Brand Implementation**
  - [ ] Implement the ORÈ CARE brand logo / luxury mark in `AppSidebar` and `DashboardHeader`.
  - [ ] Ensure consistent aesthetic harmony matching mobile reference screens (deep emerald, gold accents, crisp white cards).
  - [ ] Verify light/dark theme contrast compliance and accessibility.

- [ ] **3. API Services Creation**
  - [ ] Create typed API service modules in `src/services/` using the Axios instance:
    - `dashboard.service.ts`
    - `analytics.service.ts`
    - `products.service.ts`
    - `categories.service.ts`
    - `brands.service.ts`
    - `orders.service.ts`
    - `inventory.service.ts`
    - `users.service.ts`
    - `reviews.service.ts`
  - [ ] Define comprehensive TypeScript interfaces matching backend response envelopes in `src/types/`.

- [ ] **4. Dashboard Overview Redesign**
  - [ ] Replace empty mock cards in `src/app/(dashboard)/page.tsx` with live data connected components.
  - [ ] Implement 4 core KPI stat cards (Total Revenue, Active Orders, Registered Customers, Low Stock Alert) with trend indicators.
  - [ ] Implement interactive Revenue & Orders Area/Bar Chart using Recharts.
  - [ ] Implement Low Stock Alert list widget with quick "Restock" CTA.
  - [ ] Implement Recent Orders table with real-time status badges and view details link.

- [ ] **5. Core Admin Feature Modules Implementation**
  - [ ] Enable navigation links in `src/lib/constants.ts` (`MAIN_NAV`).
  - [ ] **Products**: Implement `/products` list with search, status filters, brand/category filters, and product details sheet.
  - [ ] **Categories & Brands**: Implement `/categories` and `/brands` management tables.
  - [ ] **Orders**: Implement `/orders` list with status tabs, search, and order status update modal.
  - [ ] **Inventory**: Implement `/inventory` list with low-stock filter, stock adjustment modal, and movement history.
  - [ ] **Users**: Implement `/users` directory with search, status filter, and suspend/activate dialog.
  - [ ] **Reviews**: Implement `/reviews` moderation table with rating filter and publish/hide toggle.
  - [ ] **Analytics**: Implement `/analytics` page with date range filter and performance charts.

- [ ] **6. Loading States, Error Handling & Polish**
  - [ ] Build Skeleton loading components for all data cards, charts, and tables (`SkeletonTable`, `SkeletonCard`).
  - [ ] Implement unified `EmptyState` views for empty tables and search misses.
  - [ ] Implement unified `ErrorState` views with retry triggers.
  - [ ] Integrate toast notifications (`notifySuccess`, `notifyError`) across all mutation actions.
  - [ ] Run full test suite, lint check (`npm run lint`), and production build verification (`npm run build`).
