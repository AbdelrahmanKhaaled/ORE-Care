# ORÈ CARE — Final Entity Relationship Diagram (ERD)

Status: **Final Revision — Awaiting Approval for Prisma Schema Generation**.

This document represents the finalized relational architecture for ORÈ CARE, incorporating all approved design updates:
- **Many-to-Many Product Categorization**: `product_categories` junction table replacing single `products.category_id`.
- **Product Variants Support**: Dedicated `product_variants` entity supporting multi-SKU, multi-size, and distinct variant pricing.
- **Variant-Based Inventory**: Central `inventory` and ledger `inventory_movements` linked to `variant_id`.
- **Variant-Based Cart**: `cart_items` referencing specific purchasable `variant_id`.
- **Dual-Reference Order Items**: `order_items` referencing `variant_id` (nullable) alongside `product_id` (nullable) with complete immutable snapshots.
- **Product-Level Wishlist**: `wishlist_items` anchored to `product_id` so customers bookmark products and select desired variants when adding to cart.
- **Approved MVP Directives**: Mock AI provider, Cash on Delivery only, development mock OTP, admin dashboard included, English only.

Conventions:
- Tables are `snake_case` plural; columns are `snake_case`.
- `uuid` = `CHAR(36)` UUID v7 (time-ordered). `decimal` money = `DECIMAL(12,2)`.
- `PK` primary key, `FK` foreign key, `UK` unique constraint.
- Standard timestamps (`created_at`, `updated_at`) exist on mutable records.

Total Entities: **53 tables** partitioned into 8 functional domains followed by a complete Cross-Domain Overview.

---

## 1. Identity, Access & Profiles

```mermaid
erDiagram
    users ||--o| user_profiles : "has"
    users ||--o{ otp_verifications : "requests"
    users ||--o{ refresh_tokens : "owns sessions"
    refresh_tokens ||--o| refresh_tokens : "replaces"
    users ||--o{ admin_audit_logs : "performs (admins)"
    areas |o--o{ user_profiles : "preferred area"

    users {
        uuid id PK
        string full_name
        string phone_country_code "e.g. +966"
        string phone_number "national number"
        string phone_e164 UK "+9665448757816"
        string email UK "nullable, required for admins"
        string password_hash
        enum role "CUSTOMER | ADMIN | SUPER_ADMIN"
        enum status "ACTIVE | SUSPENDED"
        datetime phone_verified_at
        datetime terms_accepted_at
        datetime last_login_at
        datetime created_at
        datetime updated_at
        datetime deleted_at "soft delete"
    }

    user_profiles {
        uuid user_id PK, FK
        string avatar_url
        enum gender "nullable"
        date date_of_birth "nullable"
        uuid preferred_area_id FK "Home: choose your area"
        datetime created_at
        datetime updated_at
    }

    otp_verifications {
        uuid id PK
        uuid user_id FK "nullable (pre-registration)"
        string phone_e164
        enum purpose "REGISTRATION | LOGIN | PASSWORD_RESET | PHONE_CHANGE"
        enum channel "WHATSAPP | SMS"
        string code_hash
        int attempts
        int max_attempts
        datetime expires_at
        datetime consumed_at
        datetime created_at
        datetime updated_at
    }

    refresh_tokens {
        uuid id PK
        uuid user_id FK
        string token_hash UK
        string user_agent
        string ip_address
        datetime expires_at
        datetime revoked_at
        uuid replaced_by_id FK "rotation chain (self)"
        datetime created_at
    }

    admin_audit_logs {
        uuid id PK
        uuid actor_user_id FK
        string action "e.g. product.update"
        string entity_type
        string entity_id
        json changes "before / after"
        string ip_address
        datetime created_at
    }
```

---

## 2. Locations, Addresses & Branches

