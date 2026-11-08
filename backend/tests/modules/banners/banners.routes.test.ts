import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { generateUuidV7 } from '@/common/utils/uuid.js';

import {
  bearer,
  buildFullApp,
  createPrismaStub,
  grantAllAdminPermissions,
  makeUser,
  registerUsers,
  type PrismaStub,
} from '../admin/admin.test-helpers.js';

function bannerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: generateUuidV7(),
    subheading: 'Beauty powered by AI',
    heading: 'Your Personal\nAI Beauty Assistant',
    description: 'Get to know your skin.',
    imageUrl: 'https://cdn.example.com/hero.png',
    highlights: [{ title: 'AI Skin Analysis', text: 'Personalized picks', icon: 'scan-face' }],
    ctaLabel: 'Start now',
    ctaUrl: '/account/skin-analysis',
    secondaryCtaLabel: null,
    secondaryCtaUrl: null,
    placement: 'HOME_CAROUSEL',
    sortOrder: 0,
    startsAt: null,
    endsAt: null,
    isActive: true,
    createdAt: new Date('2026-10-01T00:00:00Z'),
    updatedAt: new Date('2026-10-01T00:00:00Z'),
    ...overrides,
  };
}

describe('Banners', () => {
  let app: Express;
  let db: PrismaStub;
  let admin: ReturnType<typeof makeUser>;

  beforeEach(() => {
    db = createPrismaStub();
    admin = makeUser('ADMIN');
    registerUsers(db, [admin.user]);
    grantAllAdminPermissions(db);
    db.adminAuditLog!.create!.mockResolvedValue({});
    app = buildFullApp(db);
  });

  describe('GET /api/banners (public)', () => {
    it('returns live home banners without admin fields and drops malformed highlights', async () => {
      const banner = bannerRow({
        highlights: [{ title: 'Curated', icon: 'unknown-icon' }, { text: 'no title' }, 'junk'],
      });
      db.banner!.findMany!.mockResolvedValue([banner]);

      const res = await request(app).get('/api/banners');

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([
        {
          id: banner.id,
          subheading: 'Beauty powered by AI',
          heading: 'Your Personal\nAI Beauty Assistant',
          description: 'Get to know your skin.',
          imageUrl: 'https://cdn.example.com/hero.png',
          highlights: [{ title: 'Curated', text: null, icon: null }],
          ctaLabel: 'Start now',
          ctaUrl: '/account/skin-analysis',
          secondaryCtaLabel: null,
          secondaryCtaUrl: null,
        },
      ]);
      const query = db.banner!.findMany!.mock.calls[0]![0];
      expect(query.where).toMatchObject({ placement: 'HOME_CAROUSEL', isActive: true });
      expect(query.take).toBe(10);
    });

    it('rejects an unknown placement', async () => {
      const res = await request(app).get('/api/banners?placement=NOPE');
      expect(res.status).toBe(422);
    });
  });

  describe('admin endpoints', () => {
    it('lists banners with their derived status', async () => {
      const future = new Date(Date.now() + 86_400_000);
      const past = new Date(Date.now() - 86_400_000);
      db.banner!.findMany!.mockResolvedValue([
        bannerRow({ sortOrder: 0 }),
        bannerRow({ sortOrder: 1, startsAt: future }),
        bannerRow({ sortOrder: 2, endsAt: past }),
        bannerRow({ sortOrder: 3, isActive: false }),
      ]);

      const res = await request(app).get('/api/admin/banners').set(bearer(admin.token));

      expect(res.status).toBe(200);
      expect(res.body.data.map((b: { status: string }) => b.status)).toEqual(['LIVE', 'SCHEDULED', 'EXPIRED', 'INACTIVE']);
    });

    it('creates a banner with only an image, appended after the last slide', async () => {
      db.banner!.aggregate!.mockResolvedValue({ _max: { sortOrder: 4 } });
      db.banner!.create!.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => bannerRow(data));

      const res = await request(app)
        .post('/api/admin/banners')
        .set(bearer(admin.token))
        .send({ imageUrl: 'https://cdn.example.com/slide.webp', heading: '', highlights: [] });

      expect(res.status).toBe(201);
      const { data } = db.banner!.create!.mock.calls[0]![0];
      expect(data).toMatchObject({
        imageUrl: 'https://cdn.example.com/slide.webp',
        heading: null,
        sortOrder: 5,
        placement: 'HOME_CAROUSEL',
        isActive: true,
      });
      expect(db.adminAuditLog!.create).toHaveBeenCalled();
    });

    it.each([
      [{}, 'heading'],
      [{ heading: 'Hi', ctaLabel: 'Shop' }, 'ctaUrl'],
      [{ heading: 'Hi', ctaUrl: '/brands' }, 'ctaLabel'],
      [{ heading: 'Hi', ctaLabel: 'Shop', ctaUrl: 'javascript:alert(1)' }, 'ctaUrl'],
      [{ heading: 'Hi', ctaLabel: 'Shop', ctaUrl: '//evil.example' }, 'ctaUrl'],
      [{ heading: 'Hi', startsAt: '2026-10-10', endsAt: '2026-10-01' }, 'endsAt'],
      [{ heading: 'Hi', highlights: [{ title: 'A', icon: 'rocket' }] }, 'highlights'],
    ])('rejects an invalid banner %j', async (body, field) => {
      const res = await request(app).post('/api/admin/banners').set(bearer(admin.token)).send(body);

      expect(res.status).toBe(422);
      expect(JSON.stringify(res.body)).toContain(field);
      expect(db.banner!.create).not.toHaveBeenCalled();
    });

    it('rejects an edit that would leave the banner empty', async () => {
      const banner = bannerRow({ subheading: null, description: null, imageUrl: null });
      db.banner!.findUnique!.mockResolvedValue(banner);

      const res = await request(app).patch(`/api/admin/banners/${banner.id}`).set(bearer(admin.token)).send({ heading: null });

      expect(res.status).toBe(422);
      expect(db.banner!.update).not.toHaveBeenCalled();
    });

    it('updates highlights and clears them with an empty list', async () => {
      const banner = bannerRow();
      db.banner!.findUnique!.mockResolvedValue(banner);
      db.banner!.update!.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => bannerRow({ ...banner, ...data, highlights: null }));

      const res = await request(app).patch(`/api/admin/banners/${banner.id}`).set(bearer(admin.token)).send({ highlights: [] });

      expect(res.status).toBe(200);
      expect(res.body.data.highlights).toEqual([]);
      expect(db.banner!.update!.mock.calls[0]![0].data).toHaveProperty('highlights');
    });

    it('saves a new slide order', async () => {
      const [first, second] = [bannerRow(), bannerRow()];
      db.banner!.findMany!.mockImplementation(async ({ where }: { where: { id?: unknown } }) =>
        where.id ? [first, second].map(({ id, placement }) => ({ id, placement })) : [second, first],
      );
      db.banner!.update!.mockResolvedValue({ id: 'x' });

      const res = await request(app)
        .put('/api/admin/banners/order')
        .set(bearer(admin.token))
        .send({ ids: [second.id, first.id] });

      expect(res.status).toBe(200);
      expect(db.banner!.update).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { id: second.id }, data: { sortOrder: 0 } }));
      expect(db.banner!.update).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { id: first.id }, data: { sortOrder: 1 } }));
    });

    it('returns 404 when reordering unknown banners', async () => {
      db.banner!.findMany!.mockResolvedValue([]);

      const res = await request(app).put('/api/admin/banners/order').set(bearer(admin.token)).send({ ids: [generateUuidV7()] });

      expect(res.status).toBe(404);
    });

    it('deletes a banner', async () => {
      const banner = bannerRow();
      db.banner!.findUnique!.mockResolvedValue(banner);
      db.banner!.delete!.mockResolvedValue({ id: banner.id });

      const res = await request(app).delete(`/api/admin/banners/${banner.id}`).set(bearer(admin.token));

      expect(res.status).toBe(200);
      expect(db.banner!.delete).toHaveBeenCalledWith(expect.objectContaining({ where: { id: banner.id } }));
    });

    it('requires the banner permission', async () => {
      db.adminPermission!.findFirst!.mockResolvedValue(null);

      const res = await request(app).get('/api/admin/banners').set(bearer(admin.token));

      expect(res.status).toBe(403);
    });
  });
});
