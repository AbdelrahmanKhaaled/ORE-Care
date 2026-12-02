# ORÈ CARE — Catalog Module API Specification

**Document Version:** 2.0.0 (INBUCO ERP realignment)  
**Status:** Approved & Implemented  
**Date:** 2026-11-29  
**Base Path:** `/api/catalog` (also mounted under `/api/v1/catalog`)  
**Security:** Public Access (No authentication required)  
**Data source:** INBUCO ERP is the source of truth for products, prices, stock, brands and categories. Images are ERP owned (direct URLs).  

---

## 1. Overview

The **Catalog Module** powers product discovery, browsing, search, and navigation for the ORÈ CARE beauty and skincare platform. It provides public endpoints for:

1. **Categories & Hierarchy**: the ERP category tree (parents and subcategories, active categories only) with Arabic and English names and visible product counts.
2. **Brands**: brands derived from ERP products, with logos, banners, taglines and visible product counts.
3. **Products**: ACTIVE, non-deleted products with filtering (category, brand, search text), sorting (newest, price ascending, price descending, popularity) and pagination. Each product carries its own `sku`, `barcode`, price fields and availability. There are no variants.
4. **Product Details**: Complete specifications including Arabic/English names and descriptions, price, stock status, image gallery, how-to-use guides and key ingredients.

Rules:

- Inactive (ERP `ARCHIVED`) or soft-deleted products are never listed, searched or returned by slug (`404`).
- Price (`pricing helper: backend/src/common/utils/product-pricing.ts`): `price = salePrice ?? regularPrice`, `compareAtPrice` = the ERP value, or `regularPrice` when a lower `salePrice` exists, `onSale = salePrice != null && salePrice < regularPrice`.
- Availability: `sellable = max(0, erpAvailable - reservedQuantity)`; `inStock = sellable > 0`; `availableQuantity = min(sellable, 99)`. A product without a stock row is out of stock.
- `brand` is `null` when INBUCO sent no brand.

---

## 2. Endpoints Summary

| Method | Endpoint | Description | Query Parameters |
|---|---|---|---|
| `GET` | `/api/catalog/categories` | ERP category tree (active categories, nested `children`) | None |
| `GET` | `/api/catalog/categories/:slug` | Single category with parent and subcategories | `slug` (path param) |
| `GET` | `/api/catalog/brands` | List all active brands with product counts | None |
| `GET` | `/api/catalog/brands/:slug` | Retrieve single brand details by slug | `slug` (path param) |
| `GET` | `/api/catalog/products` | Search, filter, sort, and paginate active products | `page`, `limit`, `search`, `category`, `brand`, `sort` |
| `GET` | `/api/catalog/products/:slug` | Retrieve detailed product specifications | `slug` (path param) |

---

## 3. Categories Endpoints

### 3.1 Category tree (`GET /api/catalog/categories`)

Returns the active ERP categories as a tree: root categories sorted by `sortOrder` and `name`, each with nested `children` (recursive). A category whose parent is inactive is promoted to a root. `productCount` counts the visible (ACTIVE, not deleted) products linked directly to that category.

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Categories retrieved successfully",
  "data": [
    {
      "id": "01923e38-1111-7abc-8901-abcdef000001",
      "name": "Skincare",
      "nameAr": "العناية بالبشرة",
      "nameEn": "Skincare",
      "slug": "skincare",
      "description": "All facial and body skincare essentials",
      "imageUrl": "https://cdn.orecare.com/categories/skincare.jpg",
      "productCount": 24,
      "parentId": null,
      "sortOrder": 1,
      "children": [
        {
          "id": "01923e38-1111-7abc-8901-abcdef000002",
          "name": "Serums",
          "nameAr": "سيروم",
          "nameEn": "Serums",
          "slug": "serums",
          "description": "Targeted treatment serums and essences",
          "imageUrl": "https://cdn.orecare.com/categories/serums.jpg",
          "productCount": 12,
          "parentId": "01923e38-1111-7abc-8901-abcdef000001",
          "sortOrder": 1,
          "children": []
        }
      ]
    }
  ]
}
```

---

### 3.2 Category Details (`GET /api/catalog/categories/:slug`)

Returns details of a specific active category, including its parent and immediate active children. An inactive category returns `404`.

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Category details retrieved successfully",
  "data": {
    "id": "01923e38-1111-7abc-8901-abcdef000001",
    "parentId": null,
    "name": "Skincare",
    "nameAr": "العناية بالبشرة",
    "nameEn": "Skincare",
    "slug": "skincare",
    "description": "All facial and body skincare essentials",
    "imageUrl": "https://cdn.orecare.com/categories/skincare.jpg",
    "sortOrder": 1,
    "isActive": true,
    "productCount": 24,
    "parent": null,
    "children": [
      {
        "id": "01923e38-1111-7abc-8901-abcdef000002",
        "name": "Serums",
        "nameAr": "سيروم",
        "nameEn": "Serums",
        "slug": "serums",
        "description": "Targeted treatment serums and essences",
        "imageUrl": "https://cdn.orecare.com/categories/serums.jpg"
      }
    ]
  }
}
```

