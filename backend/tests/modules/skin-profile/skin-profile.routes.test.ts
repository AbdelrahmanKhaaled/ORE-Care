import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

import { unansweredColumns } from '../../helpers/skin-answers.js';

interface OptionFixture {
  id: string;
  code: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  sortOrder: number;
  isActive: boolean;
}

interface ResponseFixture {
  id: string;
  userId: string;
  skinTypeId: string;
  ageRange: string;
  productPreference: string;
  submittedAt: Date;
  concernIds: string[];
  goalIds: string[];
  /** Stands in for a linked `AiAnalysisSession`. */
  analyzed?: boolean;
}

interface ProfileFixture {
  id: string;
  userId: string;
  currentResponseId: string;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

function createInMemorySkinProfilePrisma() {
  const users: Array<{ id: string; fullName: string; phoneE164: string; role: string; status: string; deletedAt: null }> =
    [];
  const skinTypes: OptionFixture[] = [];
  const concerns: OptionFixture[] = [];
  const goals: OptionFixture[] = [];
  const responses: ResponseFixture[] = [];
  const profiles: ProfileFixture[] = [];
  let clock = 0;
  const tick = () => new Date(Date.UTC(2026, 8, 28, 12, 0, 0) + clock++ * 1000);

  const project = (o: OptionFixture) => ({
    id: o.id,
    code: o.code,
    name: o.name,
    description: o.description,
    iconUrl: o.iconUrl,
  });
  const listActive = (rows: OptionFixture[], where: { id?: { in: string[] }; isActive?: boolean }) =>
    rows
      .filter((r) => (where.isActive === undefined || r.isActive === where.isActive))
      .filter((r) => !where.id || where.id.in.includes(r.id))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  const toProfileRecord = (profile: ProfileFixture) => {
    const response = responses.find((r) => r.id === profile.currentResponseId) as ResponseFixture;
    const skinType = skinTypes.find((s) => s.id === response.skinTypeId) as OptionFixture;
    return {
      id: profile.id,
      userId: profile.userId,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
      version: profile.version,
      user: { profile: null },
      currentResponse: {
        ...unansweredColumns(),
        aiAnalysisSession: response.analyzed ? { id: 'analysis' } : null,
        id: response.id,
        skinTypeId: response.skinTypeId,
        ageRange: response.ageRange,
        productPreference: response.productPreference,
        submittedAt: response.submittedAt,
        skinType: project(skinType),
        concerns: response.concernIds.map((id) => {
          const c = concerns.find((x) => x.id === id) as OptionFixture;
          return { skinConcern: { ...project(c), sortOrder: c.sortOrder } };
        }),
        goals: response.goalIds.map((id) => {
          const g = goals.find((x) => x.id === id) as OptionFixture;
          return { beautyGoal: { id: g.id, code: g.code, name: g.name, sortOrder: g.sortOrder } };
        }),
      },
    };
  };

  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => {
      const savedResponses = responses.map((r) => ({ ...r }));
      const savedProfiles = profiles.map((p) => ({ ...p }));
      try {
        return await callback(mockPrisma);
      } catch (error) {
        responses.splice(0, responses.length, ...savedResponses);
        profiles.splice(0, profiles.length, ...savedProfiles);
        throw error;
      }
    }),
    user: {
      findUnique: vi.fn(async ({ where }) => users.find((u) => u.id === where.id) ?? null),
    },
    skinType: {
      findMany: vi.fn(async ({ where }) => listActive(skinTypes, where).map(project)),
      findFirst: vi.fn(async ({ where }) => {
        const row = skinTypes.find((s) => s.id === where.id && s.isActive === where.isActive);
        return row ? { id: row.id } : null;
      }),
    },
    skinConcern: {
      findMany: vi.fn(async ({ where }) => listActive(concerns, where).map(project)),
    },
    beautyGoal: {
      findMany: vi.fn(async ({ where }) =>
        listActive(goals, where).map((g) => ({ id: g.id, code: g.code, name: g.name })),
      ),
    },
    skinQuestionnaireResponse: {
      create: vi.fn(async ({ data }) => {
        responses.push({
          id: data.id,
          userId: data.userId,
          skinTypeId: data.skinTypeId,
          ageRange: data.ageRange,
          productPreference: data.productPreference,
          submittedAt: tick(),
          concernIds: data.concerns.createMany.data.map((c: { skinConcernId: string }) => c.skinConcernId),
          goalIds: data.goals.createMany.data.map((g: { beautyGoalId: string }) => g.beautyGoalId),
        });
        return { id: data.id };
      }),
      updateMany: vi.fn(async () => ({ count: 0 })),
      deleteMany: vi.fn(async ({ where }) => {
        const keep = responses.filter((r) => r.userId !== where.userId || (where.aiAnalysisSession?.is === null && r.analyzed));
        const count = responses.length - keep.length;
        responses.splice(0, responses.length, ...keep);
        return { count };
      }),
    },
    questionnaireResponseAllergy: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    customerOwnedProduct: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    routine: { findMany: vi.fn(async () => []), deleteMany: vi.fn(async () => ({ count: 0 })) },
    recommendationEvent: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    userProfile: { findUnique: vi.fn(async () => null) },
    notification: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    skinProfile: {
      findUnique: vi.fn(async ({ where }) => {
        const profile = profiles.find((p) => p.userId === where.userId);
        return profile ? toProfileRecord(profile) : null;
      }),
      create: vi.fn(async ({ data }) => {
        if (profiles.some((p) => p.userId === data.userId)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        }
        const now = tick();
        profiles.push({ ...data, version: 1, createdAt: now, updatedAt: now });
        return { id: data.id };
      }),
      update: vi.fn(async ({ where, data }) => {
        const profile = profiles.find((p) => p.userId === where.userId);
        if (!profile) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        const { version, ...columns } = data;
        Object.assign(profile, columns, { updatedAt: tick(), version: profile.version + (version?.increment ?? 0) });
        return { id: profile.id };
      }),
      delete: vi.fn(async ({ where }) => {
        const index = profiles.findIndex((p) => p.userId === where.userId);
        if (index === -1) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        const [removed] = profiles.splice(index, 1);
        return { id: removed?.id };
      }),
    },
    fixtures: { users, skinTypes, concerns, goals, responses, profiles },
  };

  return mockPrisma;
}

