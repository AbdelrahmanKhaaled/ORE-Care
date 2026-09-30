import crypto from 'node:crypto';
import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

export interface AdminSeedResult {
  entity: string;
  adminId: string;
  email: string;
  phoneE164: string;
  role: string;
  action: 'created' | 'updated';
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derivedKey}`;
}

export async function seedAdmin(prisma: PrismaClient): Promise<AdminSeedResult> {
  // const email = process.env.DEV_ADMIN_EMAIL ?? 'admind@orecare.com';
  const email = process.env.DEV_ADMIN_EMAIL ?? 'admin@orecare.com';
  const phoneE164 = process.env.DEV_ADMIN_PHONE ?? '+201000000000';
  const plainPassword = process.env.DEV_ADMIN_PASSWORD ?? 'Admin@123456';
  // const plainPassword = process.env.DEV_ADMIN_PASSWORD ?? 'Admind@OreCare2026!';
  // const plainPassword = process.env.DEV_ADMIN_PASSWORD ?? 'Admin!@#123';
  const fullName = 'ORÈ CARE Administrator';

  // Find preferred area (e.g. New Cairo)
  const preferredArea = await prisma.area.findFirst({
    where: { name: { contains: 'New Cairo' } },
  });

  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ email }, { phoneE164 }],
    },
  });

  let adminId: string;
  let action: 'created' | 'updated';

  if (existing) {
    adminId = existing.id;
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        fullName,
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        phoneVerifiedAt: existing.phoneVerifiedAt ?? new Date(),
        termsAcceptedAt: existing.termsAcceptedAt ?? new Date(),
      },
    });

    // Ensure user profile exists
    await prisma.userProfile.upsert({
      where: { userId: existing.id },
      update: {
        preferredAreaId: preferredArea?.id ?? null,
      },
      create: {
        userId: existing.id,
        gender: 'PREFER_NOT_TO_SAY',
        preferredAreaId: preferredArea?.id ?? null,
      },
    });

    action = 'updated';
  } else {
    adminId = generateUuidV7();
    const passwordHash = hashPassword(plainPassword);

    await prisma.user.create({
      data: {
        id: adminId,
        fullName,
        phoneCountryCode: '+20',
        phoneNumber: '1000000000',
        phoneE164,
        email,
        passwordHash,
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        phoneVerifiedAt: new Date(),
        termsAcceptedAt: new Date(),
        profile: {
          create: {
            gender: 'PREFER_NOT_TO_SAY',
            preferredAreaId: preferredArea?.id ?? null,
          },
        },
      },
    });

    action = 'created';
  }

  return {
    entity: 'users (admin)',
    adminId,
    email,
    phoneE164,
    role: 'SUPER_ADMIN',
    action,
  };
}
