import { hashPassword } from '../src/common/utils/password.js';
import { generateUuidV7 } from '../src/common/utils/uuid.js';
import { disconnectPrisma, prisma } from '../src/database/prisma.js';

/**
 * Development-only SUPER_ADMIN account.
 * Password is hashed with the Auth module's scrypt helper (`hashPassword`).
 * Re-running the script never inserts a second user and never changes an existing one.
 */
const SUPER_ADMIN = {
  email: 'admin@orecare.com',
  password: 'Admin@123456',
  fullName: 'ORÈ CARE Super Admin',
  phoneCountryCode: '+20',
  phoneNumber: '1000000000',
  phoneE164: '+201000000000',
} as const;

async function main(): Promise<void> {
  const existing = await prisma.user.findUnique({
    where: { email: SUPER_ADMIN.email },
    select: { id: true },
  });

  if (existing) {
    console.log('Super Admin already exists.');
    return;
  }

  const passwordHash = await hashPassword(SUPER_ADMIN.password);

  await prisma.user.create({
    data: {
      id: generateUuidV7(),
      fullName: SUPER_ADMIN.fullName,
      email: SUPER_ADMIN.email,
      passwordHash,
      phoneCountryCode: SUPER_ADMIN.phoneCountryCode,
      phoneNumber: SUPER_ADMIN.phoneNumber,
      phoneE164: SUPER_ADMIN.phoneE164,
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      phoneVerifiedAt: new Date(),
      termsAcceptedAt: new Date(),
    },
    select: { id: true },
  });

  console.log('Super Admin created successfully');
  console.log('');
  console.log('Email:');
  console.log(SUPER_ADMIN.email);
  console.log('');
  console.log('Password:');
  console.log(SUPER_ADMIN.password);
}

main()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error(`Failed to create Super Admin: ${message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
