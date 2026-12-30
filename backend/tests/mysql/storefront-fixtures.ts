/**
 * Synthetic data for the storefront browser tests (`customer/e2e`) and the dashboard routine test (`qa/e2e/12`), added by
 * `qa-server.ts` to its isolated QA database when QA_FIXTURES=storefront. Orders, notifications and product approvals go
 * through the real API; products, ingredients, instructions and customers are invented and say so in their names.
 */
import { generateUuidV7 } from '@/common/utils/uuid.js';
import type { PrismaClient } from '@/database/prisma.js';

/** Customers +2010000000NN of the storefront specs: one per spec and browser, so parallel runs never share data. */
const CUSTOMERS = Array.from({ length: 23 }, (_, index) => 13 + index);
const SUSPENDED = 30;
/** Read by notifications.spec.ts: one order update and one offer each. */
const NOTIFIED = [28, 29];
const phoneOf = (n: number) => `+2010000000${String(n).padStart(2, '0')}`;

interface Options { api: string; admin: { email: string; password: string }; customerPassword: string }

export async function seedStorefront(prisma: PrismaClient, { api, admin, customerPassword }: Options): Promise<void> {
  if (await prisma.user.findUnique({ where: { phoneE164: phoneOf(CUSTOMERS[0]!) } })) return;

  const call = async (token: string | null, method: string, path: string, body?: object) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await response.json()) as { data?: any }; // eslint-disable-line @typescript-eslint/no-explicit-any -- test data
    if (!response.ok) throw new Error(`Fixture ${method} ${path} -> ${response.status}: ${JSON.stringify(json)}`);
    return json.data;
  };
  const adminToken = (await call(null, 'POST', '/auth/admin/login', admin)).tokens.accessToken as string;

  const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { phoneE164: phoneOf(11) } });
  const userId = new Map<number, string>();
  for (const n of [0, ...CUSTOMERS]) {
    const id = generateUuidV7();
    userId.set(n, id);
    await prisma.user.create({
      data: {
        id, fullName: n === 0 ? 'QA Owner' : `QA Store ${n}`, phoneCountryCode: '+20', phoneNumber: phoneOf(n).slice(3), phoneE164: phoneOf(n), email: `store${n}@qa.test`,
        passwordHash, role: n === 0 ? 'SUPER_ADMIN' : 'CUSTOMER', status: n === SUSPENDED ? 'SUSPENDED' : 'ACTIVE', phoneVerifiedAt: new Date(), termsAcceptedAt: new Date(),
        profile: { create: { preferredLanguage: 'en' } },
      },
    });
  }

  const city = await prisma.city.create({ data: { id: generateUuidV7(), name: 'Cairo' } });
  const area = await prisma.area.create({ data: { id: generateUuidV7(), cityId: city.id, name: 'Nasr City', isDeliverable: true } });

  await seedRoutineProducts(prisma, (method, path, body) => call(adminToken, method, path, body));

  const product = await prisma.product.findUniqueOrThrow({ where: { slug: 'qa-product-0' } });
  for (const n of NOTIFIED) {
    const token = (await call(null, 'POST', '/auth/login', { phone: phoneOf(n), password: customerPassword })).tokens.accessToken as string;
    const address = await call(token, 'POST', '/users/addresses', { areaId: area.id, label: 'Home', recipientName: 'QA Store', recipientPhone: phoneOf(n), street: 'Abbas El Akkad', building: '15', shortAddress: 'NCEA1234', isDefault: true });
    await call(token, 'POST', '/cart/items', { productId: product.id, quantity: 1 });
    // The order itself makes the customer's "Order received" notification.
    await call(token, 'POST', '/orders', { addressId: address.id });
    await prisma.notification.create({ data: { id: generateUuidV7(), userId: userId.get(n)!, type: 'PROMOTION', title: 'QA offer', body: 'A synthetic offer for the browser tests.' } });
  }
}