```mermaid
erDiagram
    cities ||--|{ areas : "contains"
    areas ||--o{ addresses : "located in"
    areas ||--o{ branches : "located in"
    branches ||--o{ branch_opening_hours : "opens"
    users ||--o{ addresses : "saves"

    cities {
        uuid id PK
        string name UK "Cairo (City / Governorate)"
        int sort_order
        bool is_active
        datetime created_at
        datetime updated_at
    }

    areas {
        uuid id PK
        uuid city_id FK
        string name "Maadi (UK with city_id)"
        decimal delivery_fee "nullable: fallback to app setting"
        bool is_deliverable
        bool is_active
        datetime created_at
        datetime updated_at
    }

    addresses {
        uuid id PK
        uuid user_id FK
        uuid area_id FK
        string label "Home / Work / custom"
        string recipient_name
        string recipient_phone
        string street "Street 9"
        string building "Building 15"
        string floor "Floor 3"
        string apartment "Apartment 7"
        string landmark
        decimal latitude
        decimal longitude
        bool is_default
        datetime created_at
        datetime updated_at
    }

    branches {
        uuid id PK
        uuid area_id FK
        string name "Maadi Branch"
        string slug UK
        string address_line "Maadi, Street 9"
        string phone
        decimal latitude "distance: 1.2 km away"
        decimal longitude
        bool is_active
        datetime created_at
        datetime updated_at
        datetime deleted_at
    }

    branch_opening_hours {
        uuid branch_id PK, FK
        int day_of_week PK "0=Sunday..6=Saturday"
        time opens_at
        time closes_at "Open until 10:00 PM"
        bool is_closed
    }
```

---

## 3. Skin Profile, Questionnaire, AI Analysis & Routines

```mermaid
erDiagram
    users ||--o{ skin_questionnaire_responses : "submits"
    skin_types ||--o{ skin_questionnaire_responses : "selected"
    skin_questionnaire_responses ||--o{ questionnaire_response_concerns : "includes"
    skin_concerns ||--o{ questionnaire_response_concerns : "chosen in"
    skin_questionnaire_responses ||--o{ questionnaire_response_goals : "includes"
    beauty_goals ||--o{ questionnaire_response_goals : "chosen in"

    users ||--o| skin_profiles : "has current"
    skin_questionnaire_responses ||--o| skin_profiles : "current answers"
    ai_analysis_sessions |o--o| skin_profiles : "latest analysis"

    skin_questionnaire_responses ||--o| ai_analysis_sessions : "analysed by"
    users ||--o{ ai_analysis_sessions : "runs"
    ai_analysis_sessions ||--o{ ai_analysis_metrics : "scores"
    ai_analysis_sessions ||--o{ ai_recommendations : "produces"
    products ||--o{ ai_recommendations : "recommended"

    users ||--o{ routines : "follows"
    ai_analysis_sessions |o--o{ routines : "generated from"
    routines ||--|{ routine_steps : "consists of"
    products ||--o{ routine_steps : "used in"

    skin_types {
        uuid id PK
        string code UK "DRY | OILY | COMBINATION | SENSITIVE"
        string name
        string description "Feels tight and needs..."
        string icon_url
        int sort_order
        bool is_active
        datetime created_at
        datetime updated_at
    }

    skin_concerns {
        uuid id PK
        string code UK "ACNE, DARK_SPOTS, HAIR_FALL..."
        string name
        string description
        string icon_url
        int sort_order
        bool is_active
        datetime created_at
        datetime updated_at
    }

    beauty_goals {
        uuid id PK
        string code UK "HYDRATION, GLOW, ANTI_AGING..."
        string name
        int sort_order
        bool is_active
        datetime created_at
        datetime updated_at
    }

    skin_questionnaire_responses {
        uuid id PK
        uuid user_id FK
        uuid skin_type_id FK "Step 1"
        enum age_range "AGE_18_25 | AGE_25_35 | AGE_35_PLUS"
        enum product_preference "NATURAL | PREMIUM | SIMPLE_ROUTINE"
        datetime submitted_at
    }

    questionnaire_response_concerns {
        uuid response_id PK, FK
        uuid skin_concern_id PK, FK
    }

    questionnaire_response_goals {
        uuid response_id PK, FK
        uuid beauty_goal_id PK, FK
    }

    skin_profiles {
        uuid id PK
        uuid user_id FK, UK
        uuid current_response_id FK
        uuid latest_session_id FK "nullable"
        datetime created_at
        datetime updated_at
    }

    ai_analysis_sessions {
        uuid id PK
        uuid user_id FK
        uuid questionnaire_response_id FK, UK
        enum status "PENDING | PROCESSING | COMPLETED | FAILED"
        string provider "mock"
        string model_version
        string headline_goal "Clear & Hydrated"
        text report_summary "AI SKIN REPORT"
        json raw_output
        string error_message
        datetime started_at
        datetime completed_at
        datetime created_at
    }

    ai_analysis_metrics {
        uuid session_id PK, FK
        enum metric PK "HYDRATION | BRIGHTNESS | PORES | SENSITIVITY | TEXTURE"
        int score "0-100"
    }

    ai_recommendations {
        uuid id PK
        uuid session_id FK
        uuid product_id FK
        int rank
        decimal match_score "0-100"
        string reason "Targets dehydration"
        datetime created_at
    }

    routines {
        uuid id PK
        uuid user_id FK
        uuid session_id FK "nullable"
        string name "My AI Routine"
        bool is_active "AI Routine Active badge"
        datetime created_at
        datetime updated_at
    }

    routine_steps {
        uuid id PK
        uuid routine_id FK
        enum period "MORNING | NIGHT"
        int step_order
        enum step_type "CLEANSER | TONER | SERUM | MOISTURIZER | SUNSCREEN | TREATMENT | OTHER"
        uuid product_id FK
        string benefit_text "Supports your skin barrier"
    }
```

