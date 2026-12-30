import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

interface UserRow {
  id: string;
  email?: string | null;
  phoneE164?: string;
  [field: string]: unknown;
}

interface ProfileRow {
  userId: string;
  preferredAreaId?: string | null;
  [field: string]: unknown;
}

interface AddressRow {
  id: string;
  userId: string;
  areaId: string;
  isDefault: boolean;
  createdAt: Date | string;
  [field: string]: unknown;
}

interface LocationRow {
  id: string;
  [field: string]: unknown;
}

function createInMemoryUsersPrisma() {
  const users: UserRow[] = [];
  const profiles: ProfileRow[] = [];
  const addresses: AddressRow[] = [];
  const cairo: LocationRow = {
    id: generateUuidV7(),
    name: 'Cairo',
    code: 'CAI',
  };
  const deliverableArea: LocationRow = {
    id: generateUuidV7(),
    cityId: cairo.id,
    name: 'New Cairo - Fifth Settlement',
    deliveryFee: 30.0,
    isDeliverable: true,
    isActive: true,
    city: cairo,
  };
  const undeliverableArea: LocationRow = {
    id: generateUuidV7(),
    cityId: cairo.id,
    name: 'Remote Undeliverable Area',
    deliveryFee: null,
    isDeliverable: false,
    isActive: true,
    city: cairo,
  };
  const cities: LocationRow[] = [
    cairo,
    { id: generateUuidV7(), name: 'Alexandria', isActive: true },
    { id: generateUuidV7(), name: 'Closed City', isActive: false },
  ];
  const areas: [LocationRow, LocationRow] = [deliverableArea, undeliverableArea];

  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    user: {
      findUnique: vi.fn(async ({ where }) => {
        let user: UserRow | null = null;
        if (where.id) user = users.find((u) => u.id === where.id) ?? null;
        else if (where.email) user = users.find((u) => u.email === where.email) ?? null;
        else if (where.phoneE164) user = users.find((u) => u.phoneE164 === where.phoneE164) ?? null;

        if (!user) return null;

        const profile = profiles.find((p) => p.userId === user.id) ?? null;
        const preferredArea = profile?.preferredAreaId
          ? areas.find((a) => a.id === profile.preferredAreaId) ?? null
          : null;

        return {
          ...user,
          profile: profile ? { ...profile, preferredArea } : null,
        };
      }),
      create: vi.fn(async ({ data }) => {
        const user = {
          ...data,
          profile: null,
        };
        users.push(user);
        if (data.profile?.create) {
          profiles.push({
            ...data.profile.create,
            userId: data.id,
          });
        }
        return user;
      }),
      update: vi.fn(async ({ where, data }) => {
        const userIndex = users.findIndex((u) => u.id === where.id);
        if (userIndex === -1) throw new Error('User not found');

        const currentUser = users[userIndex]!;
        if (data.fullName !== undefined) currentUser.fullName = data.fullName;
        if (data.email !== undefined) currentUser.email = data.email;

        if (data.profile?.upsert) {
          const profileIndex = profiles.findIndex((p) => p.userId === where.id);
          const upsertData = data.profile.upsert.update || data.profile.upsert.create;
          if (profileIndex !== -1) {
            profiles[profileIndex] = { ...profiles[profileIndex], ...upsertData };
          } else {
            profiles.push({ ...upsertData, userId: where.id });
          }
        }

        const profile = profiles.find((p) => p.userId === currentUser.id) ?? null;
        const preferredArea = profile?.preferredAreaId
          ? areas.find((a) => a.id === profile.preferredAreaId) ?? null
          : null;

        return {
          ...currentUser,
          profile: profile ? { ...profile, preferredArea } : null,
        };
      }),
    },
    userProfile: {
      findUnique: vi.fn(async ({ where }) => {
        const profile = profiles.find((p) => p.userId === where.userId) ?? null;
        if (!profile) return null;
        const preferredArea = profile.preferredAreaId
          ? areas.find((a) => a.id === profile.preferredAreaId) ?? null
          : null;
        return { ...profile, preferredArea };
      }),
    },
    address: {
      findMany: vi.fn(async ({ where }) => {
        return addresses
          .filter((a) => a.userId === where.userId)
          .map((a) => {
            const area = areas.find((ar) => ar.id === a.areaId);
            return { ...a, area };
          })
          .sort((a, b) => {
            if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
            return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
          });
      }),
      findUnique: vi.fn(async ({ where }) => {
        const address = addresses.find((a) => a.id === where.id) ?? null;
        if (!address) return null;
        const area = areas.find((ar) => ar.id === address.areaId);
        return { ...address, area };
      }),
      findFirst: vi.fn(async ({ where }) => {
        const matched = addresses.filter((a) => a.userId === where.userId);
        const sorted = matched.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        const address = sorted[0];
        if (!address) return null;
        const area = areas.find((ar) => ar.id === address.areaId);
        return { ...address, area };
      }),
      count: vi.fn(async ({ where }) => {
        return addresses.filter((a) => a.userId === where.userId).length;
      }),
      create: vi.fn(async ({ data }) => {
        const now = new Date();
        const address = {
          ...data,
          createdAt: now,
          updatedAt: now,
        };
        addresses.push(address);
        const area = areas.find((ar) => ar.id === address.areaId);
        return { ...address, area };
      }),
      update: vi.fn(async ({ where, data }) => {
        const address = addresses.find((a) => a.id === where.id);
        if (!address) throw new Error('Address not found');
        Object.assign(address, data, { updatedAt: new Date() });
        const area = areas.find((ar) => ar.id === address.areaId);
        return { ...address, area };
      }),
      updateMany: vi.fn(async ({ where, data }) => {
        let count = 0;
        addresses.forEach((a) => {
          if (a.userId === where.userId) {
            if (where.id?.not && a.id === where.id.not) return;
            if (where.isDefault !== undefined && a.isDefault !== where.isDefault) return;
            Object.assign(a, data, { updatedAt: new Date() });
            count++;
          }
        });
        return { count };
      }),
      delete: vi.fn(async ({ where }) => {
        const idx = addresses.findIndex((a) => a.id === where.id);
        if (idx === -1) throw new Error('Address not found');
        const [deleted] = addresses.splice(idx, 1);
        return deleted;
      }),
    },
    area: {
      findUnique: vi.fn(async ({ where }) => {
        if (where.cityId_name) {
          const { cityId, name } = where.cityId_name;
          return (
            (areas as LocationRow[]).find(
              (a) => a.cityId === cityId && String(a.name).toLowerCase() === String(name).toLowerCase(),
            ) ?? null
          );
        }
        return areas.find((a) => a.id === where.id) ?? null;
      }),
      create: vi.fn(async ({ data }) => {
        const area: LocationRow = {
          ...data,
          deliveryFee: null,
          isDeliverable: true,
          isActive: true,
          city: cities.find((c) => c.id === data.cityId),
        };
        (areas as LocationRow[]).push(area);
        return area;
      }),
    },
    city: {
      findUnique: vi.fn(
        async ({ where }) =>
          cities.find((c) => String(c.name).toLowerCase() === String(where.name).toLowerCase()) ?? null,
      ),
      create: vi.fn(async ({ data }) => {
        const city: LocationRow = { ...data, isActive: true };
        cities.push(city);
        return city;
      }),
      findMany: vi.fn(async ({ where, select }) =>
        cities
          .filter((city) => (where?.isActive === undefined ? true : (city.isActive ?? true) === where.isActive))
          .map((city) => ({
            id: city.id,
            name: city.name,
            areas: (areas as LocationRow[])
              .filter(
                (area) =>
                  area.cityId === city.id &&
                  area.isActive === select.areas.where.isActive &&
                  area.isDeliverable === select.areas.where.isDeliverable,
              )
              .map((area) => ({ id: area.id, name: area.name })),
          })),
      ),
    },
    fixtures: {
      users,
      profiles,
      addresses,
      areas,
      cities,
    },
    skinProfile: { findUnique: vi.fn(async (): Promise<{ currentResponse: { ageRange: string | null } } | null> => null) },
    recommendationEvent: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    $transaction: vi.fn(async (work: (tx: unknown) => Promise<unknown>): Promise<unknown> => work(mockPrisma)),
  };

  return mockPrisma;
}

