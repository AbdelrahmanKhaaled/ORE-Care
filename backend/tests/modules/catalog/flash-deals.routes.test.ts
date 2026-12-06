import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

describe('GET /products/flash-deals route', () => {
  const rows = [{
    id: 'p1', name: 'Serum', nameAr: null, nameEn: 'Serum', slug: 'serum', sku: 'S', barcode: null, shortDescription: null,
    regularPrice: '100.00', salePrice: '70.00', compareAtPrice: null, currency: 'SAR', sizeValue: null, sizeUnit: null,
    ratingAvg: '0.00', ratingCount: 0, isFeatured: false, brand: null, categories: [], images: [],
    inventory: { erpAvailable: 5, reservedQuantity: 0, lowStockThreshold: 3 },
  }];
  const database = { product: { findMany: async () => rows, count: async () => 1, fields: { regularPrice: {} } } } as unknown as PrismaClient;

  it('is public, paginated and returns the catalog item shape under the API prefix', async () => {
    const app = createApp({ config: env, appInfo, prisma: database });
    const res = await request(app).get(`${env.API_PREFIX}/products/flash-deals?page=1&limit=20`);
    expect(res.status).toBe(200);
    expect(res.body.data.items[0]).toMatchObject({ slug: 'serum', price: 70, onSale: true });
    expect(res.body.data.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
  });
});