---

## 4. Catalog & Inventory (Variants & N:M Categories)

```mermaid
erDiagram
    categories |o--o{ categories : "parent of"
    categories ||--o{ product_categories : "categorizes"
    products ||--o{ product_categories : "categorized in"
    brands ||--o{ products : "makes"
    products ||--o{ product_variants : "has variants"
    products ||--o{ product_images : "shows"
    tags ||--o{ product_tags : "applied to"
    products ||--o{ product_tags : "tagged"
    skin_types ||--o{ product_skin_types : "suited by"
    products ||--o{ product_skin_types : "suits"
    skin_concerns ||--o{ product_skin_concerns : "targeted by"
    products ||--o{ product_skin_concerns : "targets"
    beauty_goals ||--o{ product_beauty_goals : "supported by"
    products ||--o{ product_beauty_goals : "supports"
    product_variants ||--|| inventory : "stocked as"
    product_variants ||--o{ inventory_movements : "moves"
    orders |o--o{ inventory_movements : "causes"
    users |o--o{ inventory_movements : "performed by (admin)"

    categories {
        uuid id PK
        uuid parent_id FK "nullable: Skincare > Serums"
        string name
        string slug UK
        string description
        string image_url
        int sort_order
        bool is_active
        datetime created_at
        datetime updated_at
        datetime deleted_at
    }

    product_categories {
        uuid product_id PK, FK
        uuid category_id PK, FK
    }

    brands {
        uuid id PK
        string name UK
        string slug UK
        string logo_url
        string banner_url
        string tagline "Trusted care for every stage of life."
        text description
        int sort_order
        bool is_active
        datetime created_at
        datetime updated_at
        datetime deleted_at
    }

    products {
        uuid id PK
        uuid brand_id FK
        string name "Radiance Renewal Serum"
        string slug UK
        string short_description
        text description
        text how_to_use
        text ingredients
        string key_ingredient "Hyaluronic Acid"
        enum status "DRAFT | ACTIVE | ARCHIVED"
        bool is_featured
        decimal rating_avg "denormalized"
        int rating_count "denormalized"
        int purchase_count "denormalized"
        datetime published_at
        datetime created_at
        datetime updated_at
        datetime deleted_at
    }

    product_variants {
        uuid id PK
        uuid product_id FK
        string sku UK "e.g. RRS-50ML"
        decimal size_value "50"
        enum size_unit "ML | G | OZ | PCS"
        decimal price "current selling price"
        decimal compare_at_price "original price, nullable"
        bool is_active
        datetime created_at
        datetime updated_at
    }

    product_images {
        uuid id PK
        uuid product_id FK
        string url
        string alt_text
        int sort_order
        bool is_primary
        datetime created_at
    }

    tags {
        uuid id PK
        string name UK "Hydrating, Vitamin C"
        string slug UK
        datetime created_at
        datetime updated_at
    }

    product_tags {
        uuid product_id PK, FK
        uuid tag_id PK, FK
    }

    product_skin_types {
        uuid product_id PK, FK
        uuid skin_type_id PK, FK
    }

    product_skin_concerns {
        uuid product_id PK, FK
        uuid skin_concern_id PK, FK
    }

    product_beauty_goals {
        uuid product_id PK, FK
        uuid beauty_goal_id PK, FK
    }

    inventory {
        uuid variant_id PK, FK
        int quantity_on_hand "5 units left"
        int low_stock_threshold
        datetime updated_at
    }

    inventory_movements {
        uuid id PK
        uuid variant_id FK
        enum type "RESTOCK | SALE | ORDER_CANCELLED | ADJUSTMENT | RETURN"
        int quantity_delta "+ / -"
        int quantity_after
        uuid order_id FK "nullable"
        uuid performed_by FK "nullable"
        string note
        datetime created_at
    }
```

