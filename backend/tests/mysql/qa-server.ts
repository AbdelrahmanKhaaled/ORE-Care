/**
 * Isolated QA API for Playwright (NOT production code): real Express app + real MySQL (QA container only), INBUCO and
 * Logestechs replaced by in-process stubs (no network), OTP mocked, ERP reconciliation never started.
 *   QA_DATABASE_URL=mysql://root:<pw>@127.0.0.1:3319/qa_e2e node --import tsx tests/mysql/qa-server.ts
 * QA_FIXTURES=storefront also adds the customers, orders and approved products that customer/e2e and qa/e2e/12 use.
 */
import type { PrismaClient } from '@/database/prisma.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { hashPassword } from '@/common/utils/password.js';
import { seedBeautyGoals } from '../../prisma/seeds/beautyGoals.seed.js';
import { seedPermissions } from '../../prisma/seeds/permissions.seed.js';
import { seedSkinConcerns } from '../../prisma/seeds/skinConcerns.seed.js';
import { seedSkinTypes } from '../../prisma/seeds/skinTypes.seed.js';
import { seedStorefront } from './storefront-fixtures.js';

const url = process.env.QA_DATABASE_URL ?? '';
if (!/^mysql:\/\/[^@]+@127\.0\.0\.1:3319\/qa_[a-z0-9_]+$/.test(url)) throw new Error('Refusing to start: QA_DATABASE_URL must be the isolated QA MySQL');
process.env.DATABASE_URL = url;
process.env.NODE_ENV = 'development';
process.env.PORT = '4002';
process.env.API_PREFIX = '/api/v1';
process.env.CORS_ORIGINS = 'http://localhost:3102,http://localhost:3103';
process.env.JWT_ACCESS_SECRET = 'qa-secret-qa-secret-qa-secret-qa-secret-123';
process.env.OTP_PROVIDER = 'mock';
// QA_FEATURES=off starts the server the way a deployment starts: nothing released.
process.env.SKIN_ROUTINE_ENABLED = process.env.PERSONALIZED_RECOMMENDATIONS_ENABLED = String(process.env.QA_FEATURES !== 'off');
process.env.FIREBASE_SERVICE_ACCOUNT_PATH = '';
process.env.ERP_RECONCILIATION_ENABLED = 'false';
process.env.PAYOUT_ENCRYPTION_KEYS = 'k1:BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=';
process.env.LOGESTECHS_SHIPMENT_CREATION_ENABLED = 'false';

export const QA = { notifyKey: 'qa-notify-key', webhookSecret: 'qa-webhook-secret', connectionId: 'qa-conn', admin: { email: 'admin@qa.test', password: 'Admin@123456' },
  /** May edit products but not approve product intelligence. */
  editor: { email: 'editor@qa.test', password: 'Admin@123456' },
  customers: [{ phone: '+201000000011', password: 'Customer@123456' }, { phone: '+201000000012', password: 'Customer@123456' }] };