type MockPrisma = ReturnType<typeof createInMemorySkinProfilePrisma>;

function seedOption(rows: OptionFixture[], code: string, sortOrder: number, isActive = true) {
  const id = generateUuidV7();
  rows.push({
    id,
    code,
    name: code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, ' '),
    description: `${code} description`,
    iconUrl: null,
    sortOrder,
    isActive,
  });
  return id;
}

function seedUser(db: MockPrisma, name: string) {
  const id = generateUuidV7();
  const phoneE164 = `+2010${Math.floor(10000000 + Math.random() * 89999999)}`;
  db.fixtures.users.push({ id, fullName: name, phoneE164, role: 'CUSTOMER', status: 'ACTIVE', deletedAt: null });
  return { id, token: generateAccessToken({ userId: id, phoneE164, email: null, role: 'CUSTOMER' }) };
}

describe('Skin Profile Module Integration Tests', () => {
  let app: Express;
  let db: MockPrisma;
  let userA: { id: string; token: string };
  let userB: { id: string; token: string };
  const ids = {} as {
    oily: string;
    dry: string;
    inactiveType: string;
    acne: string;
    pores: string;
    redness: string;
    inactiveConcern: string;
    glow: string;
    hydration: string;
    antiAging: string;
    inactiveGoal: string;
  };

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const validBody = () => ({
    skinTypeId: ids.oily,
    concernIds: [ids.acne, ids.pores],
    beautyGoalIds: [ids.glow],
    ageRange: 'AGE_25_35',
    productPreference: 'NATURAL',
  });
  const createProfile = (token: string, body: Record<string, unknown> = validBody()) =>
    request(app).post('/api/skin-profile').set(auth(token)).send(body);
  const updateProfile = (token: string, body: Record<string, unknown>) =>
    request(app).patch('/api/skin-profile').set(auth(token)).send(body);

  beforeEach(() => {
    db = createInMemorySkinProfilePrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient });
    userA = seedUser(db, 'User A');
    userB = seedUser(db, 'User B');

    ids.dry = seedOption(db.fixtures.skinTypes, 'DRY', 2);
    ids.oily = seedOption(db.fixtures.skinTypes, 'OILY', 1);
    ids.inactiveType = seedOption(db.fixtures.skinTypes, 'LEGACY', 0, false);

    ids.pores = seedOption(db.fixtures.concerns, 'PORES', 2);
    ids.acne = seedOption(db.fixtures.concerns, 'ACNE', 1);
    ids.redness = seedOption(db.fixtures.concerns, 'REDNESS', 3);
    ids.inactiveConcern = seedOption(db.fixtures.concerns, 'OLD_CONCERN', 0, false);

    ids.glow = seedOption(db.fixtures.goals, 'GLOW', 1);
    ids.hydration = seedOption(db.fixtures.goals, 'HYDRATION', 2);
    ids.antiAging = seedOption(db.fixtures.goals, 'ANTI_AGING', 3);
    ids.inactiveGoal = seedOption(db.fixtures.goals, 'OLD_GOAL', 0, false);
  });

  // ===========================================================================
  // 1. MASTER DATA (public)
  // ===========================================================================
  describe('Master data', () => {
    it('returns active skin types ordered by sort order without authentication', async () => {
      const res = await request(app).get('/api/skin-profile/skin-types');

      expect(res.status).toBe(200);
      expect(res.body.data.map((s: { code: string }) => s.code)).toEqual(['OILY', 'DRY']);
      expect(res.body.data[0]).toEqual({
        id: ids.oily,
        code: 'OILY',
        name: 'Oily',
        description: 'OILY description',
        iconUrl: null,
      });
    });

    it('returns active skin concerns only', async () => {
      const res = await request(app).get('/api/skin-profile/concerns');

      expect(res.status).toBe(200);
      expect(res.body.data.map((c: { code: string }) => c.code)).toEqual(['ACNE', 'PORES', 'REDNESS']);
    });

    it('returns active beauty goals only', async () => {
      const res = await request(app).get('/api/skin-profile/goals');

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([
        { id: ids.glow, code: 'GLOW', name: 'Glow' },
        { id: ids.hydration, code: 'HYDRATION', name: 'Hydration' },
        { id: ids.antiAging, code: 'ANTI_AGING', name: 'Anti aging' },
      ]);
    });

    it('is also reachable under the configured API prefix', async () => {
      const res = await request(app).get(`${env.API_PREFIX}/skin-profile/goals`);

      expect(res.status).toBe(200);
    });
  });

  // ===========================================================================
  // 2. PROFILE
  // ===========================================================================
  describe('Profile', () => {
    it('returns an empty profile state when none exists', async () => {
      const res = await request(app).get('/api/skin-profile').set(auth(userA.token));

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        exists: false,
        skinType: null,
        concerns: [],
        goals: [],
        questionnaire: null,
        createdAt: null,
        updatedAt: null,
      });
    });

    it('creates a profile with skin type, concerns, goals and questionnaire answers', async () => {
      const res = await createProfile(userA.token);

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        exists: true,
        skinType: { id: ids.oily, code: 'OILY' },
        questionnaire: { ageRange: 'AGE_25_35', productPreference: 'NATURAL', submittedAt: expect.any(String) },
      });
      expect(res.body.data.concerns.map((c: { code: string }) => c.code)).toEqual(['ACNE', 'PORES']);
      expect(res.body.data.goals.map((g: { code: string }) => g.code)).toEqual(['GLOW']);
      expect(db.fixtures.profiles).toHaveLength(1);
      expect(db.fixtures.responses).toHaveLength(1);

      const getRes = await request(app).get('/api/skin-profile').set(auth(userA.token));
      expect(getRes.body.data).toEqual(res.body.data);
    });

    it('allows empty concern and goal selections', async () => {
      const res = await createProfile(userA.token, { ...validBody(), concernIds: [], beautyGoalIds: [] });

      expect(res.status).toBe(201);
      expect(res.body.data.concerns).toEqual([]);
      expect(res.body.data.goals).toEqual([]);
    });

    it('rejects creating a second profile with 409', async () => {
      await createProfile(userA.token);
      const res = await createProfile(userA.token);

      expect(res.status).toBe(409);
      expect(db.fixtures.profiles).toHaveLength(1);
    });

    it('updates the skin type and questionnaire answers, keeping omitted selections', async () => {
      await createProfile(userA.token);

      const res = await updateProfile(userA.token, { skinTypeId: ids.dry, ageRange: 'AGE_35_PLUS' });

      expect(res.status).toBe(200);
      expect(res.body.data.skinType.code).toBe('DRY');
      expect(res.body.data.questionnaire.ageRange).toBe('AGE_35_PLUS');
      expect(res.body.data.questionnaire.productPreference).toBe('NATURAL');
      expect(res.body.data.concerns.map((c: { code: string }) => c.code)).toEqual(['ACNE', 'PORES']);
      expect(res.body.data.goals.map((g: { code: string }) => g.code)).toEqual(['GLOW']);
    });

    it('replaces concerns on update', async () => {
      await createProfile(userA.token);

      const res = await updateProfile(userA.token, { concernIds: [ids.redness] });

      expect(res.status).toBe(200);
      expect(res.body.data.concerns.map((c: { code: string }) => c.code)).toEqual(['REDNESS']);
    });

    it('replaces goals on update', async () => {
      await createProfile(userA.token);

      const res = await updateProfile(userA.token, { beautyGoalIds: [ids.hydration, ids.antiAging] });

      expect(res.status).toBe(200);
      expect(res.body.data.goals.map((g: { code: string }) => g.code)).toEqual(['HYDRATION', 'ANTI_AGING']);
    });

    it('keeps previous questionnaire responses as history and points the profile to the new one', async () => {
      await createProfile(userA.token);
      const firstResponseId = db.fixtures.profiles[0]?.currentResponseId;

      await updateProfile(userA.token, { concernIds: [ids.redness] });

      expect(db.fixtures.responses).toHaveLength(2);
      expect(db.fixtures.profiles[0]?.currentResponseId).not.toBe(firstResponseId);
      expect(db.fixtures.responses.find((r) => r.id === firstResponseId)?.concernIds).toEqual([ids.acne, ids.pores]);
      expect(db.$transaction).toHaveBeenCalledTimes(2);
    });

    it('returns 404 when updating before creating a profile', async () => {
      const res = await updateProfile(userA.token, { skinTypeId: ids.dry });

      expect(res.status).toBe(404);
    });

    it('deletes the profile and its questionnaire history so the user can start over', async () => {
      await createProfile(userA.token);
      await updateProfile(userA.token, { concernIds: [ids.redness] });
      await createProfile(userB.token);

      const res = await request(app).delete('/api/skin-profile').set(auth(userA.token));

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ message: 'Skin profile deleted successfully' });
      expect(db.fixtures.profiles.map((p) => p.userId)).toEqual([userB.id]);
      expect(db.fixtures.responses.map((r) => r.userId)).toEqual([userB.id]);
      const getRes = await request(app).get('/api/skin-profile').set(auth(userA.token));
      expect(getRes.body.data.exists).toBe(false);
      expect((await createProfile(userA.token)).status).toBe(201);
    });

    it('keeps answers an AI analysis was run on when deleting', async () => {
      await createProfile(userA.token);
      const analyzedId = db.fixtures.profiles[0]?.currentResponseId;
      const analyzed = db.fixtures.responses.find((r) => r.id === analyzedId);
      if (analyzed) analyzed.analyzed = true;
      await updateProfile(userA.token, { ageRange: 'AGE_18_25' });

      const res = await request(app).delete('/api/skin-profile').set(auth(userA.token));

      expect(res.status).toBe(200);
      expect(db.fixtures.responses.map((r) => r.id)).toEqual([analyzedId]);
    });

    it('returns 404 when deleting a profile that does not exist', async () => {
      const res = await request(app).delete('/api/skin-profile').set(auth(userA.token));

      expect(res.status).toBe(404);
      expect(db.skinProfile.delete).not.toHaveBeenCalled();
    });

    it('rolls back the new response when updating the profile fails', async () => {
      await createProfile(userA.token);
      db.skinProfile.update.mockRejectedValueOnce(new Error('DB write failed'));

      const res = await updateProfile(userA.token, { concernIds: [ids.redness] });

      expect(res.status).toBe(500);
      expect(db.fixtures.responses).toHaveLength(1);
      const getRes = await request(app).get('/api/skin-profile').set(auth(userA.token));
      expect(getRes.body.data.concerns.map((c: { code: string }) => c.code)).toEqual(['ACNE', 'PORES']);
    });
  });

  // ===========================================================================
  // 3. VALIDATION
  // ===========================================================================
  describe('Validation', () => {
    it.each<[string, Record<string, unknown>]>([
      ['invalid skin type UUID', { skinTypeId: 'not-a-uuid' }],
      ['invalid concern UUID', { concernIds: ['bad-id'] }],
      ['concernIds not an array', { concernIds: 'x' }],
      ['invalid age range', { ageRange: 'AGE_10_15' }],
      ['invalid product preference', { productPreference: 'CHEAP' }],
    ])('rejects %s with 422', async (_label, override) => {
      const res = await createProfile(userA.token, { ...validBody(), ...override });

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it.each(['skinTypeId', 'concernIds', 'beautyGoalIds', 'ageRange', 'productPreference'])(
      'rejects create without %s with 422',
      async (field) => {
        const body: Record<string, unknown> = validBody();
        delete body[field];

        const res = await createProfile(userA.token, body);

        expect(res.status).toBe(422);
      },
    );

    it('rejects an empty update payload with 422', async () => {
      await createProfile(userA.token);
      const res = await updateProfile(userA.token, {});

      expect(res.status).toBe(422);
    });

    it('rejects duplicate ids with 422', async () => {
      const concernDupes = await createProfile(userA.token, { ...validBody(), concernIds: [ids.acne, ids.acne] });
      const goalDupes = await createProfile(userA.token, { ...validBody(), beautyGoalIds: [ids.glow, ids.glow] });

      expect(concernDupes.status).toBe(422);
      expect(goalDupes.status).toBe(422);
      expect(db.fixtures.profiles).toHaveLength(0);
    });

    it('rejects more than 10 selections with 422', async () => {
      const tooMany = Array.from({ length: 11 }, () => generateUuidV7());
      const res = await createProfile(userA.token, { ...validBody(), concernIds: tooMany });

      expect(res.status).toBe(422);
    });

    it('rejects non-existing or inactive references with 400', async () => {
      const unknownId = generateUuidV7();
      const cases = [
        { skinTypeId: unknownId },
        { skinTypeId: ids.inactiveType },
        { concernIds: [ids.acne, unknownId] },
        { concernIds: [ids.inactiveConcern] },
        { beautyGoalIds: [unknownId] },
        { beautyGoalIds: [ids.inactiveGoal] },
      ];

      for (const override of cases) {
        const res = await createProfile(userA.token, { ...validBody(), ...override });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('BAD_REQUEST');
      }
      expect(db.fixtures.profiles).toHaveLength(0);
      expect(db.fixtures.responses).toHaveLength(0);
    });

    it('reports which referenced ids are invalid', async () => {
      const unknownId = generateUuidV7();
      const res = await createProfile(userA.token, { ...validBody(), concernIds: [ids.acne, unknownId] });

      expect(res.body.error.details).toEqual({ invalidIds: [unknownId] });
    });

    it('rejects non-existing references on update without changing the profile', async () => {
      await createProfile(userA.token);

      const res = await updateProfile(userA.token, { beautyGoalIds: [generateUuidV7()] });

      expect(res.status).toBe(400);
      expect(db.fixtures.responses).toHaveLength(1);
    });
  });

  // ===========================================================================
  // 4. SECURITY
  // ===========================================================================
  describe('Security', () => {
    it('rejects profile routes without authentication with 401', async () => {
      const responses = await Promise.all([
        request(app).get('/api/skin-profile'),
        request(app).post('/api/skin-profile').send(validBody()),
        request(app).patch('/api/skin-profile').send({ skinTypeId: ids.dry }),
        request(app).delete('/api/skin-profile'),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('UNAUTHORIZED');
      }
      expect(db.fixtures.profiles).toHaveLength(0);
    });

    it('rejects an invalid token with 401', async () => {
      const res = await request(app).get('/api/skin-profile').set('Authorization', 'Bearer invalid.token.value');

      expect(res.status).toBe(401);
    });

    it("users only see and modify their own profile", async () => {
      await createProfile(userA.token);

      const viewB = await request(app).get('/api/skin-profile').set(auth(userB.token));
      expect(viewB.body.data.exists).toBe(false);

      const updateB = await updateProfile(userB.token, { skinTypeId: ids.dry });
      expect(updateB.status).toBe(404);

      await createProfile(userB.token, { ...validBody(), skinTypeId: ids.dry });
      const viewA = await request(app).get('/api/skin-profile').set(auth(userA.token));
      expect(viewA.body.data.skinType.code).toBe('OILY');
      expect(db.fixtures.profiles.map((p) => p.userId).sort()).toEqual([userA.id, userB.id].sort());
    });

    it('does not expose internal identifiers', async () => {
      const res = await createProfile(userA.token);

      expect(res.body.data.userId).toBeUndefined();
      expect(res.body.data.id).toBeUndefined();
      expect(res.body.data.currentResponseId).toBeUndefined();
      expect(res.body.data.latestSessionId).toBeUndefined();
      expect(res.body.data.concerns[0].sortOrder).toBeUndefined();
    });
  });
});