---

## 5. Promotions & Marketing

```mermaid
erDiagram
    deals ||--o{ deal_products : "features"
    products ||--o{ deal_products : "discounted in"
    coupons ||--o{ coupon_redemptions : "redeemed"
    users ||--o{ coupon_redemptions : "redeems"
    orders ||--o| coupon_redemptions : "applies"
    users |o--o{ coupons : "created by (admin)"

    deals {
        uuid id PK
        string name "Flash Deals"
        string slug UK
        enum type "FLASH_SALE | SEASONAL"
        datetime starts_at
        datetime ends_at
        bool is_active
        datetime created_at
        datetime updated_at
    }

    deal_products {
        uuid deal_id PK, FK
        uuid product_id PK, FK
        decimal deal_price "30.00 (was 48.00)"
        int quantity_limit "nullable"
        int sort_order
        datetime created_at
    }

    coupons {
        uuid id PK
        string code UK "stored uppercase"
        string description
        enum discount_type "PERCENTAGE | FIXED_AMOUNT | FREE_DELIVERY"
        decimal discount_value
        decimal max_discount_amount "cap for percentage"
        decimal min_order_amount
        int usage_limit_total "nullable = unlimited"
        int usage_limit_per_user "nullable = unlimited"
        int times_used "denormalized counter"
        datetime starts_at
        datetime ends_at
        bool is_active
        uuid created_by FK
        datetime created_at
        datetime updated_at
        datetime deleted_at
    }

    coupon_redemptions {
        uuid id PK
        uuid coupon_id FK
        uuid user_id FK
        uuid order_id FK, UK
        decimal discount_amount
        datetime created_at
    }

    banners {
        uuid id PK
        string title "Beauty for a Brighter Tomorrow"
        string subtitle
        string image_url
        string cta_label "Shop the Offers"
        enum placement "HOME_CAROUSEL | CATEGORIES | BRANDS | DEALS"
        enum link_type "PRODUCT | CATEGORY | BRAND | DEAL | URL | NONE"
        string link_value "id / slug / url"
        int sort_order
        datetime starts_at
        datetime ends_at
        bool is_active
        datetime created_at
        datetime updated_at
    }
```

---

## 6. Cart & Wishlist (Variant-Based Cart, Product-Based Wishlist)

