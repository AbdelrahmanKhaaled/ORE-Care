import crypto from 'node:crypto';
import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

export interface UsersSeedResult {
  entity: string;
  total: number;
  superAdmins: number;
  admins: number;
  customers: number;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derivedKey}`;
}

const FIXED_ADMIN_PASSWORD = 'Admin@123456';
const FIXED_CUSTOMER_PASSWORD = 'Customer@123456';

const DEMO_CUSTOMERS = [
  { fullName: 'Nouf Al-Harbi', email: 'nouf.harbi@example.com', phone: '1000000011', gender: 'FEMALE' as const, dob: '1996-04-12' },
  { fullName: 'Fahad Al-Dossary', email: 'fahad.dossary@example.com', phone: '1000000012', gender: 'MALE' as const, dob: '1992-09-24' },
  { fullName: 'Reem Al-Qahtani', email: 'reem.qahtani@example.com', phone: '1000000013', gender: 'FEMALE' as const, dob: '1998-11-05' },
  { fullName: 'Maha Al-Sudairi', email: 'maha.sudairi@example.com', phone: '1000000014', gender: 'FEMALE' as const, dob: '1995-03-18' },
  { fullName: 'Tariq Al-Ghamdi', email: 'tariq.ghamdi@example.com', phone: '1000000015', gender: 'MALE' as const, dob: '1989-07-30' },
  { fullName: 'Huda Al-Shehri', email: 'huda.shehri@example.com', phone: '1000000016', gender: 'FEMALE' as const, dob: '2001-01-14' },
  { fullName: 'Youssef Al-Otaibi', email: 'youssef.otaibi@example.com', phone: '1000000017', gender: 'MALE' as const, dob: '1994-08-22' },
  { fullName: 'Layla Al-Zahrani', email: 'layla.zahrani@example.com', phone: '1000000018', gender: 'FEMALE' as const, dob: '1997-12-03' },
  { fullName: 'Omar Al-Khatib', email: 'omar.khatib@example.com', phone: '1000000019', gender: 'MALE' as const, dob: '1990-05-19' },
  { fullName: 'Yasmin Al-Mutawa', email: 'yasmin.mutawa@example.com', phone: '1000000020', gender: 'FEMALE' as const, dob: '1999-06-27' },
  { fullName: 'Sultan Al-Enazi', email: 'sultan.enazi@example.com', phone: '1000000021', gender: 'MALE' as const, dob: '1993-10-09' },
  { fullName: 'Fatima Al-Baqami', email: 'fatima.baqami@example.com', phone: '1000000022', gender: 'FEMALE' as const, dob: '1995-02-17' },
  { fullName: 'Mansour Al-Hajri', email: 'mansour.hajri@example.com', phone: '1000000023', gender: 'MALE' as const, dob: '1988-12-11' },
  { fullName: 'Amal Al-Mansoor', email: 'amal.mansoor@example.com', phone: '1000000024', gender: 'FEMALE' as const, dob: '1996-09-08' },
  { fullName: 'Rashed Al-Subaie', email: 'rashed.subaie@example.com', phone: '1000000025', gender: 'MALE' as const, dob: '1991-04-29' },
  { fullName: 'Dina Al-Rashidi', email: 'dina.rashidi@example.com', phone: '1000000026', gender: 'FEMALE' as const, dob: '1998-07-15' },
  { fullName: 'Saud Al-Tamimi', email: 'saud.tamimi@example.com', phone: '1000000027', gender: 'MALE' as const, dob: '1994-11-23' },
  { fullName: 'Nour Al-Kandari', email: 'nour.kandari@example.com', phone: '1000000028', gender: 'FEMALE' as const, dob: '2000-03-31' },
  { fullName: 'Walid Al-Amri', email: 'walid.amri@example.com', phone: '1000000029', gender: 'MALE' as const, dob: '1987-08-16' },
  { fullName: 'Mona Al-Hassan', email: 'mona.hassan@example.com', phone: '1000000030', gender: 'FEMALE' as const, dob: '1993-05-04' },
];

export async function seedUsers(prisma: PrismaClient): Promise<UsersSeedResult> {
  const preferredArea = await prisma.area.findFirst();
  const defaultAreaId = preferredArea?.id ?? null;

  // 1. SUPER ADMIN (admin@orecare.com / Admin@123456)
  const superAdminEmail = 'admin@orecare.com';
  const superAdminPhone = '+201000000000';
  const superAdminHash = hashPassword(FIXED_ADMIN_PASSWORD);

  const existingSuperAdmin = await prisma.user.findFirst({
    where: { OR: [{ email: superAdminEmail }, { phoneE164: superAdminPhone }] },
  });

  if (existingSuperAdmin) {
    await prisma.user.update({
      where: { id: existingSuperAdmin.id },
      data: {
        email: superAdminEmail,
        passwordHash: superAdminHash,
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        phoneVerifiedAt: existingSuperAdmin.phoneVerifiedAt ?? new Date(),
      },
    });
  } else {
    await prisma.user.create({
      data: {
        id: generateUuidV7(),
        fullName: 'ORÈ CARE Super Administrator',
        email: superAdminEmail,
        phoneCountryCode: '+20',
        phoneNumber: '1000000000',
        phoneE164: superAdminPhone,
        passwordHash: superAdminHash,
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        phoneVerifiedAt: new Date(),
        termsAcceptedAt: new Date(),
        profile: {
          create: {
            gender: 'PREFER_NOT_TO_SAY',
            preferredAreaId: defaultAreaId,
          },
        },
      },
    });
  }

  // 2. 3 ADMIN USERS
  const adminUsers = [
    { email: 'sarah.admin@orecare.com', phone: '1000000001', name: 'Sarah Al-Otaibi (Operations)' },
    { email: 'khalid.admin@orecare.com', phone: '1000000002', name: 'Khalid Mansoor (Catalog Lead)' },
    { email: 'lina.admin@orecare.com', phone: '1000000003', name: 'Lina El-Sayed (Fulfillment)' },
  ];

  for (const admin of adminUsers) {
    const phoneE164 = `+20${admin.phone}`;
    const hash = hashPassword(FIXED_ADMIN_PASSWORD);

    const existing = await prisma.user.findFirst({
      where: { OR: [{ email: admin.email }, { phoneE164 }] },
    });

    if (existing) {
      await prisma.user.update({
        where: { id: existing.id },
        data: {
          email: admin.email,
          fullName: admin.name,
          passwordHash: hash,
          role: 'ADMIN',
          status: 'ACTIVE',
          phoneVerifiedAt: existing.phoneVerifiedAt ?? new Date(),
        },
      });
    } else {
      await prisma.user.create({
        data: {
          id: generateUuidV7(),
          fullName: admin.name,
          email: admin.email,
          phoneCountryCode: '+20',
          phoneNumber: admin.phone,
          phoneE164,
          passwordHash: hash,
          role: 'ADMIN',
          status: 'ACTIVE',
          phoneVerifiedAt: new Date(),
          termsAcceptedAt: new Date(),
          profile: {
            create: {
              gender: 'PREFER_NOT_TO_SAY',
              preferredAreaId: defaultAreaId,
            },
          },
        },
      });
    }
  }

  // 3. 20 CUSTOMER USERS
  const customerHash = hashPassword(FIXED_CUSTOMER_PASSWORD);

  for (let i = 0; i < DEMO_CUSTOMERS.length; i++) {
    const cust = DEMO_CUSTOMERS[i]!;
    const phoneE164 = `+20${cust.phone}`;

    const existing = await prisma.user.findFirst({
      where: { OR: [{ email: cust.email }, { phoneE164 }] },
    });

    let userId: string;

    if (existing) {
      userId = existing.id;
      await prisma.user.update({
        where: { id: existing.id },
        data: {
          fullName: cust.fullName,
          email: cust.email,
          role: 'CUSTOMER',
          status: i === 19 ? 'SUSPENDED' : 'ACTIVE', // Mark 1 user suspended for testing
          phoneVerifiedAt: existing.phoneVerifiedAt ?? new Date(),
        },
      });
    } else {
      userId = generateUuidV7();
      await prisma.user.create({
        data: {
          id: userId,
          fullName: cust.fullName,
          email: cust.email,
          phoneCountryCode: '+20',
          phoneNumber: cust.phone,
          phoneE164,
          passwordHash: customerHash,
          role: 'CUSTOMER',
          status: i === 19 ? 'SUSPENDED' : 'ACTIVE',
          phoneVerifiedAt: new Date(),
          termsAcceptedAt: new Date(),
          profile: {
            create: {
              gender: cust.gender,
              dateOfBirth: new Date(cust.dob),
              preferredAreaId: defaultAreaId,
            },
          },
        },
      });
    }

    // Ensure customer has at least 1 saved Address
    if (defaultAreaId) {
      const existingAddr = await prisma.address.findFirst({ where: { userId } });
      if (!existingAddr) {
        await prisma.address.create({
          data: {
            id: generateUuidV7(),
            userId,
            areaId: defaultAreaId,
            label: 'Home',
            recipientName: cust.fullName,
            recipientPhone: phoneE164,
            street: `Street ${i + 14}, Zone 5`,
            building: `Building ${i * 3 + 2}`,
            floor: '3',
            apartment: `${i * 10 + 4}`,
            isDefault: true,
          },
        });
      }
    }
  }

  return {
    entity: 'users',
    total: 1 + adminUsers.length + DEMO_CUSTOMERS.length,
    superAdmins: 1,
    admins: adminUsers.length,
    customers: DEMO_CUSTOMERS.length,
  };
}