async function seed(prisma: PrismaClient) {
  if (await prisma.user.findUnique({ where: { email: QA.admin.email } })) return;
  const user = (fullName: string, phone: string, role: 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN', email: string | null, password: string, hash: string) =>
    prisma.user.create({ data: { id: generateUuidV7(), fullName, phoneCountryCode: '+20', phoneNumber: phone.slice(3), phoneE164: phone, email, passwordHash: hash, role, status: 'ACTIVE', phoneVerifiedAt: new Date(), termsAcceptedAt: new Date(),
      profile: { create: { preferredLanguage: 'en' } } } }).then((u) => ({ ...u, password }));
  const adminHash = await hashPassword(QA.admin.password); const custHash = await hashPassword(QA.customers[0]!.password);
  await user('QA Admin', '+201000000001', 'SUPER_ADMIN', QA.admin.email, QA.admin.password, adminHash);
  const editor = await user('QA Editor', '+201000000002', 'ADMIN', QA.editor.email, QA.editor.password, adminHash);
  await seedSkinTypes(prisma);
  await seedSkinConcerns(prisma);
  await seedBeautyGoals(prisma);
  await seedPermissions(prisma);
  const granted = await prisma.permission.findMany({ where: { code: { in: ['PRODUCTS_VIEW', 'PRODUCTS_UPDATE'] } }, select: { id: true } });
  await prisma.adminPermission.createMany({ data: granted.map(({ id: permissionId }) => ({ id: generateUuidV7(), userId: editor.id, permissionId })) });
  const c1 = await user('Sarah Nour', QA.customers[0]!.phone, 'CUSTOMER', 'sarah@qa.test', '', custHash);
  await user('Ahmed Ali', QA.customers[1]!.phone, 'CUSTOMER', 'ahmed@qa.test', '', custHash);
  const city = await prisma.city.create({ data: { id: generateUuidV7(), name: 'Riyadh' } });
  const area = await prisma.area.create({ data: { id: generateUuidV7(), cityId: city.id, name: 'Olaya', isDeliverable: true } });
  await prisma.address.create({ data: { id: generateUuidV7(), userId: c1.id, areaId: area.id, recipientName: 'Sarah Nour', recipientPhone: '0500000000', street: 'King Fahd Rd', building: '12', shortAddress: 'ABCD1234', isDefault: true } });
  await prisma.branch.create({ data: { id: generateUuidV7(), erpExternalId: 'inbuco-qa-1', name: 'Olaya Branch', nameEn: 'Olaya Branch', slug: 'olaya-branch', isDefault: true, addressLine: '12 Olaya Street', district: 'Olaya', city: 'Riyadh', phone: '0112345678', areaId: area.id } });
  await prisma.branch.create({ data: { id: generateUuidV7(), erpExternalId: 'inbuco-qa-2', name: 'Malaz Branch (no address)', nameEn: 'Malaz Branch (no address)', slug: 'malaz-branch', isDefault: false } });
  for (const [i, [name, price]] of ([['Hydrating Serum', '50.00'], ['Gentle Cleanser', '100.00']] as const).entries()) {
    const id = generateUuidV7();
    await prisma.product.create({ data: { id, erpExternalId: `qa-erp-${i}`, sku: `QA-SKU-${i}`, name, slug: `qa-product-${i}`, regularPrice: price, status: 'ACTIVE', sizeValue: 30, sizeUnit: 'ML' } });
    await prisma.inventory.create({ data: { productId: id, erpAvailable: 500, reservedQuantity: 0 } });
  }
}

const { prisma } = await import('@/database/prisma.js');
const { createApp } = await import('@/app.js');
const { env } = await import('@/config/env.js');
const { appInfo } = await import('@/config/app-info.js');
const { RealtimeGateway } = await import('@/modules/realtime/realtime.gateway.js');

await seed(prisma);
const realtime = new RealtimeGateway({ prisma, corsOrigins: env.CORS_ORIGINS });
const submitted: string[] = [];
const app = createApp({
  config: env, appInfo, prisma, realtime,
  notificationConfig: { notifyKey: QA.notifyKey, webhookSecret: QA.webhookSecret, connectionId: QA.connectionId },
  erpSource: {} as never,
  // In-process INBUCO stub: accepts every order.created exactly like the real PROCESSED answer, without any network call.
  orderIntegration: {
    async confirm(order: { id: string }) {
      submitted.push(order.id);
      await prisma.erpOrderSubmission.upsert({ where: { orderId: order.id }, create: { orderId: order.id, status: 'SUCCEEDED', attempts: 1, acceptedAt: new Date(), providerStatus: 'PROCESSED' }, update: { status: 'SUCCEEDED', acceptedAt: new Date() } });
    },
    async cancel(orderId: string) { await prisma.erpOrderSubmission.updateMany({ where: { orderId }, data: { cancelStatus: 'SUCCEEDED' } }); },
    async ensureShipment() {},
    async deliveryBranchId() { return (await prisma.branch.findFirstOrThrow({ where: { isDefault: true } })).id; },
  } as never,
});
const server = app.listen(4002);
realtime.attach(server);
if (process.env.QA_FIXTURES === 'storefront') await seedStorefront(prisma, { api: 'http://localhost:4002/api/v1', admin: QA.admin, customerPassword: QA.customers[0]!.password });
console.info('QA API on http://localhost:4002/api/v1');