```mermaid
erDiagram
    users ||--o| carts : "owns"
    carts ||--o{ cart_items : "contains"
    product_variants ||--o{ cart_items : "added as"
    coupons |o--o{ carts : "applied promo"
    users ||--o{ wishlist_items : "saves"
    products ||--o{ wishlist_items : "saved as"

    carts {
        uuid id PK
        uuid user_id FK, UK
        uuid coupon_id FK "nullable"
        datetime created_at
        datetime updated_at
    }

    cart_items {
        uuid id PK
        uuid cart_id FK
        uuid variant_id FK
        int quantity
        datetime created_at
        datetime updated_at
    }

    wishlist_items {
        uuid user_id PK, FK
        uuid product_id PK, FK
        datetime created_at
    }
```

---

## 7. Orders, Payments, Delivery & Pickup

```mermaid
erDiagram
    users ||--o{ orders : "places"
    orders ||--|{ order_items : "contains"
    products |o--o{ order_items : "product snapshot of"
    product_variants |o--o{ order_items : "variant snapshot of"
    orders ||--|{ order_status_history : "transitions"
    users |o--o{ order_status_history : "changed by"
    orders ||--o| order_deliveries : "delivered via"
    addresses |o--o{ order_deliveries : "source address"
    orders ||--o| order_pickups : "picked up via"
    branches ||--o{ order_pickups : "pickup point"
    orders ||--|{ payments : "paid by"
    coupons |o--o{ orders : "discounted by"

    orders {
        uuid id PK
        string order_number UK "OC-20250731-7K3QX"
        uuid user_id FK
        enum status "PENDING | CONFIRMED | PREPARING | READY_FOR_PICKUP | OUT_FOR_DELIVERY | DELIVERED | PICKED_UP | CANCELLED"
        enum fulfillment_type "DELIVERY | PICKUP"
        string currency "ISO 4217"
        decimal subtotal_amount
        decimal discount_amount
        decimal delivery_fee
        decimal total_amount
        uuid coupon_id FK "nullable"
        string coupon_code "snapshot"
        string customer_name "snapshot"
        string customer_phone "snapshot"
        string notes
        datetime placed_at
        datetime completed_at
        datetime cancelled_at
        string cancel_reason
        datetime created_at
        datetime updated_at
    }

    order_items {
        uuid id PK
        uuid order_id FK
        uuid product_id FK "nullable after hard delete"
        uuid variant_id FK "nullable after hard delete"
        string product_name "snapshot"
        string brand_name "snapshot"
        string sku "snapshot"
        string size_label "50ml snapshot"
        string key_ingredient "snapshot"
        string image_url "snapshot"
        decimal unit_price "price paid"
        decimal original_unit_price "strike-through price"
        int quantity
        decimal line_total
    }

    order_status_history {
        uuid id PK
        uuid order_id FK
        enum from_status "nullable for first entry"
        enum to_status
        string note
        uuid changed_by FK "nullable = system"
        datetime created_at
    }

    order_deliveries {
        uuid order_id PK, FK
        uuid address_id FK "nullable reference"
        string recipient_name "snapshot"
        string recipient_phone "snapshot"
        string city_name "snapshot"
        string area_name "snapshot"
        string street "snapshot"
        string building "snapshot"
        string floor "snapshot"
        string apartment "snapshot"
        string landmark "snapshot"
        decimal latitude
        decimal longitude
        enum method "STANDARD"
        datetime estimated_delivery_at "Today, before 6 PM"
        string courier_name
        string courier_phone
        datetime dispatched_at
        datetime delivered_at
        datetime created_at
        datetime updated_at
    }

    order_pickups {
        uuid order_id PK, FK
        uuid branch_id FK
        string branch_name "snapshot"
        string branch_address "snapshot"
        string pickup_code "shown at branch"
        datetime estimated_ready_at "Pickup: Today, before 6 PM"
        datetime ready_at
        datetime picked_up_at
        datetime created_at
        datetime updated_at
    }

    payments {
        uuid id PK
        uuid order_id FK
        enum method "CASH_ON_DELIVERY"
        enum status "PENDING | PAID | FAILED | REFUNDED | CANCELLED"
        decimal amount
        string currency
        datetime paid_at
        uuid collected_by FK "nullable admin"
        string provider "nullable (future gateways)"
        string provider_reference
        datetime created_at
        datetime updated_at
    }
```

