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

interface LabelFixture {
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

interface ResponseFixture {
  id: string;
  userId: string;
  skinTypeId: string;
  ageRange: string;
  productPreference: string;
  concernIds: string[];
  goalIds: string[];
}

interface SessionFixture {
  id: string;
  userId: string;
  questionnaireResponseId: string;
  status: string;
  provider: string;
  modelVersion: string | null;
  headlineGoal: string | null;
  reportSummary: string | null;
  rawOutput: unknown;
  errorMessage: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
}

interface MetricFixture {
  sessionId: string;
  metric: string;
  score: number;
}

interface ProfileFixture {
  id: string;
  userId: string;
  currentResponseId: string;
  latestSessionId: string | null;
}

function createInMemorySkinAnalysisPrisma() {
  const users: Array<{ id: string; fullName: string; phoneE164: string; role: string; status: string; deletedAt: null }> =
    [];
  const skinTypes: LabelFixture[] = [];
  const concerns: Array<LabelFixture & { canonical?: LabelFixture }> = [];
  const goals: LabelFixture[] = [];
  const responses: ResponseFixture[] = [];
  const profiles: ProfileFixture[] = [];
  const sessions: SessionFixture[] = [];
  const metrics: MetricFixture[] = [];
  let clock = 0;
  const tick = () => new Date(Date.UTC(2026, 8, 28, 12, 0, 0) + clock++ * 1000);

  const listActive = (rows: LabelFixture[], where: { isActive?: boolean }) =>
    rows
      .filter((r) => where.isActive === undefined || r.isActive === where.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map(({ id, code, name }) => ({ id, code, name }));

  const snapshot = () => ({
    responses: responses.map((r) => ({ ...r })),
    profiles: profiles.map((p) => ({ ...p })),
    sessions: sessions.map((s) => ({ ...s })),
    metrics: metrics.map((m) => ({ ...m })),
  });
  const restore = (saved: ReturnType<typeof snapshot>) => {
    responses.splice(0, responses.length, ...saved.responses);
    profiles.splice(0, profiles.length, ...saved.profiles);
    sessions.splice(0, sessions.length, ...saved.sessions);
    metrics.splice(0, metrics.length, ...saved.metrics);
  };

  const removeSession = (id: string) => {
    sessions.splice(
      sessions.findIndex((s) => s.id === id),
      1,
    );
    metrics.splice(0, metrics.length, ...metrics.filter((m) => m.sessionId !== id));
    for (const profile of profiles) {
      if (profile.latestSessionId === id) profile.latestSessionId = null;
    }
  };

  const toSummary = (s: SessionFixture) => ({
    id: s.id,
    status: s.status,
    rawOutput: s.rawOutput,
    createdAt: s.createdAt,
  });

  /** The customer's answers with their labels, as the repository selects them. */
  const declaredAnswers = (response: ResponseFixture) => ({
    ...unansweredColumns(),
    skinTypeId: response.skinTypeId,
    ageRange: response.ageRange,
    productPreference: response.productPreference,
    skinType: skinTypes.find((t) => t.id === response.skinTypeId),
    concerns: response.concernIds.map((id) => ({ skinConcernId: id, skinConcern: concerns.find((c) => c.id === id) })),
    goals: response.goalIds.map((id) => ({ beautyGoalId: id, beautyGoal: goals.find((g) => g.id === id) })),
  });

  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => {
      const saved = snapshot();
      try {
        return await callback(mockPrisma);
      } catch (error) {
        restore(saved);
        throw error;
      }
    }),
    user: {
      findUnique: vi.fn(async ({ where }) => users.find((u) => u.id === where.id) ?? null),
    },
    skinType: {
      findMany: vi.fn(async ({ where }) => listActive(skinTypes, where)),
    },
    skinConcern: {
      findMany: vi.fn(async ({ where }) => listActive(concerns, where)),
    },
    skinProfile: {
      findUnique: vi.fn(async ({ where }) => {
        const profile = profiles.find((p) => p.userId === where.userId);
        if (!profile) return null;
        const response = responses.find((r) => r.id === profile.currentResponseId) as ResponseFixture;
        const linked = sessions.find((s) => s.questionnaireResponseId === response.id);
        return {
          user: { profile: null },
          currentResponse: {
            id: response.id,
            ...declaredAnswers(response),
            aiAnalysisSession: linked ? { id: linked.id } : null,
          },
        };
      }),
      update: vi.fn(async ({ where, data }) => {
        const profile = profiles.find((p) => p.userId === where.userId);
        if (!profile) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        Object.assign(profile, data);
        return { id: profile.id };
      }),
    },
    skinQuestionnaireResponse: {
      create: vi.fn(async ({ data }) => {
        responses.push({
          id: data.id,
          userId: data.userId,
          skinTypeId: data.skinTypeId,
          ageRange: data.ageRange,
          productPreference: data.productPreference,
          concernIds: data.concerns.createMany.data.map((c: { skinConcernId: string }) => c.skinConcernId),
          goalIds: data.goals.createMany.data.map((g: { beautyGoalId: string }) => g.beautyGoalId),
        });
        return { id: data.id };
      }),
      delete: vi.fn(async ({ where }) => {
        const index = responses.findIndex((r) => r.id === where.id);
        if (index === -1) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        responses.splice(index, 1);
        // Cascades to the linked analysis session and its metrics.
        const session = sessions.find((s) => s.questionnaireResponseId === where.id);
        if (session) removeSession(session.id);
        return { id: where.id };
      }),
    },
    aiAnalysisSession: {
      delete: vi.fn(async ({ where }) => {
        if (!sessions.some((s) => s.id === where.id)) {
          throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        }
        removeSession(where.id);
        return { id: where.id };
      }),
      create: vi.fn(async ({ data }) => {
        if (sessions.some((s) => s.questionnaireResponseId === data.questionnaireResponseId)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        }
        sessions.push({
          headlineGoal: null,
          reportSummary: null,
          errorMessage: null,
          completedAt: null,
          ...data,
          createdAt: tick(),
        });
        return { id: data.id };
      }),
      update: vi.fn(async ({ where, data }) => {
        const session = sessions.find((s) => s.id === where.id);
        if (!session) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        Object.assign(session, data);
        return { id: session.id };
      }),
      findMany: vi.fn(async ({ where, skip, take }) =>
        sessions
          .filter((s) => s.userId === where.userId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
          .slice(skip, skip + take)
          .map(toSummary),
      ),
      count: vi.fn(async ({ where }) => sessions.filter((s) => s.userId === where.userId).length),
      findUnique: vi.fn(async ({ where }) => {
        const s = sessions.find((x) => x.id === where.id);
        if (!s) return null;
        return {
          ...toSummary(s),
          userId: s.userId,
          provider: s.provider,
          questionnaireResponseId: s.questionnaireResponseId,
          questionnaireResponse: declaredAnswers(responses.find((r) => r.id === s.questionnaireResponseId) as ResponseFixture),
          headlineGoal: s.headlineGoal,
          reportSummary: s.reportSummary,
          startedAt: s.startedAt,
          completedAt: s.completedAt,
          metrics: metrics.filter((m) => m.sessionId === s.id).map(({ metric, score }) => ({ metric, score })),
        };
      }),
    },
    aiAnalysisMetric: {
      createMany: vi.fn(async ({ data }) => {
        metrics.push(...data);
        return { count: data.length };
      }),
    },
    fixtures: { users, skinTypes, concerns, goals, responses, profiles, sessions, metrics },
  };

  return mockPrisma;
}

type MockPrisma = ReturnType<typeof createInMemorySkinAnalysisPrisma>;

function seedLabel(rows: LabelFixture[], code: string, sortOrder: number, isActive = true) {
  const id = generateUuidV7();
  rows.push({ id, code, name: code.charAt(0) + code.slice(1).toLowerCase(), sortOrder, isActive });
  return id;
}

function seedUser(db: MockPrisma, name: string) {
  const id = generateUuidV7();
  const phoneE164 = `+2010${Math.floor(10000000 + Math.random() * 89999999)}`;
  db.fixtures.users.push({ id, fullName: name, phoneE164, role: 'CUSTOMER', status: 'ACTIVE', deletedAt: null });
  return { id, token: generateAccessToken({ userId: id, phoneE164, email: null, role: 'CUSTOMER' }) };
}

function seedProfile(db: MockPrisma, userId: string, skinTypeId: string, concernIds: string[]) {
  const responseId = generateUuidV7();
  db.fixtures.responses.push({
    id: responseId,
    userId,
    skinTypeId,
    ageRange: 'AGE_25_35',
    productPreference: 'NATURAL',
    concernIds,
    goalIds: [],
  });
  db.fixtures.profiles.push({ id: generateUuidV7(), userId, currentResponseId: responseId, latestSessionId: null });
  return responseId;
}

const IMAGE_URL = 'https://cdn.orecare.test/uploads/selfie-001.jpg';

describe('Skin Analysis Module Integration Tests', () => {
  let app: Express;
  let db: MockPrisma;
  let userA: { id: string; token: string };
  let userB: { id: string; token: string };
  let activeTypeIds: string[];
  let activeConcernIds: string[];

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const startAnalysis = (token: string, body: Record<string, unknown> = { imageUrl: IMAGE_URL }) =>
    request(app).post('/api/skin-analysis').set(auth(token)).send(body);

  beforeEach(() => {
    db = createInMemorySkinAnalysisPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient });
    userA = seedUser(db, 'User A');
    userB = seedUser(db, 'User B');

    activeTypeIds = [
      seedLabel(db.fixtures.skinTypes, 'OILY', 1),
      seedLabel(db.fixtures.skinTypes, 'DRY', 2),
      seedLabel(db.fixtures.skinTypes, 'COMBINATION', 3),
    ];
    seedLabel(db.fixtures.skinTypes, 'LEGACY', 0, false);
    activeConcernIds = [
      seedLabel(db.fixtures.concerns, 'ACNE', 1),
      seedLabel(db.fixtures.concerns, 'PORES', 2),
      seedLabel(db.fixtures.concerns, 'REDNESS', 3),
      seedLabel(db.fixtures.concerns, 'DULLNESS', 4),
    ];
    seedLabel(db.fixtures.concerns, 'OLD', 0, false);

    seedProfile(db, userA.id, activeTypeIds[0] as string, [activeConcernIds[0] as string]);
    seedProfile(db, userB.id, activeTypeIds[1] as string, []);
  });

