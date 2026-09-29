# ORÈ CARE — Catalog Module API Specification

**Document Version:** 1.0.0  
**Status:** Approved & Implemented  
**Date:** 2026-09-28  
**Base Path:** `/api/catalog` (also mounted under `/api/v1/catalog`)  
**Security:** Public Access (No authentication required)  
**Image Strategy:** MVP uses direct Image URLs stored in database entities  

---

## 1. Overview

The **Catalog Module** powers product discovery, browsing, search, and navigation for the ORÈ CARE beauty and skincare platform. It provides public endpoints for:

1. **Categories & Hierarchy**: Hierarchical skincare categories (parents and subcategories) with related active product counts.
2. **Brands**: Skincare and cosmetic brands with logos, banners, taglines, and product associations.
3. **Products & Variants**: Active product listings with multi-attribute filtering (category, brand, search text), multiple sorting options (newest, price ascending, price descending, popularity), and pagination.
4. **Product Details**: Complete specifications including active variants (SKU, size, unit, price, compare price), high-resolution image galleries, how-to-use guides, and key ingredients.

---

## 2. Endpoints Summary

| Method | Endpoint | Description | Query Parameters |
|---|---|---|---|
| `GET` | `/api/catalog/categories` | List all active categories with product counts | None |
| `GET` | `/api/catalog/categories/:slug` | Retrieve single category details with parent and subcategories | `slug` (path param) |
| `GET` | `/api/catalog/brands` | List all active brands with product counts | None |
| `GET` | `/api/catalog/brands/:slug` | Retrieve single brand details by slug | `slug` (path param) |
| `GET` | `/api/catalog/products` | Search, filter, sort, and paginate active products | `page`, `limit`, `search`, `category`, `brand`, `sort` |
| `GET` | `/api/catalog/products/:slug` | Retrieve detailed product specifications with variants | `slug` (path param) |

---

## 3. Categories Endpoints

### 3.1 List Categories (`GET /api/catalog/categories`)

Returns all active categories sorted by `sortOrder` and `name`.

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Categories retrieved successfully",
  "data": [
    {
      "id": "01923e38-1111-7abc-8901-abcdef000001",
      "name": "Skincare",
      "slug": "skincare",
      "description": "All facial and body skincare essentials",
      "imageUrl": "https://cdn.orecare.com/categories/skincare.jpg",
      "productCount": 24
    },
    {
      "id": "01923e38-1111-7abc-8901-abcdef000002",
      "name": "Serums",
      "slug": "serums",
      "description": "Targeted treatment serums and essences",
      "imageUrl": "https://cdn.orecare.com/categories/serums.jpg",
      "productCount": 12
    }
  ]
}
```

---

### 3.2 Category Details (`GET /api/catalog/categories/:slug`)

Returns details of a specific category, including its parent category and immediate children subcategories.

#### Path Parameter
- `slug`: Unique category slug (e.g. `skincare`).

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Category details retrieved successfully",
  "data": {
    "id": "01923e38-1111-7abc-8901-abcdef000001",
    "parentId": null,
    "name": "Skincare",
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
        "slug": "serums",
        "description": "Targeted treatment serums and essences",
        "imageUrl": "https://cdn.orecare.com/categories/serums.jpg"
      },
      {
        "id": "01923e38-1111-7abc-8901-abcdef000003",
        "name": "Moisturizers & Creams",
        "slug": "moisturizers-creams",
        "description": "Hydrating day and night creams",
        "imageUrl": "https://cdn.orecare.com/categories/creams.jpg"
      }
    ]
  }
}
```

---

## 4. Brands Endpoints

### 4.1 List Brands (`GET /api/catalog/brands`)

Returns all active brands.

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

Returns a paginated list of active products matching search and filter criteria.