---

## 8. Reviews, Notifications & System

```mermaid
erDiagram
    products ||--o{ product_reviews : "reviewed"
    users ||--o{ product_reviews : "writes"
    order_items |o--o| product_reviews : "verified purchase"
    orders ||--o| order_reviews : "rated"
    users ||--o{ order_reviews : "writes"
    users ||--o{ notifications : "receives"
    users |o--o{ app_settings : "updated by"

    product_reviews {
        uuid id PK
        uuid product_id FK
        uuid user_id FK
        uuid order_item_id FK, UK "nullable"
        int rating "1-5"
        text comment
        enum status "PUBLISHED | HIDDEN"
        datetime created_at
        datetime updated_at
    }

    order_reviews {
        uuid id PK
        uuid order_id FK, UK
        uuid user_id FK
        int rating "1 Poor .. 5 Excellent"
        text comment
        datetime created_at
    }

    notifications {
        uuid id PK
        uuid user_id FK
        enum type "ORDER_STATUS | PROMOTION | ROUTINE | SYSTEM"
        string title "Your order is on the way!"
        string body
        json data "e.g. orderId"
        datetime read_at "null = unread"
        datetime created_at
    }

    app_settings {
        string key PK "currency, default_delivery_fee, free_delivery_threshold"
        json value
        uuid updated_by FK
        datetime updated_at
    }
```

---

## 9. Cross-Domain Overview (Relationships Only)

```mermaid
erDiagram
    %% 1. Identity & Access
    users ||--o| user_profiles : "has"
    users ||--o{ otp_verifications : "requests"
    users ||--o{ refresh_tokens : "owns sessions"
    refresh_tokens ||--o| refresh_tokens : "replaces"
    users ||--o{ admin_audit_logs : "performs (admins)"
    areas |o--o{ user_profiles : "preferred area"

    %% 2. Locations, Addresses & Branches
    cities ||--|{ areas : "contains"
    areas ||--o{ addresses : "located in"
    areas ||--o{ branches : "located in"
    branches ||--o{ branch_opening_hours : "opens"
    users ||--o{ addresses : "saves"

    %% 3. Skin Profile, Questionnaire, AI & Routines
    users ||--o| skin_profiles : "has current"
    users ||--o{ skin_questionnaire_responses : "submits"
    skin_types ||--o{ skin_questionnaire_responses : "selected"
    skin_questionnaire_responses ||--o{ questionnaire_response_concerns : "includes"
    skin_concerns ||--o{ questionnaire_response_concerns : "chosen in"
    skin_questionnaire_responses ||--o{ questionnaire_response_goals : "includes"
    beauty_goals ||--o{ questionnaire_response_goals : "chosen in"
    skin_questionnaire_responses ||--o| skin_profiles : "current answers"
    skin_questionnaire_responses ||--o| ai_analysis_sessions : "analyzed by"
    ai_analysis_sessions |o--o| skin_profiles : "latest analysis"
    users ||--o{ ai_analysis_sessions : "runs"
    ai_analysis_sessions ||--o{ ai_analysis_metrics : "scores"
    ai_analysis_sessions ||--o{ ai_recommendations : "produces"
    products ||--o{ ai_recommendations : "recommended"
    users ||--o{ routines : "follows"
    ai_analysis_sessions |o--o{ routines : "generated from"
    routines ||--|{ routine_steps : "consists of"
    products ||--o{ routine_steps : "used in"

    %% 4. Catalog & Inventory (Variants & N:M Categories)
    categories |o--o{ categories : "parent of"
    categories ||--o{ product_categories : "categorizes"
    products ||--o{ product_categories : "categorized in"
    brands ||--o{ products : "makes"
    products ||--o{ product_variants : "has variants"
    products ||--o{ product_images : "shows"
    tags ||--o{ product_tags : "applied to"
    products ||--o{ product_tags : "tagged"
    skin_types ||--o{ product_skin_types : "suited by"
    products ||--o{ product_skin_types : "suits"
    skin_concerns ||--o{ product_skin_concerns : "targeted by"
    products ||--o{ product_skin_concerns : "targets"
    beauty_goals ||--o{ product_beauty_goals : "supported by"
    products ||--o{ product_beauty_goals : "supports"
    product_variants ||--|| inventory : "stocked as"
    product_variants ||--o{ inventory_movements : "moves"
    orders |o--o{ inventory_movements : "causes"
    users |o--o{ inventory_movements : "performed by (admin)"

    %% 5. Promotions & Marketing
    deals ||--o{ deal_products : "features"
    products ||--o{ deal_products : "discounted in"
    coupons ||--o{ coupon_redemptions : "redeemed"
    users ||--o{ coupon_redemptions : "redeems"
    users |o--o{ coupons : "created by (admin)"

    %% 6. Cart & Wishlist
    users ||--o| carts : "owns"
    carts ||--o{ cart_items : "contains"
    product_variants ||--o{ cart_items : "added as"
    coupons |o--o{ carts : "applied promo"
    users ||--o{ wishlist_items : "saves"
    products ||--o{ wishlist_items : "saved as"

    %% 7. Orders, Payments, Delivery & Pickup
    users ||--o{ orders : "places"
    orders ||--|{ order_items : "contains"
    products |o--o{ order_items : "product snapshot of"
    product_variants |o--o{ order_items : "variant snapshot of"
    orders ||--|{ order_status_history : "transitions"
    users |o--o{ order_status_history : "changed by"
    orders ||--o| order_deliveries : "delivered via"
    addresses |o--o{ order_deliveries : "source address"
    orders ||--o| order_pickups : "picked up via"
    branches ||--o{ order_pickups : "pickup point"
    orders ||--|{ payments : "paid by"
    orders ||--o| coupon_redemptions : "applies"

    %% 8. Reviews, Notifications & System
    products ||--o{ product_reviews : "reviewed"
    users ||--o{ product_reviews : "writes"
    order_items |o--o| product_reviews : "verified purchase"
    orders ||--o| order_reviews : "rated"
    users ||--o{ order_reviews : "writes"
    users ||--o{ notifications : "receives"
    users |o--o{ app_settings : "updated by"
```