---

## 4. Brands Endpoints

### 4.1 List Brands (`GET /api/catalog/brands`)

Returns all active brands. `productCount` counts visible products only.

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Brands retrieved successfully",
  "data": [
    {
      "id": "01923e38-2222-7abc-8901-abcdef000001",
      "name": "Glow Recipe",
      "slug": "glow-recipe",
      "logoUrl": "https://cdn.orecare.com/brands/glow-logo.png",
      "bannerUrl": "https://cdn.orecare.com/brands/glow-banner.png",
      "tagline": "Fruit-forward, clinically-effective skincare",
      "description": "Clean skincare with potent fruit extracts",
      "productCount": 8
    }
  ]
}
```

---

### 4.2 Brand Details (`GET /api/catalog/brands/:slug`)

#### Path Parameter
- `slug`: Unique brand slug (e.g. `glow-recipe`).

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Brand details retrieved successfully",
  "data": {
    "id": "01923e38-2222-7abc-8901-abcdef000001",
    "name": "Glow Recipe",
    "slug": "glow-recipe",
    "logoUrl": "https://cdn.orecare.com/brands/glow-logo.png",
    "bannerUrl": "https://cdn.orecare.com/brands/glow-banner.png",
    "tagline": "Fruit-forward, clinically-effective skincare",
    "description": "Clean skincare with potent fruit extracts",
    "sortOrder": 1,
    "isActive": true,
    "productCount": 8
  }
}
```

---

## 5. Products Endpoints

### 5.1 List Products (`GET /api/catalog/products`)

Returns a paginated list of ACTIVE, non-deleted products matching search and filter criteria.