#### Query Parameters
| Parameter | Type | Default | Description |
|---|---|---|---|
| `page` | `integer` | `1` | Current page number (minimum 1) |
| `limit` | `integer` | `20` | Items per page (minimum 1, maximum 100) |
| `search` | `string` | — | Text search matching product name, short description, description, or key ingredient |
| `category` | `string` | — | Filter by category slug |
| `brand` | `string` | — | Filter by brand slug |
| `sort` | `string` | `newest` | Sort order: `newest`, `price_asc`, `price_desc`, `popularity` |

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
        "slug": "watermelon-niacinamide-dew-drops",
        "shortDescription": "Multi-use highlighting serum that hydrates and visibly reduces hyperpigmentation.",
        "price": 34.0,
        "compareAtPrice": 40.0,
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
            "id": "01923e38-1111-7abc-8901-abcdef000001",
            "name": "Skincare",
            "slug": "skincare"
          },
          {
            "id": "01923e38-1111-7abc-8901-abcdef000002",
            "name": "Serums",
            "slug": "serums"
          }
        ],
        "primaryImage": "https://cdn.orecare.com/products/serum-primary.jpg",
        "hasMultipleVariants": true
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

---

### 5.2 Product Details (`GET /api/catalog/products/:slug`)

Returns complete product specifications, variant sizes, prices, and image gallery. Only products with status `ACTIVE` and `deletedAt === null` are accessible.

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
    "slug": "watermelon-niacinamide-dew-drops",
    "shortDescription": "Multi-use highlighting serum that hydrates and visibly reduces hyperpigmentation.",
    "description": "Clinically proven serum with niacinamide and watermelon extract.",
    "howToUse": "Apply 1-2 pumps as serum step before moisturizer.",
    "ingredients": "Water, Niacinamide, Watermelon Fruit Extract, Glycerin.",
    "keyIngredient": "Niacinamide",
    "status": "ACTIVE",
    "isFeatured": true,
    "ratingAvg": 4.85,
    "ratingCount": 120,
    "purchaseCount": 350,
    "brand": {
      "id": "01923e38-2222-7abc-8901-abcdef000001",
      "name": "Glow Recipe",
      "slug": "glow-recipe",
      "logoUrl": "https://cdn.orecare.com/brands/glow-logo.png"
    },
    "categories": [
      {
        "id": "01923e38-1111-7abc-8901-abcdef000001",
        "name": "Skincare",
        "slug": "skincare"
      },
      {
        "id": "01923e38-1111-7abc-8901-abcdef000002",
        "name": "Serums",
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
      },
      {
        "id": "01923e38-4444-7abc-8901-abcdef000002",
        "url": "https://cdn.orecare.com/products/serum-texture.jpg",
        "altText": "Dew Drops Gel texture",
        "isPrimary": false,
        "sortOrder": 1
      }
    ],
    "variants": [
      {
        "id": "01923e38-5555-7abc-8901-abcdef000001",
        "sku": "GLOW-DEW-30ML",
        "sizeValue": 30.0,
        "sizeUnit": "ML",
        "price": 34.0,
        "compareAtPrice": 40.0,
        "isActive": true
      },
      {
        "id": "01923e38-5555-7abc-8901-abcdef000002",
        "sku": "GLOW-DEW-50ML",
        "sizeValue": 50.0,
        "sizeUnit": "ML",
        "price": 49.0,
        "compareAtPrice": null,
        "isActive": true
      }
    ],
    "createdAt": "2026-09-01T10:00:00.000Z"
  }
}
```

---

## 6. Error Handling

Standardized API errors return JSON bodies according to the `AppError` architecture:

| Condition | HTTP Status | Code | Description |
|---|---|---|---|
| Invalid query parameter or slug regex | `422 Unprocessable Entity` | `VALIDATION_ERROR` | Format constraint violation |
| Category, Brand, or Product not found | `404 Not Found` | `NOT_FOUND` | Resource does not exist or is inactive/draft |
| Internal database failure | `500 Internal Server Error` | `INTERNAL_ERROR` | Unexpected server exception |