---

## 10. Summary of Architectural Modifications Applied

| Area | Previous Design (`erd.md`) | Revised Final Design (`erd-final.md`) | Business / Technical Rationale |
|---|---|---|---|
| **Product Categorization** | `products.category_id` (1:N) | `product_categories` junction `(product_id, category_id)` (N:M) | Allows a product to belong to multiple categories (e.g. *Skincare* and *Anti-Aging* or *Flash Deals*). |
| **Product Variants** | Flat sizing & pricing on `products` | Dedicated `product_variants` table (`sku`, `size_value`, `size_unit`, `price`, `compare_at_price`, `is_active`) | Supports multi-size skincare serums/creams (e.g. 30ml vs 50ml) with independent pricing, SKUs, and stock tracking. |
| **Inventory Tracking** | `inventory.product_id` (1:1 with product) | `inventory.variant_id` (1:1 with variant) | Stock is held per physical variant SKU (e.g. 5 units of 50ml, 12 units of 30ml). |
| **Inventory Movements** | `inventory_movements.product_id` | `inventory_movements.variant_id` | Stock ledger entries (restock, sale, return) are tracked per variant SKU. |
| **Cart Items** | `cart_items.product_id` | `cart_items.variant_id` | Cart contains specific purchasable SKUs (e.g. 50ml bottle) with dynamic live pricing resolved at request time. |
| **Order Items** | `order_items.product_id` only | `order_items.variant_id` (FK nullable) + `order_items.product_id` (FK nullable) | Retains dual FKs to both product and variant while preserving all immutable snapshot fields (`product_name`, `brand_name`, `sku`, `size_label`, etc.). |
| **Wishlist** | `wishlist_items (user_id, product_id)` | `wishlist_items (user_id, product_id)` (Unchanged) | Users bookmark products at the conceptual level; variant selection occurs when adding to cart. |
