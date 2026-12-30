/** Verification codes and sessions against a REAL MySQL 8 (isolated QA container). */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { hashPassword } from '@/common/utils/password.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import { prisma } from '@/database/prisma.js';
import { AuthRepository } from '@/modules/auth/auth.repository.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';

const auth = new AuthRepository(prisma);
const issue = (phoneE164: string) => auth.replaceActiveOtp({ id: generateUuidV7(), phoneE164, purpose: 'REGISTRATION', channel: 'WHATSAPP', codeHash: 'x', expiresAt: new Date(Date.now() + 60_000) });

describe('real MySQL: verification codes', () => {
  beforeEach(() => prisma.otpVerification.deleteMany());

  it('issues codes for many different phones at the same moment', async () => {
    for (let round = 0; round < 25; round += 1) {
      const phones = Array.from({ length: 8 }, (_, index) => `+2015${round}${index}00000`);
      await expect(Promise.all(phones.map(issue))).resolves.toHaveLength(8);
    }
  });

  it('retires the earlier code of the same phone', async () => {
    const first = await issue('+201500000001');
    const second = await issue('+201500000001');
    expect(await prisma.otpVerification.findMany({ where: { consumedAt: null }, select: { id: true } })).toEqual([{ id: second.id }]);
    expect(first.id).not.toBe(second.id);
  });
});

describe('real MySQL: sessions renewed by several servers at once', () => {
  type App = ReturnType<typeof createApp>;
  const PASSWORD = 'Synthetic@12345';
  let servers: App[];
  let passwordHash: string;

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    // Two instances of the application on one database, as two API processes are.
    servers = [0, 1].map(() => createApp({ config: env, appInfo, prisma, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as InbucoCatalogSource }));
    passwordHash = await hashPassword(PASSWORD);
  });
  afterAll(() => prisma.$disconnect());

  const post = (server: App, path: string, body: object) => request(server).post(`${env.API_PREFIX}/auth${path}`).send(body);
  const refresh = (server: App, refreshToken: string) => post(server, '/refresh', { refreshToken });
  const live = (userId: string) => prisma.refreshToken.count({ where: { userId, revokedAt: null, expiresAt: { gt: new Date() } } });
  async function signIn() {
    const id = generateUuidV7();
    const national = `15${Math.floor(10000000 + Math.random() * 89999999)}`;
    await prisma.user.create({ data: { id, fullName: 'QA Session', phoneCountryCode: '+20', phoneNumber: national, phoneE164: `+20${national}`, passwordHash, role: 'CUSTOMER', status: 'ACTIVE', phoneVerifiedAt: new Date() } });
    const answer = await post(servers[0]!, '/login', { phone: `0${national}`, password: PASSWORD });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return { id, token: answer.body.data.tokens.refreshToken as string };
  }

  it('one after another is fine on any server, and each token works once', async () => {
    const { id, token } = await signIn();
    let current = token;
    for (let i = 0; i < 6; i += 1) {
      const answer = await refresh(servers[i % 2]!, current);
      expect(answer.status).toBe(200);
      current = answer.body.data.refreshToken;
      expect(await live(id)).toBe(1);
    }
    // A stolen, already used token ends every session, whichever server sees it.
    expect((await refresh(servers[1]!, token)).status).toBe(401);
    expect(await live(id)).toBe(0);
    expect((await refresh(servers[0]!, current)).status).toBe(401);
  });

  it('the same token at the same moment never gives two sessions (20 trials)', async () => {
    for (let trial = 0; trial < 20; trial += 1) {
      const { id, token } = await signIn();
      const answers = await Promise.all([0, 1, 0, 1].map((server) => refresh(servers[server]!, token)));
      const won = answers.filter((answer) => answer.status === 200);
      expect(won.length, `trial ${trial}`).toBeLessThanOrEqual(1);
      expect(answers.every((answer) => [200, 401].includes(answer.status))).toBe(true);
      // Reported as a possible theft: the customer signs in again. No used or duplicate token stays valid.
      expect(await live(id)).toBe(0);
    }
  });

  it('signing out during a renewal on another server leaves at most the renewed session, never the old token', async () => {
    for (let trial = 0; trial < 10; trial += 1) {
      const { id, token } = await signIn();
      const [renewed] = await Promise.all([refresh(servers[0]!, token), post(servers[1]!, '/logout', { refreshToken: token })]);
      expect(await live(id), `trial ${trial}`).toBe(renewed.status === 200 ? 1 : 0);
      expect((await refresh(servers[1]!, token)).status).toBe(401);
      expect(await live(id)).toBe(0);
    }
  });

  it('an expired token is refused without ending other sessions', async () => {
    const { id, token } = await signIn();
    await prisma.refreshToken.updateMany({ where: { userId: id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const other = await post(servers[1]!, '/login', { phone: (await prisma.user.findUniqueOrThrow({ where: { id } })).phoneE164, password: PASSWORD });
    expect((await refresh(servers[0]!, token)).status).toBe(401);
    expect((await refresh(servers[0]!, other.body.data.tokens.refreshToken)).status).toBe(200);
  });
});
