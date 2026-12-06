-- Flash deals: GET /products/flash-deals filters active, on-sale products with a sale price in the database.
CREATE INDEX `idx_products_flash_deals` ON `products`(`status`, `deleted_at`, `erp_on_sale`, `sale_price`);