#### Query Parameters
| Parameter | Type | Default | Description |
|---|---|---|---|
| `page` | `integer` | `1` | Current page number (minimum 1) |
| `limit` | `integer` | `20` | Items per page (minimum 1, maximum 100) |
| `search` | `string` | — | Text search (`LIKE`, works for Arabic) matching `name`, `nameAr`, `nameEn`, `sku`, `barcode`, short description, description, or key ingredient |
| `category` | `string` | — | Filter by category slug. A parent category also lists the products of its direct children |
| `brand` | `string` | — | Filter by brand slug |
| `sort` | `string` | `newest` | Sort order: `newest`, `price_asc`, `price_desc` (by `regularPrice`), `popularity` |

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Products retrieved successfully",
  "data": {
    "items": [
      {
        "id": "01923e38-3333-7abc-8901-abcdef000001",
        "name": "Watermelon Niacinamide Dew Drops Serum",
        "nameAr": "سيروم قطرات الندى بالبطيخ",
        "nameEn": "Watermelon Niacinamide Dew Drops Serum",
        "slug": "watermelon-niacinamide-dew-drops",
        "sku": "GLOW-DEW-30ML",
        "barcode": "6221000000011",
        "shortDescription": "Multi-use highlighting serum that hydrates and visibly reduces hyperpigmentation.",
        "price": 34.0,
        "regularPrice": 34.0,
        "salePrice": null,
        "compareAtPrice": null,
        "onSale": false,
        "currency": "SAR",
        "sizeValue": 30,
        "sizeUnit": "ML",
        "inStock": true,
        "availableQuantity": 3,
        "ratingAvg": 4.85,
        "ratingCount": 120,
        "isFeatured": true,
        "brand": {
          "id": "01923e38-2222-7abc-8901-abcdef000001",
          "name": "Glow Recipe",
          "slug": "glow-recipe"
        },
        "categories": [
          {
            "id": "01923e38-1111-7abc-8901-abcdef000002",
            "name": "Serums",
            "nameAr": "سيروم",
            "nameEn": "Serums",
            "slug": "serums"
          }
        ],
        "primaryImage": "https://cdn.orecare.com/products/serum-primary.jpg"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "totalPages": 1
    }
  }
}
```

`brand` is `null` for products INBUCO did not assign a brand to; `sku` can be `null`.

---

### 5.2 Product Details (`GET /api/catalog/products/:slug`)

Returns complete product specifications, price, stock status and image gallery. Only products with status `ACTIVE` and `deletedAt === null` are accessible; anything else is `404`.

#### Path Parameter
- `slug`: Unique product slug.

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Product details retrieved successfully",
  "data": {
    "id": "01923e38-3333-7abc-8901-abcdef000001",
    "name": "Watermelon Niacinamide Dew Drops Serum",
    "nameAr": "سيروم قطرات الندى بالبطيخ",
    "nameEn": "Watermelon Niacinamide Dew Drops Serum",
    "slug": "watermelon-niacinamide-dew-drops",
    "sku": "GLOW-DEW-30ML",
    "barcode": "6221000000011",
    "shortDescription": "Multi-use highlighting serum that hydrates and visibly reduces hyperpigmentation.",
    "description": "Clinically proven serum with niacinamide and watermelon extract.",
    "descriptionAr": "سيروم مثبت سريريا",
    "descriptionEn": "Clinically proven serum with niacinamide and watermelon extract.",
    "howToUse": "Apply 1-2 pumps as serum step before moisturizer.",
    "ingredients": "Water, Niacinamide, Watermelon Fruit Extract, Glycerin.",
    "keyIngredient": "Niacinamide",
    "status": "ACTIVE",
    "isFeatured": true,
    "ratingAvg": 4.85,
    "ratingCount": 120,
    "purchaseCount": 350,
    "price": 29.0,
    "regularPrice": 34.0,
    "salePrice": 29.0,
    "compareAtPrice": 34.0,
    "onSale": true,
    "currency": "SAR",
    "sizeValue": 30,
    "sizeUnit": "ML",
    "inStock": true,
    "stockStatus": "LOW_STOCK",
    "availableQuantity": 3,
    "brand": {
      "id": "01923e38-2222-7abc-8901-abcdef000001",
      "name": "Glow Recipe",
      "slug": "glow-recipe",
      "logoUrl": "https://cdn.orecare.com/brands/glow-logo.png"
    },
    "categories": [
      {
        "id": "01923e38-1111-7abc-8901-abcdef000002",
        "name": "Serums",
        "nameAr": "سيروم",
        "nameEn": "Serums",
        "slug": "serums"
      }
    ],
    "images": [
      {
        "id": "01923e38-4444-7abc-8901-abcdef000001",
        "url": "https://cdn.orecare.com/products/serum-primary.jpg",
        "altText": "Dew Drops Primary bottle",
        "isPrimary": true,
        "sortOrder": 0
      }
    ],
    "skinTypes": [{ "id": "…", "code": "oily", "name": "Oily" }],
    "skinConcerns": [{ "id": "…", "code": "dark_spots", "name": "Dark spots" }],
    "beautyGoals": [{ "id": "…", "code": "glow", "name": "Glow" }],
    "createdAt": "2026-09-01T10:00:00.000Z"
  }
}
```

`stockStatus` is `OUT_OF_STOCK` when `sellable <= 0`, `LOW_STOCK` when `sellable <= lowStockThreshold`, otherwise `IN_STOCK`. `brand` is `null` when the product has no brand. Raw ERP fields (`erpPrice`, `erpExternalId`) and stock internals are never exposed.

---

## 6. Error Handling

Standardized API errors return JSON bodies according to the `AppError` architecture:

| Condition | HTTP Status | Code | Description |
|---|---|---|---|
| Invalid query parameter or slug regex | `422 Unprocessable Entity` | `VALIDATION_ERROR` | Format constraint violation |
| Category, Brand, or Product not found | `404 Not Found` | `NOT_FOUND` | Resource does not exist, is inactive in INBUCO, or is deleted |
| Internal database failure | `500 Internal Server Error` | `INTERNAL_ERROR` | Unexpected server exception |