describe('Users Module Integration Tests', () => {
  let app: Express;
  let mockPrisma: ReturnType<typeof createInMemoryUsersPrisma>;
  let primaryUserId: string;
  let primaryUserToken: string;
  let secondaryUserId: string;
  let secondaryUserToken: string;
  let validAreaId: string;
  let invalidAreaId: string;

  beforeEach(() => {
    mockPrisma = createInMemoryUsersPrisma();
    app = createApp({
      config: env,
      appInfo,
      prisma: mockPrisma as unknown as PrismaClient,
    });

    primaryUserId = generateUuidV7();
    secondaryUserId = generateUuidV7();
    validAreaId = mockPrisma.fixtures.areas[0].id;
    invalidAreaId = mockPrisma.fixtures.areas[1].id;

    // Seed primary user
    mockPrisma.fixtures.users.push({
      id: primaryUserId,
      fullName: 'Sarah Nour',
      phoneCountryCode: '+20',
      phoneNumber: '1011112222',
      phoneE164: '+201011112222',
      email: 'sarah@example.com',
      passwordHash: 'scrypt:salt:hash',
      role: 'CUSTOMER',
      status: 'ACTIVE',
      phoneVerifiedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    mockPrisma.fixtures.profiles.push({
      userId: primaryUserId,
      avatarUrl: 'https://example.com/avatar.jpg',
      gender: 'FEMALE',
      dateOfBirth: new Date('1995-05-15'),
      preferredAreaId: validAreaId,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Seed secondary user
    mockPrisma.fixtures.users.push({
      id: secondaryUserId,
      fullName: 'Ahmed Ali',
      phoneCountryCode: '+20',
      phoneNumber: '1033334444',
      phoneE164: '+201033334444',
      email: 'ahmed@example.com',
      passwordHash: 'scrypt:salt:hash',
      role: 'CUSTOMER',
      status: 'ACTIVE',
      phoneVerifiedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    primaryUserToken = generateAccessToken({
      userId: primaryUserId,
      phoneE164: '+201011112222',
      email: 'sarah@example.com',
      role: 'CUSTOMER',
    });

    secondaryUserToken = generateAccessToken({
      userId: secondaryUserId,
      phoneE164: '+201033334444',
      email: 'ahmed@example.com',
      role: 'CUSTOMER',
    });
  });

  // ===========================================================================
  // 1. GET PROFILE (GET /api/v1/users/me)
  // ===========================================================================
  describe('GET /api/v1/users/me', () => {
    it('returns authenticated user profile without sensitive fields', async () => {
      const res = await request(app)
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${primaryUserToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toBeDefined();

      const profile = res.body.data;
      expect(profile.id).toBe(primaryUserId);
      expect(profile.fullName).toBe('Sarah Nour');
      expect(profile.email).toBe('sarah@example.com');
      expect(profile.phoneE164).toBe('+201011112222');
      expect(profile.gender).toBe('FEMALE');
      expect(profile.dateOfBirth).toBe('1995-05-15');
      expect(profile.preferredArea?.name).toBe('New Cairo - Fifth Settlement');

      // Security: verify sensitive credentials are NEVER returned
      expect(profile.passwordHash).toBeUndefined();
      expect(profile.password).toBeUndefined();
      expect(profile.otpVerifications).toBeUndefined();
      expect(profile.refreshTokens).toBeUndefined();
    });

    it('rejects unauthenticated request with 401', async () => {
      const res = await request(app).get('/api/v1/users/me');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('UNAUTHORIZED');
    });
  });

  // ===========================================================================
  // 2. UPDATE PROFILE (PATCH /api/v1/users/me)
  // ===========================================================================
  describe('PATCH /api/v1/users/me', () => {
    describe('notification language (preferredLanguage)', () => {
      const patchMe = (body: Record<string, unknown>) =>
        request(app).patch('/api/v1/users/me').set('Authorization', `Bearer ${primaryUserToken}`).send(body);
      const storedLanguage = () => mockPrisma.fixtures.profiles.find((p) => p.userId === primaryUserId)?.preferredLanguage;

      it('reports English for a profile that never chose a language', async () => {
        const res = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${primaryUserToken}`);

        expect(res.status).toBe(200);
        expect(res.body.data.preferredLanguage).toBe('en');
      });

      it('sets the language to ar or en through the existing profile update', async () => {
        const arabic = await patchMe({ preferredLanguage: 'ar' });
        expect(arabic.status).toBe(200);
        expect(arabic.body.data.preferredLanguage).toBe('ar');
        expect(storedLanguage()).toBe('ar');
        const me = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${primaryUserToken}`);
        expect(me.body.data.preferredLanguage).toBe('ar');

        const english = await patchMe({ preferredLanguage: ' EN ' });
        expect(english.status).toBe(200);
        expect(english.body.data.preferredLanguage).toBe('en');
        expect(storedLanguage()).toBe('en');
      });

      it.each(['fr', 'ar-SA', '', 7, null])('rejects the unsupported language %j with 422 and stores nothing', async (value) => {
        const res = await patchMe({ preferredLanguage: value });

        expect(res.status).toBe(422);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(storedLanguage()).toBeUndefined();
      });
    });

    it('updates user profile details successfully', async () => {
      const res = await request(app)
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          fullName: 'Sarah Mohamed Nour',
          gender: 'PREFER_NOT_TO_SAY',
          dateOfBirth: '1996-08-20',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.fullName).toBe('Sarah Mohamed Nour');
      expect(res.body.data.gender).toBe('PREFER_NOT_TO_SAY');
      expect(res.body.data.dateOfBirth).toBe('1996-08-20');
      expect(mockPrisma.recommendationEvent.deleteMany).not.toHaveBeenCalled();
    });

    it('deletes recorded activity when the date of birth says the customer is under 18, or when the age is no longer known', async () => {
      const change = (dateOfBirth: string | null) => request(app).patch('/api/v1/users/me').set('Authorization', `Bearer ${primaryUserToken}`).send({ dateOfBirth });
      expect((await change(`${new Date().getUTCFullYear() - 15}-01-01`)).status).toBe(200);
      expect(mockPrisma.recommendationEvent.deleteMany).toHaveBeenCalledWith({ where: { userId: primaryUserId } });

      expect((await change(null)).status).toBe(200);
      expect(mockPrisma.recommendationEvent.deleteMany).toHaveBeenCalledTimes(2);

      // Nothing to delete when the skin profile says otherwise, and none of it when the date does not change.
      mockPrisma.skinProfile.findUnique.mockResolvedValue({ currentResponse: { ageRange: 'AGE_25_35' } });
      expect((await change(null)).status).toBe(200);
      expect((await request(app).patch('/api/v1/users/me').set('Authorization', `Bearer ${primaryUserToken}`).send({ fullName: 'Sarah M. Nour' })).status).toBe(200);
      expect(mockPrisma.recommendationEvent.deleteMany).toHaveBeenCalledTimes(2);
    });

    it('rejects email update when email already belongs to another user with 409 Conflict', async () => {
      const res = await request(app)
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          email: 'ahmed@example.com', // Belongs to secondary user
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('CONFLICT');
      expect(res.body.message).toContain('already registered');
    });

    it('rejects invalid preferred area with 400 Bad Request', async () => {
      const res = await request(app)
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          preferredAreaId: generateUuidV7(),
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('BAD_REQUEST');
      expect(res.body.message).toContain('area does not exist');
    });

    it('rejects empty update payload with 400 Validation Error', async () => {
      const res = await request(app)
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({});

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  // ===========================================================================
  // 3. ADDRESS MANAGEMENT (GET, POST, PATCH, DELETE, SET DEFAULT)
  // ===========================================================================
  describe('GET /api/v1/users/delivery-areas', () => {
    it('lists active cities with only their deliverable areas', async () => {
      const res = await request(app)
        .get('/api/v1/users/delivery-areas')
        .set('Authorization', `Bearer ${primaryUserToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([
        { id: mockPrisma.fixtures.cities[0]?.id, name: 'Cairo', areas: [{ id: validAreaId, name: 'New Cairo - Fifth Settlement' }] },
      ]);
      expect(mockPrisma.city.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { isActive: true } }));
    });

    it('requires authentication', async () => {
      const res = await request(app).get('/api/v1/users/delivery-areas');
      expect(res.status).toBe(401);
    });
  });

  describe('User Address Operations', () => {
    it('creates first address and automatically sets it as default', async () => {
      const res = await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          areaId: validAreaId,
          label: 'Home',
          recipientName: 'Sarah Nour',
          recipientPhone: '01011112222',
          street: '90th North Street',
          building: 'Building 12',
          shortAddress: 'ABCD1234',
          floor: '3',
          apartment: '302',
          landmark: 'Beside Waterway Mall',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.recipientName).toBe('Sarah Nour');
      expect(res.body.data.isDefault).toBe(true);
      expect(res.body.data.userId).toBe(primaryUserId);
    });

    it('creates an address in a city and area the customer typed, adding both when new', async () => {
      const res = await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          cityName: '  Riyadh ',
          areaName: 'Al   Olaya',
          recipientName: 'Sarah Nour',
          recipientPhone: '+966501234567',
          street: 'King Fahd Road',
          building: '7',
          shortAddress: 'ABCD1234',
        });

      expect(res.status).toBe(201);
      expect(mockPrisma.city.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ name: 'Riyadh', sortOrder: 1000 }),
      });
      expect(mockPrisma.area.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ name: 'Al Olaya' }) }),
      );
      const created = mockPrisma.fixtures.areas.find((area) => area.name === 'Al Olaya');
      expect(res.body.data.areaId).toBe(created?.id);
    });

    it('matches typed names to an existing city and area regardless of letter case', async () => {
      const res = await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          cityName: 'cairo',
          areaName: 'new cairo - fifth settlement',
          recipientName: 'Sarah Nour',
          recipientPhone: '01011112222',
          street: '90th North Street',
          building: '12',
          shortAddress: 'ABCD1234',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.areaId).toBe(validAreaId);
      expect(mockPrisma.city.create).not.toHaveBeenCalled();
      expect(mockPrisma.area.create).not.toHaveBeenCalled();
    });

    it('keeps an area an admin made undeliverable unavailable when typed by name', async () => {
      const res = await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          cityName: 'Cairo',
          areaName: 'Remote Undeliverable Area',
          recipientName: 'Sarah Nour',
          recipientPhone: '01011112222',
          street: 'Desert Highway',
          building: '1',
          shortAddress: 'ABCD1234',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('not available for delivery');
    });

    it.each([[undefined], [''], ['ABC1234'], ['ABCDE1234'], ['1234ABCD'], ['ABCD123']])(
      'rejects short address %s with 422 and accepts a lower-case valid one as upper-case',
      async (shortAddress) => {
        const body = { areaId: validAreaId, recipientName: 'Sarah Nour', recipientPhone: '01011112222', street: 'Main St', building: '1' };
        const bad = await request(app)
          .post('/api/v1/users/addresses')
          .set('Authorization', `Bearer ${primaryUserToken}`)
          .send({ ...body, ...(shortAddress !== undefined && { shortAddress }) });
        expect(bad.status).toBe(422);

        const ok = await request(app)
          .post('/api/v1/users/addresses')
          .set('Authorization', `Bearer ${primaryUserToken}`)
          .send({ ...body, shortAddress: 'abcd1234' });
        expect(ok.status).toBe(201);
        expect(ok.body.data.shortAddress).toBe('ABCD1234');
      },
    );

    it('requires both the city and the area when no area ID is sent', async () => {
      const res = await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          cityName: 'Riyadh',
          recipientName: 'Sarah Nour',
          recipientPhone: '01011112222',
          street: 'King Fahd Road',
          building: '7',
          shortAddress: 'ABCD1234',
        });

      expect(res.status).toBe(422);
      expect(mockPrisma.city.create).not.toHaveBeenCalled();
    });

    it('rejects address creation in undeliverable area with 400 Bad Request', async () => {
      const res = await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          areaId: invalidAreaId,
          recipientName: 'Sarah Nour',
          recipientPhone: '01011112222',
          street: 'Desert Highway',
          building: '1',
          shortAddress: 'ABCD1234',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('BAD_REQUEST');
      expect(res.body.message).toContain('not available for delivery');
    });

    it('lists user addresses sorted with default address first', async () => {
      // Create first address (default)
      await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          areaId: validAreaId,
          label: 'Home',
          recipientName: 'Sarah Home',
          recipientPhone: '01011112222',
          street: 'Street 1',
          building: '10',
          shortAddress: 'ABCD1234',
        });

      // Create second address (non-default)
      await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          areaId: validAreaId,
          label: 'Office',
          recipientName: 'Sarah Office',
          recipientPhone: '01011112222',
          street: 'Street 2',
          building: '20',
          shortAddress: 'ABCD1234',
          isDefault: false,
        });

      const res = await request(app)
        .get('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(2);
      expect(res.body.data[0].label).toBe('Home');
      expect(res.body.data[0].isDefault).toBe(true);
      expect(res.body.data[1].label).toBe('Office');
      expect(res.body.data[1].isDefault).toBe(false);
    });

    it('updates an existing address owned by the user', async () => {
      const createRes = await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          areaId: validAreaId,
          label: 'Home',
          recipientName: 'Sarah Nour',
          recipientPhone: '01011112222',
          street: 'Old Street',
          building: '5',
          shortAddress: 'ABCD1234',
        });

      const addressId = createRes.body.data.id;

      const updateRes = await request(app)
        .patch(`/api/v1/users/addresses/${addressId}`)
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          street: 'Updated New Street',
          building: '5B',
          shortAddress: 'ABCD1234',
        });

      expect(updateRes.status).toBe(200);
      expect(updateRes.body.success).toBe(true);
      expect(updateRes.body.data.street).toBe('Updated New Street');
      expect(updateRes.body.data.building).toBe('5B');
    });

    it('prevents user from modifying another user address with 403 Forbidden', async () => {
      // Primary user creates an address
      const createRes = await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          areaId: validAreaId,
          label: 'Private Villa',
          recipientName: 'Sarah Nour',
          recipientPhone: '01011112222',
          street: 'Villa 14',
          building: '14',
          shortAddress: 'ABCD1234',
        });

      const addressId = createRes.body.data.id;

      // Secondary user tries to modify primary user's address
      const res = await request(app)
        .patch(`/api/v1/users/addresses/${addressId}`)
        .set('Authorization', `Bearer ${secondaryUserToken}`)
        .send({
          street: 'Malicious Hijack Street',
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('FORBIDDEN');
      expect(res.body.message).toContain('permission');
    });

    it('prevents user from deleting another user address with 403 Forbidden', async () => {
      const createRes = await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          areaId: validAreaId,
          label: 'Primary Home',
          recipientName: 'Sarah Nour',
          recipientPhone: '01011112222',
          street: 'Street 99',
          building: '99',
          shortAddress: 'ABCD1234',
        });

      const addressId = createRes.body.data.id;

      // Secondary user attempts deletion
      const res = await request(app)
        .delete(`/api/v1/users/addresses/${addressId}`)
        .set('Authorization', `Bearer ${secondaryUserToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('FORBIDDEN');
    });

    it('sets a specific address as default and unsets previous default', async () => {
      // First address (default)
      const res1 = await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          areaId: validAreaId,
          label: 'Home',
          recipientName: 'Sarah',
          recipientPhone: '01011112222',
          street: 'Street 1',
          building: '1',
          shortAddress: 'ABCD1234',
        });

      // Second address (not default)
      const res2 = await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          areaId: validAreaId,
          label: 'Work',
          recipientName: 'Sarah',
          recipientPhone: '01011112222',
          street: 'Street 2',
          building: '2',
          shortAddress: 'ABCD1234',
          isDefault: false,
        });

      const address2Id = res2.body.data.id;

      // Make address 2 default
      const defaultRes = await request(app)
        .patch(`/api/v1/users/addresses/${address2Id}/default`)
        .set('Authorization', `Bearer ${primaryUserToken}`);

      expect(defaultRes.status).toBe(200);
      expect(defaultRes.body.success).toBe(true);
      expect(defaultRes.body.data.id).toBe(address2Id);
      expect(defaultRes.body.data.isDefault).toBe(true);

      // Verify list: address 2 is now first and isDefault: true
      const listRes = await request(app)
        .get('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`);

      const addresses = listRes.body.data;
      expect(addresses[0].id).toBe(address2Id);
      expect(addresses[0].isDefault).toBe(true);
      expect(addresses[1].id).toBe(res1.body.data.id);
      expect(addresses[1].isDefault).toBe(false);
    });

    it('deletes an address owned by the user', async () => {
      const createRes = await request(app)
        .post('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`)
        .send({
          areaId: validAreaId,
          label: 'Temporary Address',
          recipientName: 'Sarah Nour',
          recipientPhone: '01011112222',
          street: 'Temp St',
          building: '10',
          shortAddress: 'ABCD1234',
        });

      const addressId = createRes.body.data.id;

      const deleteRes = await request(app)
        .delete(`/api/v1/users/addresses/${addressId}`)
        .set('Authorization', `Bearer ${primaryUserToken}`);

      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body.success).toBe(true);
      expect(deleteRes.body.data.id).toBe(addressId);

      const listRes = await request(app)
        .get('/api/v1/users/addresses')
        .set('Authorization', `Bearer ${primaryUserToken}`);

      expect(listRes.body.data.length).toBe(0);
    });
  });
});