  // ===========================================================================
  // 1. CREATE ANALYSIS
  // ===========================================================================
  describe('Create analysis', () => {
    it('creates a completed analysis linked to the current user', async () => {
      const res = await startAnalysis(userA.token);

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        id: expect.any(String),
        imageUrl: IMAGE_URL,
        status: 'COMPLETED',
        createdAt: expect.any(String),
        startedAt: expect.any(String),
        completedAt: expect.any(String),
      });

      expect(db.fixtures.sessions).toHaveLength(1);
      const session = db.fixtures.sessions[0] as SessionFixture;
      expect(session.id).toBe(res.body.data.id);
      expect(session.userId).toBe(userA.id);
      expect(session.provider).toBe('questionnaire');
    });

    it('runs on the skin questionnaire alone when no image URL is given', async () => {
      const res = await startAnalysis(userA.token, {});

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ imageUrl: null, status: 'COMPLETED' });
      expect(res.body.data.result.skinType.id).toEqual(expect.any(String));
      expect(db.fixtures.sessions[0]?.rawOutput).toMatchObject({ imageUrl: null });

      const details = await request(app).get(`/api/skin-analysis/${res.body.data.id}`).set(auth(userA.token));
      expect(details.body.data).toEqual(res.body.data);

      const history = await request(app).get('/api/skin-analysis').set(auth(userA.token));
      expect(history.body.data.items[0]).toMatchObject({ id: res.body.data.id, imageUrl: null });
    });

    it('gives the same questionnaire-only result while the answers stay the same', async () => {
      const first = await startAnalysis(userA.token, {});
      const second = await startAnalysis(userA.token, {});

      expect(second.body.data.result).toEqual(first.body.data.result);
    });

    it('saves the image URL on the session', async () => {
      await startAnalysis(userA.token, { imageUrl: `  ${IMAGE_URL}  ` });

      expect(db.fixtures.sessions[0]?.rawOutput).toMatchObject({ imageUrl: IMAGE_URL });
    });

    it('returns the declared answers and no scores, and stores nothing that was not declared', async () => {
      const res = await startAnalysis(userA.token);
      const result = res.body.data.result;

      expect(result.skinType).toEqual({ id: activeTypeIds[0], code: 'OILY', name: 'Oily' });
      expect(result.concerns).toEqual([{ id: activeConcernIds[0], code: 'ACNE', name: 'Acne' }]);
      expect(result.confidenceScore).toBeNull();
      expect(result.metrics).toEqual([]);
      expect(result.headlineGoal).toBeNull();
      expect(result.summary).toBe('Based on your answers: oily with concerns about acne.');
      expect(result.recommendations).toEqual([]);
      expect(result.assessment).toMatchObject({
        method: 'QUESTIONNAIRE',
        provenance: 'EARLIER_FORM',
        completion: { status: 'INCOMPLETE', missing: ['sensitivity', 'allergies'] },
        allergies: { status: 'NOT_ANSWERED', ingredients: [], hasUnlisted: false },
      });

      const session = db.fixtures.sessions[0] as SessionFixture;
      expect(session.rawOutput).toEqual({ imageUrl: IMAGE_URL });
      expect(session.headlineGoal).toBeNull();
      expect(session.reportSummary).toBeNull();
      expect(db.fixtures.metrics).toHaveLength(0);
      expect(db.fixtures.profiles.find((p) => p.userId === userA.id)?.latestSessionId).toBe(session.id);
    });

    it('gives identical answers an identical result for any customer, image, request and random source', async () => {
      const response = db.fixtures.responses.find((r) => r.userId === userB.id)!;
      Object.assign(response, { skinTypeId: activeTypeIds[0], concernIds: [activeConcernIds[0]] });
      const results = new Set<string>();
      const random = vi.spyOn(Math, 'random');
      for (let i = 0; i < 6; i++) {
        random.mockReturnValue(i / 6);
        for (const { token } of [userA, userB]) {
          const res = await request(app)
            .post('/api/skin-analysis')
            .set({ ...auth(token), 'x-request-id': `request-${i}` })
            .send(i === 0 ? {} : { imageUrl: `https://cdn.orecare.test/${i}/${token.length}.jpg` });
          results.add(JSON.stringify(res.body.data.result));
        }
      }
      random.mockRestore();
      expect(results.size).toBe(1);
    });

    it('reports the declared answers whatever image is sent', async () => {
      const urls = Array.from({ length: 8 }, (_, i) => `https://cdn.orecare.test/uploads/any-${i}.jpg`);
      for (const imageUrl of urls) {
        const { result } = (await startAnalysis(userA.token, { imageUrl })).body.data;
        expect(result.skinType.code).toBe('OILY');
        expect(result.concerns.map((c: { code: string }) => c.code)).toEqual(['ACNE']);
      }
    });

    it('uses the first declared goal as the headline and shows a merged concern once, as its canonical option', async () => {
      const goalId = seedLabel(db.fixtures.goals, 'HYDRATION', 1);
      const aliasId = seedLabel(db.fixtures.concerns, 'BLEMISHES', 9);
      const acne = db.fixtures.concerns.find((c) => c.code === 'ACNE')!;
      Object.assign(db.fixtures.concerns.find((c) => c.id === aliasId)!, {
        canonical: { id: acne.id, code: acne.code, name: acne.name },
      });
      const response = db.fixtures.responses.find((r) => r.userId === userA.id)!;
      response.goalIds = [goalId];
      response.concernIds = [aliasId, acne.id];

      const { result } = (await startAnalysis(userA.token)).body.data;

      expect(result.headlineGoal).toBe('Hydration');
      expect(result.concerns).toEqual([{ id: acne.id, code: 'ACNE', name: 'Acne' }]);
      expect(response.concernIds).toEqual([aliasId, acne.id]);
    });

    it('never shows the made-up values stored by older mock sessions, and leaves the rows alone', async () => {
      const created = await startAnalysis(userA.token);
      const session = db.fixtures.sessions[0] as SessionFixture;
      session.provider = 'mock';
      db.fixtures.metrics.push({ sessionId: session.id, metric: 'HYDRATION', score: 83 });
      const fabricated = { id: activeTypeIds[1], code: 'DRY', name: 'Dry' };
      session.rawOutput = {
        imageUrl: IMAGE_URL,
        result: { skinType: fabricated, concerns: [{ id: activeConcernIds[2], code: 'REDNESS', name: 'Redness' }], confidenceScore: 0.9 },
      };
      session.reportSummary = 'Your skin appears dry with signs of redness.';
      session.headlineGoal = 'Calm sensitivity';

      const res = await request(app).get(`/api/skin-analysis/${created.body.data.id}`).set(auth(userA.token));

      expect(res.body.data.result).toMatchObject({
        skinType: { code: 'OILY' },
        concerns: [{ code: 'ACNE' }],
        headlineGoal: null,
        summary: 'Based on your answers: oily with concerns about acne.',
        confidenceScore: null,
        metrics: [],
      });
      expect(session.rawOutput).toMatchObject({ result: { confidenceScore: 0.9 } });
      expect(db.fixtures.metrics).toHaveLength(1);
      expect(JSON.stringify(res.body)).not.toMatch(/redness|appears|signs of|Calm sensitivity/i);
    });

    it('links the first analysis to the current questionnaire and snapshots it for later analyses', async () => {
      const currentResponseId = db.fixtures.profiles.find((p) => p.userId === userA.id)?.currentResponseId;
      const responsesBefore = db.fixtures.responses.length;

      await startAnalysis(userA.token);
      await startAnalysis(userA.token, { imageUrl: 'https://cdn.orecare.test/uploads/selfie-002.jpg' });

      const [first, second] = db.fixtures.sessions as [SessionFixture, SessionFixture];
      expect(first.questionnaireResponseId).toBe(currentResponseId);
      expect(second.questionnaireResponseId).not.toBe(currentResponseId);
      expect(db.fixtures.responses).toHaveLength(responsesBefore + 1);
      const copy = db.fixtures.responses.find((r) => r.id === second.questionnaireResponseId);
      expect(copy).toMatchObject({ userId: userA.id, skinTypeId: activeTypeIds[0], concernIds: [activeConcernIds[0]] });
    });

    it('requires a skin profile before starting an analysis', async () => {
      db.fixtures.profiles.splice(0, db.fixtures.profiles.length);

      const res = await startAnalysis(userA.token);

      expect(res.status).toBe(400);
      expect(db.fixtures.sessions).toHaveLength(0);
    });

    it('stores nothing when saving fails', async () => {
      db.skinProfile.update.mockRejectedValueOnce(new Error('DB write failed'));

      const res = await startAnalysis(userA.token);

      expect(res.status).toBe(500);
      expect(db.fixtures.sessions).toHaveLength(0);
      expect(db.fixtures.profiles.find((p) => p.userId === userA.id)?.latestSessionId).toBeNull();
    });

    it('shows an older failed session without a result', async () => {
      const created = await startAnalysis(userA.token);
      (db.fixtures.sessions[0] as SessionFixture).status = 'FAILED';

      const res = await request(app).get(`/api/skin-analysis/${created.body.data.id}`).set(auth(userA.token));

      expect(res.body.data).toMatchObject({ status: 'FAILED', result: null });
    });
  });

  // ===========================================================================
  // 2. HISTORY & DETAILS
  // ===========================================================================
  describe('History', () => {
    it('returns the user analyses newest first with summary fields only', async () => {
      const first = await startAnalysis(userA.token);
      const second = await startAnalysis(userA.token, { imageUrl: 'https://cdn.orecare.test/uploads/selfie-002.jpg' });

      const res = await request(app).get('/api/skin-analysis').set(auth(userA.token));

      expect(res.status).toBe(200);
      expect(res.body.data.items.map((i: { id: string }) => i.id)).toEqual([second.body.data.id, first.body.data.id]);
      expect(Object.keys(res.body.data.items[0]).sort()).toEqual(['createdAt', 'id', 'imageUrl', 'status']);
      expect(res.body.data.items[1]).toMatchObject({ imageUrl: IMAGE_URL, status: 'COMPLETED' });
      expect(res.body.data.pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });
    });

    it('paginates', async () => {
      for (let i = 0; i < 3; i++) {
        await startAnalysis(userA.token, { imageUrl: `https://cdn.orecare.test/p-${i}.jpg` });
      }

      const res = await request(app).get('/api/skin-analysis?page=2&limit=2').set(auth(userA.token));

      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
    });

    it('returns an empty list when the user has no analyses', async () => {
      const res = await request(app).get('/api/skin-analysis').set(auth(userA.token));

      expect(res.status).toBe(200);
      expect(res.body.data.items).toEqual([]);
    });

    it('rejects invalid pagination with 422', async () => {
      const res = await request(app).get('/api/skin-analysis?limit=500').set(auth(userA.token));

      expect(res.status).toBe(422);
    });
  });

  describe('Details', () => {
    it('returns session and result data to the owner', async () => {
      const created = await startAnalysis(userA.token);

      const res = await request(app).get(`/api/skin-analysis/${created.body.data.id}`).set(auth(userA.token));

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual(created.body.data);
      expect(res.body.data.result.skinType.id).toBeDefined();
      expect(res.body.data.result.confidenceScore).toBeNull();
    });

    it('is reachable under the configured API prefix', async () => {
      const created = await startAnalysis(userA.token);

      const res = await request(app)
        .get(`${env.API_PREFIX}/skin-analysis/${created.body.data.id}`)
        .set(auth(userA.token));

      expect(res.status).toBe(200);
    });

    it('returns 404 for a non-existing analysis', async () => {
      const res = await request(app).get(`/api/skin-analysis/${generateUuidV7()}`).set(auth(userA.token));

      expect(res.status).toBe(404);
    });

    it('does not expose internal fields', async () => {
      const created = await startAnalysis(userA.token);
      const res = await request(app).get(`/api/skin-analysis/${created.body.data.id}`).set(auth(userA.token));

      for (const field of ['userId', 'provider', 'modelVersion', 'rawOutput', 'errorMessage', 'questionnaireResponseId']) {
        expect(res.body.data[field]).toBeUndefined();
      }
    });
  });

  describe('Delete', () => {
    const remove = (token: string, id: string) =>
      request(app).delete(`/api/skin-analysis/${id}`).set(auth(token));

    it("deletes the analysis on the profile's current answers and keeps those answers", async () => {
      const created = await startAnalysis(userA.token, {});
      const currentResponseId = db.fixtures.profiles.find((p) => p.userId === userA.id)?.currentResponseId;

      const res = await remove(userA.token, created.body.data.id);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ message: 'Skin analysis deleted successfully' });
      expect(db.fixtures.sessions).toHaveLength(0);
      expect(db.fixtures.metrics).toHaveLength(0);
      expect(db.fixtures.responses.some((r) => r.id === currentResponseId)).toBe(true);
      expect(db.fixtures.profiles.find((p) => p.userId === userA.id)?.latestSessionId).toBeNull();
      expect((await request(app).get(`/api/skin-analysis/${created.body.data.id}`).set(auth(userA.token))).status).toBe(
        404,
      );
    });

    it('deletes a later analysis together with its questionnaire snapshot', async () => {
      await startAnalysis(userA.token, {});
      const second = await startAnalysis(userA.token, {});
      const snapshotId = db.fixtures.sessions.find((s) => s.id === second.body.data.id)?.questionnaireResponseId;
      const responsesBefore = db.fixtures.responses.length;

      const res = await remove(userA.token, second.body.data.id);

      expect(res.status).toBe(200);
      expect(db.fixtures.sessions).toHaveLength(1);
      expect(db.fixtures.responses).toHaveLength(responsesBefore - 1);
      expect(db.fixtures.responses.some((r) => r.id === snapshotId)).toBe(false);
    });

    it("returns 404 for unknown and other users' analyses", async () => {
      const created = await startAnalysis(userA.token);

      expect((await remove(userB.token, created.body.data.id)).status).toBe(404);
      expect((await remove(userA.token, generateUuidV7())).status).toBe(404);
      expect(db.fixtures.sessions).toHaveLength(1);
    });

    it('rejects an invalid UUID with 422', async () => {
      expect((await remove(userA.token, 'not-a-uuid')).status).toBe(422);
    });
  });

  // ===========================================================================
  // 4. VALIDATION
  // ===========================================================================
  describe('Validation', () => {
    it.each<[string, Record<string, unknown>]>([
      ['null image URL', { imageUrl: null }],
      ['empty image URL', { imageUrl: '' }],
      ['non-string image URL', { imageUrl: 123 }],
      ['malformed image URL', { imageUrl: 'not-a-url' }],
      ['non-http protocol', { imageUrl: 'ftp://cdn.orecare.test/a.jpg' }],
      ['javascript URL', { imageUrl: 'javascript:alert(1)' }],
      ['too long image URL', { imageUrl: `https://cdn.orecare.test/${'a'.repeat(2100)}.jpg` }],
    ])('rejects %s with 422', async (_label, body) => {
      const res = await startAnalysis(userA.token, body);

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(db.fixtures.sessions).toHaveLength(0);
    });

    it('rejects an invalid UUID param with 422', async () => {
      const res = await request(app).get('/api/skin-analysis/not-a-uuid').set(auth(userA.token));

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  // ===========================================================================
  // 5. SECURITY
  // ===========================================================================
  describe('Security', () => {
    it('rejects all routes without authentication with 401', async () => {
      const responses = await Promise.all([
        request(app).post('/api/skin-analysis').send({ imageUrl: IMAGE_URL }),
        request(app).get('/api/skin-analysis'),
        request(app).get(`/api/skin-analysis/${generateUuidV7()}`),
        request(app).delete(`/api/skin-analysis/${generateUuidV7()}`),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('UNAUTHORIZED');
      }
      expect(db.fixtures.sessions).toHaveLength(0);
    });

    it('rejects an invalid token with 401', async () => {
      const res = await request(app).get('/api/skin-analysis').set('Authorization', 'Bearer invalid.token.value');

      expect(res.status).toBe(401);
    });

    it("hides other users' analyses from details and history", async () => {
      const created = await startAnalysis(userA.token);

      const details = await request(app).get(`/api/skin-analysis/${created.body.data.id}`).set(auth(userB.token));
      expect(details.status).toBe(404);

      const history = await request(app).get('/api/skin-analysis').set(auth(userB.token));
      expect(history.body.data.items).toEqual([]);

      await startAnalysis(userB.token);
      const historyA = await request(app).get('/api/skin-analysis').set(auth(userA.token));
      expect(historyA.body.data.items.map((i: { id: string }) => i.id)).toEqual([created.body.data.id]);
    });
  });
});