/** Approved products for every step of a basic routine, plus one serum, that share one approved compatibility rule. */
async function seedRoutineProducts(prisma: PrismaClient, call: (method: string, path: string, body?: object) => Promise<any>) { // eslint-disable-line @typescript-eslint/no-explicit-any -- test data
  const pi = '/admin/product-intelligence';
  const ids = async (rows: Promise<Array<{ id: string; code: string }>>) => Object.fromEntries((await rows).map((row) => [row.code, row.id]));
  const types = await ids(prisma.skinType.findMany({ where: { isActive: true } }));
  const goals = await ids(prisma.beautyGoal.findMany());
  const concerns = await ids(prisma.skinConcern.findMany());
  const steps = await ids(prisma.routineStepDefinition.findMany());

  const ingredient = async (nameEn: string, nameAr: string) => (await call('POST', `${pi}/ingredients`, { nameEn, nameAr })).id as string;
  const base = await ingredient('Synthetic Base', 'مكوّن تجريبي أساسي');
  const carrier = await ingredient('Synthetic Carrier', 'مكوّن تجريبي حامل');
  const rule = await call('POST', `${pi}/compatibility-rules`, { scope: 'SAME_ROUTINE', effect: 'ALLOW', left: { type: 'INGREDIENT', id: base }, right: { type: 'INGREDIENT', id: carrier }, reasonEn: 'Synthetic test rule', reasonAr: 'قاعدة تجريبية' });
  await call('POST', `${pi}/compatibility-rules/${rule.id}/approve`, { expectedVersion: rule.version });

  const products: Array<[string, string, string, number, object]> = [
    ['CLEANSER', 'Synthetic Cleanser', 'غسول تجريبي', 40, { adminPriority: 60 }],
    ['CLEANSER', 'Synthetic Milk Cleanser', 'غسول حليبي تجريبي', 30, {}],
    ['MOISTURIZER', 'Synthetic Cream', 'كريم تجريبي', 60, {}],
    ['SUNSCREEN', 'Synthetic Sunscreen', 'واقي شمس تجريبي', 80, { useEvening: false }],
    ['SERUM', 'Synthetic Night Drops', 'قطرات ليلية تجريبية', 100, { useMorning: false, usageFrequency: 'WEEKLY_LIMIT', maxUsesPerWeek: 2, skinConcernIds: [concerns.ACNE] }],
  ];
  for (const [index, [step, nameEn, nameAr, price, over]] of products.entries()) {
    const id = generateUuidV7();
    await prisma.product.create({
      data: {
        id, erpExternalId: `qa-routine-${index}`, sku: `QA-ROUTINE-${index}`, name: nameEn, nameEn, nameAr, slug: `synthetic-${index}`, regularPrice: price, status: 'ACTIVE',
        inventory: { create: { erpAvailable: 500 } },
      },
    });
    let { version } = (await call('GET', `${pi}/products/${id}`)).review as { version: number };
    const changes = {
      careClass: 'FACE_SKINCARE', routineStepId: steps[step], useMorning: true, useEvening: true, usageFrequency: 'DAILY', instructionsEn: `Synthetic instructions for the ${step.toLowerCase()} step.`, instructionsAr: 'تعليمات تجريبية لهذه الخطوة.',
      ingredientsDeclaration: 'COMPLETE', ingredients: [{ ingredientId: base }, { ingredientId: carrier }], allergenDeclaration: 'NONE_DECLARED', sensitiveSkin: 'SUITABLE', generalCare: 'SUITABLE', restrictionStatus: 'NONE',
      skinTypeIds: Object.values(types), skinConcernIds: [], beautyGoalIds: [goals.HYDRATION], routineEnabled: true, ...over,
    };
    await call('PATCH', `${pi}/products/${id}`, { expectedVersion: version, changes });
    for (const action of ['submit', 'approve']) {
      ({ version } = (await call('GET', `${pi}/products/${id}`)).review);
      await call('POST', `${pi}/products/${id}/${action}`, { expectedVersion: version });
    }
  }
}
