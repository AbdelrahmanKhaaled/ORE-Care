/* eslint-disable @typescript-eslint/no-explicit-any -- response bodies are inspected loosely in this test-data script */
/**
 * TEMPORARY mobile-developer test catalog (dummy data only). Shared by:
 *   scripts/seed-mobile-catalog.ts    - clear previous seed data, recreate it, verify
 *   scripts/clear-mobile-catalog.ts   - remove ONLY what this seed created
 *   scripts/verify-mobile-catalog.ts  - verify the seeded data and the public endpoints
 *
 * Everything is identified by the `MOBILE-TEST-` prefix (product erp id / sku, order number) or the `mobile-test-` slug
 * prefix (categories, brands, tags) or the seed user's e-mail. Nothing else is ever touched.
 */
import { generateUuidV7 } from '../src/common/utils/uuid.js';
import type { PrismaClient } from '../src/database/prisma.js';

export const PREFIX = 'MOBILE-TEST-';
export const SLUG_PREFIX = 'mobile-test-';
export const SEED_USER_EMAIL = 'mobile-test-seed@example.invalid';
export const SEED_USER_PHONE = '+966500009999';
const ORDER_PREFIX = `${PREFIX}ORD-`;

export const EXPECTED = { categories: 8, products: 50, flashDeals: 15, bestSellers: 20, normal: 15 } as const;
/** Same statuses the Best Sellers endpoint counts. */
const COUNTED_STATUSES = ['DELIVERED', 'PICKED_UP'] as const;

// ───────────────────────────── deterministic randomness ─────────────────────────────
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(items: readonly T[], rnd: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
const img = (seed: string, size = 800) => `https://picsum.photos/seed/${seed}/${size}/${size}`;

// ───────────────────────────── static data ─────────────────────────────
const CATEGORIES = [
  { key: 'skincare', en: 'Skincare', ar: 'العناية بالبشرة', dEn: 'Daily skincare essentials, toners, ampoules and treatments for every skin type.', dAr: 'أساسيات العناية اليومية بالبشرة من تونر وأمبولات وعلاجات لجميع أنواع البشرة.' },
  { key: 'cleansers', en: 'Cleansers', ar: 'منظفات الوجه', dEn: 'Gentle cleansers, micellar waters and makeup removers that clean without stripping.', dAr: 'منظفات لطيفة ومياه ميسيلار ومزيلات مكياج تنظف دون أن تجفف البشرة.' },
  { key: 'serums', en: 'Serums', ar: 'السيرومات', dEn: 'Concentrated treatment serums targeting dullness, texture, ageing and blemishes.', dAr: 'سيرومات مركزة تستهدف البهتان وخشونة الملمس وعلامات التقدم في السن والشوائب.' },
  { key: 'moisturizers', en: 'Moisturizers', ar: 'المرطبات', dEn: 'Creams, gels and lotions that hydrate and strengthen the skin barrier.', dAr: 'كريمات وجل ولوشن ترطب البشرة وتقوي حاجزها الواقي.' },
  { key: 'sunscreen', en: 'Sunscreen', ar: 'واقيات الشمس', dEn: 'Broad-spectrum daily sun protection in lightweight, no-white-cast textures.', dAr: 'حماية يومية واسعة الطيف من الشمس بقوام خفيف دون أثر أبيض.' },
  { key: 'eye-care', en: 'Eye Care', ar: 'العناية بالعين', dEn: 'Creams, serums and patches for dark circles, puffiness and fine lines.', dAr: 'كريمات وسيرومات ولاصقات للهالات السوداء والانتفاخ والخطوط الدقيقة.' },
  { key: 'masks', en: 'Masks', ar: 'الأقنعة', dEn: 'Sheet, clay and overnight masks for weekly boosts of hydration and glow.', dAr: 'أقنعة ورقية وطينية وليلية لجرعة أسبوعية من الترطيب والإشراق.' },
  { key: 'hair-body', en: 'Hair & Body Care', ar: 'العناية بالشعر والجسم', dEn: 'Nourishing hair and body care, from scalp shampoos to shea body butter.', dAr: 'عناية مغذية بالشعر والجسم من شامبو فروة الرأس إلى زبدة الشيا للجسم.' },
] as const;

const BRANDS = [
  { key: 'aurelia-skin', name: 'Aurelia Skin' },
  { key: 'dermaluxe', name: 'Dermaluxe' },
  { key: 'nile-botanics', name: 'Nile Botanics' },
  { key: 'sahara-glow', name: 'Sahara Glow' },
  { key: 'oasis-dermal', name: 'Oasis Dermal' },
  { key: 'velour-beauty', name: 'Velour Beauty' },
  { key: 'pureroot', name: 'PureRoot' },
  { key: 'maison-zahra', name: 'Maison Zahra' },
] as const;

const TAGS = [
  { name: 'Hydrating', key: 'hydrating' }, { name: 'Brightening', key: 'brightening' }, { name: 'Anti-Aging', key: 'anti-aging' },
  { name: 'Sensitive Skin', key: 'sensitive-skin' }, { name: 'Vegan', key: 'vegan' }, { name: 'Fragrance Free', key: 'fragrance-free' },
  { name: 'Oil Control', key: 'oil-control' }, { name: 'Dermatologist Tested', key: 'dermatologist-tested' },
] as const;

type Unit = 'ML' | 'G' | 'PCS';
/** [category index, English name, Arabic name, key ingredient (en), key ingredient (ar), size, unit, regular price SAR] */
const PRODUCTS: ReadonlyArray<readonly [number, string, string, string, string, number, Unit, number]> = [
  [0, 'Daily Hydrating Essence', 'جوهر الترطيب اليومي', 'Hyaluronic Acid', 'حمض الهيالورونيك', 100, 'ML', 129],
  [0, 'Glow Facial Toner', 'تونر الإشراق للوجه', 'Rose Water', 'ماء الورد', 150, 'ML', 79],
  [0, 'Pore Refining Toner', 'تونر تنقية المسام', 'Niacinamide', 'النياسيناميد', 150, 'ML', 89],
  [0, 'Exfoliating AHA Toner', 'تونر التقشير بحمض AHA', 'Glycolic Acid', 'حمض الجليكوليك', 120, 'ML', 99],
  [0, 'Soothing Cica Ampoule', 'أمبولة السيكا المهدئة', 'Centella Asiatica', 'السنتيلا الآسيوية', 30, 'ML', 119],
  [0, 'Skin Reset Starter Kit', 'مجموعة إعادة ضبط البشرة', 'Ceramides', 'السيراميد', 4, 'PCS', 249],
  [0, 'Overnight Renewal Treatment', 'علاج التجديد الليلي', 'Retinol', 'الريتينول', 30, 'ML', 169],
  [1, 'Gentle Foaming Cleanser', 'منظف رغوي لطيف', 'Amino Acids', 'الأحماض الأمينية', 150, 'ML', 69],
  [1, 'Micellar Cleansing Water', 'ماء التنظيف الميسيلار', 'Micelles', 'الميسيلات', 250, 'ML', 59],
  [1, 'Jojoba Cleansing Oil', 'زيت التنظيف بالجوجوبا', 'Jojoba Oil', 'زيت الجوجوبا', 120, 'ML', 95],
  [1, 'Salicylic Acid Face Wash', 'غسول الوجه بحمض الساليسيليك', 'Salicylic Acid', 'حمض الساليسيليك', 150, 'ML', 75],
  [1, 'Oat Cream Cleanser', 'منظف كريمي بالشوفان', 'Oat Extract', 'خلاصة الشوفان', 150, 'ML', 72],
  [1, 'Purifying Clay Wash', 'غسول الطين المنقي', 'Kaolin Clay', 'طين الكاولين', 100, 'G', 68],
  [1, 'Makeup Remover Balm', 'بلسم إزالة المكياج', 'Squalane', 'السكوالين', 100, 'G', 99],
  [2, 'Vitamin C Brightening Serum', 'سيروم فيتامين سي للإشراق', 'Vitamin C', 'فيتامين سي', 30, 'ML', 159],
  [2, 'Niacinamide 10% Serum', 'سيروم النياسيناميد 10%', 'Niacinamide', 'النياسيناميد', 30, 'ML', 119],
  [2, 'Hyaluronic Plumping Serum', 'سيروم الهيالورونيك للامتلاء', 'Hyaluronic Acid', 'حمض الهيالورونيك', 30, 'ML', 129],
  [2, 'Retinol 0.5% Night Serum', 'سيروم الريتينول 0.5% الليلي', 'Retinol', 'الريتينول', 30, 'ML', 149],
  [2, 'Peptide Firming Serum', 'سيروم الببتيدات لشد البشرة', 'Peptides', 'الببتيدات', 30, 'ML', 169],
  [2, 'Azelaic Acid Clarifying Serum', 'سيروم حمض الأزيليك المنقي', 'Azelaic Acid', 'حمض الأزيليك', 30, 'ML', 139],
  [3, 'Ceramide Barrier Cream', 'كريم السيراميد الواقي', 'Ceramides', 'السيراميد', 50, 'ML', 109],
  [3, 'Oil-Free Gel Moisturizer', 'مرطب جل خالٍ من الزيوت', 'Aloe Vera', 'الصبار', 50, 'ML', 89],
  [3, 'Rich Shea Night Cream', 'كريم الشيا الليلي الغني', 'Shea Butter', 'زبدة الشيا', 50, 'ML', 139],
  [3, 'Lightweight Daily Lotion', 'لوشن يومي خفيف', 'Glycerin', 'الجلسرين', 100, 'ML', 79],
  [3, 'Peptide Day Cream', 'كريم النهار بالببتيدات', 'Peptides', 'الببتيدات', 50, 'ML', 149],
  [3, 'Calming Panthenol Cream', 'كريم البانثينول المهدئ', 'Panthenol', 'البانثينول', 50, 'ML', 99],
  [4, 'Invisible Fluid SPF50', 'سائل الحماية غير المرئي SPF50', 'Tinosorb S', 'تينوسورب إس', 50, 'ML', 105],
  [4, 'Mineral Sunscreen SPF50', 'واقي شمس معدني SPF50', 'Zinc Oxide', 'أكسيد الزنك', 50, 'ML', 115],
  [4, 'Sun Stick SPF50', 'ستيك الحماية من الشمس SPF50', 'Vitamin E', 'فيتامين إي', 20, 'G', 85],
  [4, 'Tinted Sunscreen SPF40', 'واقي شمس ملون SPF40', 'Iron Oxides', 'أكاسيد الحديد', 50, 'ML', 125],
  [4, 'Kids Sunscreen SPF50', 'واقي شمس للأطفال SPF50', 'Zinc Oxide', 'أكسيد الزنك', 100, 'ML', 95],
  [4, 'Hydrating Sun Gel SPF30', 'جل الشمس المرطب SPF30', 'Aloe Vera', 'الصبار', 100, 'ML', 89],
  [5, 'Caffeine Eye Cream', 'كريم العين بالكافيين', 'Caffeine', 'الكافيين', 15, 'ML', 99],
  [5, 'Retinol Eye Serum', 'سيروم العين بالريتينول', 'Retinol', 'الريتينول', 15, 'ML', 129],
  [5, 'Hydrating Eye Patches', 'لاصقات العين المرطبة', 'Hyaluronic Acid', 'حمض الهيالورونيك', 60, 'PCS', 89],
  [5, 'Brightening Eye Gel', 'جل العين المفتح', 'Vitamin C', 'فيتامين سي', 15, 'ML', 109],
  [5, 'Peptide Eye Cream', 'كريم العين بالببتيدات', 'Peptides', 'الببتيدات', 15, 'ML', 139],
  [5, 'Cooling Eye Roller', 'رولر العين المبرد', 'Cucumber Extract', 'خلاصة الخيار', 10, 'ML', 79],
  [6, 'Hydrating Sheet Mask (5 Pack)', 'قناع ورقي مرطب (5 قطع)', 'Hyaluronic Acid', 'حمض الهيالورونيك', 5, 'PCS', 45],
  [6, 'Clay Detox Mask', 'قناع الطين لإزالة السموم', 'Kaolin Clay', 'طين الكاولين', 75, 'G', 79],
  [6, 'Overnight Sleeping Mask', 'قناع النوم الليلي', 'Ceramides', 'السيراميد', 60, 'ML', 109],
  [6, 'Glow Peel Mask', 'قناع التقشير للإشراق', 'Lactic Acid', 'حمض اللاكتيك', 50, 'ML', 99],
  [6, 'Soothing Oat Mask', 'قناع الشوفان المهدئ', 'Oat Extract', 'خلاصة الشوفان', 75, 'ML', 85],
  [6, 'Collagen Gel Mask', 'قناع الكولاجين الجل', 'Collagen', 'الكولاجين', 75, 'ML', 119],
  [7, 'Argan Hair Oil', 'زيت الأرجان للشعر', 'Argan Oil', 'زيت الأرجان', 100, 'ML', 89],
  [7, 'Scalp Care Shampoo', 'شامبو العناية بفروة الرأس', 'Salicylic Acid', 'حمض الساليسيليك', 250, 'ML', 69],
  [7, 'Keratin Repair Hair Mask', 'ماسك الكيراتين لإصلاح الشعر', 'Keratin', 'الكيراتين', 200, 'ML', 95],
  [7, 'Shea Body Butter', 'زبدة الشيا للجسم', 'Shea Butter', 'زبدة الشيا', 200, 'ML', 79],
  [7, 'Gentle Body Wash', 'غسول الجسم اللطيف', 'Glycerin', 'الجلسرين', 300, 'ML', 55],
  [7, 'Urea Hand Cream', 'كريم اليدين باليوريا', 'Urea', 'اليوريا', 75, 'ML', 45],
];

// ───────────────────────────── plan (pure, deterministic) ─────────────────────────────
export interface PlannedProduct {
  n: number;
  code: string;
  category: number;
  extraCategory: number | null;
  brand: number;
  tags: number[];
  kind: 'FLASH_DEAL' | 'BEST_SELLER' | 'NORMAL';
  /** Units sold in counted orders (best sellers only). */
  sold: number;
  row: (typeof PRODUCTS)[number];
  salePrice: number | null;
  compareAtPrice: number | null;
  stock: number;
  featured: boolean;
  rating: number;
  ratingCount: number;
}

export function buildPlan(): PlannedProduct[] {
  const rnd = mulberry32(20261206);
  const order = shuffled(PRODUCTS.map((_, i) => i), rnd);
  const kindOf = new Map<number, PlannedProduct['kind']>();
  order.forEach((idx, position) => {
    kindOf.set(idx, position < EXPECTED.flashDeals ? 'FLASH_DEAL' : position < EXPECTED.flashDeals + EXPECTED.bestSellers ? 'BEST_SELLER' : 'NORMAL');
  });
  const bestOrder = order.filter((idx) => kindOf.get(idx) === 'BEST_SELLER'); // rank 1..20 -> 20..1 units

  return PRODUCTS.map((row, index) => {
    const kind = kindOf.get(index) as PlannedProduct['kind'];
    const regular = row[7];
    const sale = kind === 'FLASH_DEAL' ? Math.round(regular * (0.62 + rnd() * 0.23)) : null; // 62%-85% of the price
    const extra = rnd() < 0.4 ? Math.floor(rnd() * CATEGORIES.length) : null;
    const rank = bestOrder.indexOf(index);
    return {
      n: index + 1,
      code: `${PREFIX}${String(index + 1).padStart(3, '0')}`,
      category: row[0],
      extraCategory: extra !== null && extra !== row[0] ? extra : null,
      brand: Math.floor(rnd() * BRANDS.length),
      tags: shuffled(TAGS.map((_, i) => i), rnd).slice(0, 2 + Math.floor(rnd() * 2)),
      kind,
      sold: kind === 'BEST_SELLER' ? EXPECTED.bestSellers - rank : 0,
      row,
      salePrice: sale,
      compareAtPrice: sale === null ? null : regular,
      stock: 20 + Math.floor(rnd() * 180),
      featured: rnd() < 0.2,
      rating: Math.round((3.8 + rnd() * 1.1) * 100) / 100,
      ratingCount: 5 + Math.floor(rnd() * 295),
    };
  });
}

// ───────────────────────────── clear ─────────────────────────────
export interface ClearResult { orders: number; products: number; categories: number; brands: number; tags: number; users: number }

export async function clearMobileCatalog(prisma: PrismaClient, options: { force?: boolean } = {}): Promise<ClearResult> {
  const products = await prisma.product.findMany({ where: { erpExternalId: { startsWith: PREFIX } }, select: { id: true } });
  const productIds = products.map((p) => p.id);
  const seedOrders = await prisma.order.findMany({ where: { orderNumber: { startsWith: ORDER_PREFIX } }, select: { id: true } });

  // Refuse when an order that is NOT part of the seed references a seed product (deleting would rewrite that real order).
  if (productIds.length && !options.force) {
    const foreign = await prisma.orderItem.count({ where: { productId: { in: productIds }, NOT: { order: { orderNumber: { startsWith: ORDER_PREFIX } } } } });
    if (foreign > 0) throw new Error(`${foreign} order item(s) of real orders reference seed products; refusing to clear (use --force to detach them).`);
  }

  return prisma.$transaction(async (tx) => {
    const orders = await tx.order.deleteMany({ where: { id: { in: seedOrders.map((o) => o.id) } } });
    const deletedProducts = await tx.product.deleteMany({ where: { id: { in: productIds } } });
    const categories = await tx.category.deleteMany({ where: { slug: { startsWith: SLUG_PREFIX } } });
    const brands = await tx.brand.deleteMany({ where: { slug: { startsWith: SLUG_PREFIX }, products: { none: {} } } });
    const tags = await tx.tag.deleteMany({ where: { slug: { startsWith: SLUG_PREFIX }, productTags: { none: {} } } });
    const users = await tx.user.deleteMany({ where: { email: SEED_USER_EMAIL, orders: { none: {} } } });
    return { orders: orders.count, products: deletedProducts.count, categories: categories.count, brands: brands.count, tags: tags.count, users: users.count };
  }, { timeout: 120_000 });
}

// ───────────────────────────── seed ─────────────────────────────
export interface SeedResult { categories: number; products: number; flashDeals: number; bestSellers: number; normal: number; orders: number; stockedBranch: string | null }

export async function seedMobileCatalog(prisma: PrismaClient): Promise<SeedResult> {
  await clearMobileCatalog(prisma);
  const plan = buildPlan();
  const now = new Date();

  const clash = await prisma.brand.findFirst({ where: { name: { in: BRANDS.map((b) => b.name) } }, select: { name: true } });
  if (clash) throw new Error(`A brand named "${clash.name}" already exists and is not seed data; refusing to continue.`);
  const skuClash = await prisma.product.findFirst({ where: { sku: { startsWith: PREFIX } }, select: { sku: true } });
  if (skuClash) throw new Error(`SKU ${skuClash.sku} exists outside the seed's erp ids.`);
  const branch = (await prisma.branch.findFirst({ where: { isActive: true, deletedAt: null }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }], select: { id: true, name: true } })) ?? null;

  await prisma.$transaction(async (tx) => {
    const categoryIds = CATEGORIES.map(() => generateUuidV7());
    for (const [i, c] of CATEGORIES.entries()) {
      await tx.category.create({
        data: {
          id: categoryIds[i] as string, name: c.en, nameEn: c.en, nameAr: c.ar, slug: `${SLUG_PREFIX}${c.key}`,
          description: c.dEn, descriptionEn: c.dEn, descriptionAr: c.dAr, imageUrl: img(`${SLUG_PREFIX}cat-${c.key}`, 600),
          sortOrder: i + 1, isActive: true,
        },
      });
    }
    const brandIds = BRANDS.map(() => generateUuidV7());
    for (const [i, b] of BRANDS.entries()) {
      await tx.brand.create({
        data: {
          id: brandIds[i] as string, name: b.name, normalizedName: b.name.toLowerCase(), slug: `${SLUG_PREFIX}${b.key}`,
          logoUrl: img(`${SLUG_PREFIX}brand-${b.key}`, 300), tagline: `${b.name} - dermatologist-inspired skincare`,
          description: `${b.name} is a fictional brand created for mobile app testing.`, sortOrder: i + 1, isActive: true,
        },
      });
    }
    const tagIds: string[] = [];
    for (const t of TAGS) {
      const existing = await tx.tag.findUnique({ where: { name: t.name }, select: { id: true } });
      if (existing) { tagIds.push(existing.id); continue; }
      const id = generateUuidV7();
      await tx.tag.create({ data: { id, name: t.name, slug: `${SLUG_PREFIX}${t.key}` } });
      tagIds.push(id);
    }

    const productIds: string[] = [];
    for (const p of plan) {
      const [, en, ar, ingEn, ingAr, size, unit, price] = p.row;
      const id = generateUuidV7();
      productIds.push(id);
      const category = CATEGORIES[p.category];
      const brand = BRANDS[p.brand];
      const tagNames = p.tags.map((t) => (TAGS[t] as (typeof TAGS)[number]).name);
      const howTo = `Apply an appropriate amount to clean skin morning and/or evening. Avoid the eye area unless the product is designed for it. Follow with moisturizer${category?.key === 'sunscreen' ? '' : ' and sunscreen in the daytime'}.`;
      const ingredients = `Aqua, ${ingEn}, Glycerin, Panthenol, Allantoin, Phenoxyethanol, Ethylhexylglycerin`;
      const description = `${en} by ${brand?.name} is formulated with ${ingEn} to support healthy, comfortable skin. Suitable for daily use, fragrance-conscious and dermatologist-tested. Dummy test data.`;
      const descriptionAr = `${ar} من ${brand?.name} بتركيبة غنية بـ${ingAr} لدعم بشرة صحية ومريحة. مناسب للاستخدام اليومي. بيانات تجريبية.`;
      const images = [0, 1, 2].map((k) => ({ url: img(`${p.code.toLowerCase()}-${k + 1}`), altText: `${en} - image ${k + 1}`, isPrimary: k === 0, sortOrder: k }));
      await tx.product.create({
        data: {
          id, erpExternalId: p.code, sku: p.code, barcode: `6280${String(100000000 + p.n * 137).padStart(9, '0')}`,
          brandId: brandIds[p.brand] as string, name: en, nameEn: en, nameAr: ar,
          slug: `${SLUG_PREFIX}${en.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`.slice(0, 220),
          shortDescription: `${ingEn} ${category?.en.toLowerCase()} for daily care.`.slice(0, 500),
          description, descriptionEn: description, descriptionAr,
          erpPrice: price, regularPrice: price, salePrice: p.salePrice, compareAtPrice: p.compareAtPrice, erpOnSale: p.kind === 'FLASH_DEAL',
          erpTags: tagNames,
          erpImages: images,
          erpFields: [{ name: 'How to use', value: howTo }, { name: 'Key ingredients', value: `${ingEn}, Glycerin, Panthenol` }],
          currency: 'SAR', pricesIncludeVat: true, vatRate: 15,
          sizeValue: size, sizeUnit: unit, howToUse: howTo, ingredients, keyIngredient: ingEn,
          status: 'ACTIVE', isFeatured: p.featured, ratingAvg: p.rating, ratingCount: p.ratingCount,
          publishedAt: now, erpUpdatedAt: now, erpSyncedAt: now,
        },
      });
      await tx.productImage.createMany({ data: images.map((im) => ({ id: generateUuidV7(), productId: id, ...im })) });
      const cats = [...new Set([p.category, ...(p.extraCategory === null ? [] : [p.extraCategory])])];
      await tx.productCategory.createMany({ data: cats.map((c) => ({ productId: id, categoryId: categoryIds[c] as string })) });
      await tx.productTag.createMany({ data: p.tags.map((t) => ({ productId: id, tagId: tagIds[t] as string })) });
      await tx.inventory.create({ data: { productId: id, erpAvailable: p.stock, reservedQuantity: 0, lowStockThreshold: 5, erpSyncedAt: now } });
      if (branch) await tx.productBranchStock.create({ data: { productId: id, branchId: branch.id, erpAvailable: p.stock } });
    }

    // ── orders: counted sales for the 20 best sellers, plus PENDING/CANCELLED noise on every product ──
    const userId = generateUuidV7();
    await tx.user.create({
      data: {
        id: userId, fullName: 'Mobile Test Seed Customer', phoneCountryCode: '+966', phoneNumber: SEED_USER_PHONE.slice(4), phoneE164: SEED_USER_PHONE,
        email: SEED_USER_EMAIL, passwordHash: '!mobile-test-seed-no-login', role: 'CUSTOMER', status: 'ACTIVE',
      },
    });
    let orderSeq = 0;
    const makeOrder = async (status: string, lines: Array<{ idx: number; qty: number }>) => {
      if (!lines.length) return;
      orderSeq += 1;
      const items = lines.map(({ idx, qty }) => {
        const p = plan[idx] as PlannedProduct;
        const unit = p.salePrice ?? p.row[7];
        return { id: generateUuidV7(), productId: productIds[idx] as string, productName: p.row[1], brandName: (BRANDS[p.brand] as (typeof BRANDS)[number]).name, sku: p.code, unitPrice: unit, quantity: qty, lineTotal: unit * qty };
      });
      const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
      await tx.order.create({
        data: {
          id: generateUuidV7(), orderNumber: `${ORDER_PREFIX}${String(orderSeq).padStart(3, '0')}`, userId, status: status as never,
          fulfillmentType: 'DELIVERY', currency: 'SAR', subtotalAmount: subtotal, totalAmount: subtotal,
          customerName: 'Mobile Test Seed Customer', customerPhone: SEED_USER_PHONE, notes: 'MOBILE-TEST seed order (dummy data)',
          placedAt: now, ...(status === 'CANCELLED' && { cancelledAt: now, cancelReason: 'Seed noise: must not count' }),
          items: { create: items },
        },
      });
    };
    const best = plan.map((p, idx) => ({ p, idx })).filter(({ p }) => p.kind === 'BEST_SELLER');
    // each best seller's units are split across two counted statuses
    await makeOrder(COUNTED_STATUSES[0], best.filter(({ p }) => Math.floor(p.sold / 2) > 0).map(({ p, idx }) => ({ idx, qty: Math.floor(p.sold / 2) })));
    await makeOrder(COUNTED_STATUSES[1], best.map(({ p, idx }) => ({ idx, qty: p.sold - Math.floor(p.sold / 2) })));
    // noise that must NEVER count: large PENDING and CANCELLED orders over ALL products
    const all = plan.map((_, idx) => ({ idx, qty: 25 }));
    await makeOrder('PENDING', all);
    await makeOrder('CANCELLED', all);
  }, { timeout: 180_000 });

  return {
    categories: CATEGORIES.length, products: plan.length, flashDeals: plan.filter((p) => p.kind === 'FLASH_DEAL').length,
    bestSellers: plan.filter((p) => p.kind === 'BEST_SELLER').length, normal: plan.filter((p) => p.kind === 'NORMAL').length,
    orders: 4, stockedBranch: branch?.name ?? null,
  };
}

// ───────────────────────────── verify ─────────────────────────────
export interface Check { name: string; ok: boolean; detail?: string }

export async function verifyMobileCatalog(prisma: PrismaClient, api: { get: (path: string) => Promise<{ status: number; body: any }>; prefix: string }): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail?: string) => checks.push({ name, ok, ...(detail !== undefined && { detail }) });
  const eq = (name: string, actual: unknown, expected: unknown) => add(name, actual === expected, `actual=${String(actual)} expected=${String(expected)}`);

  const products = await prisma.product.findMany({
    where: { erpExternalId: { startsWith: PREFIX } },
    include: { inventory: true, categories: true, images: true, tags: true, brand: true },
  });
  const categories = await prisma.category.findMany({ where: { slug: { startsWith: SLUG_PREFIX } }, include: { _count: { select: { productCategories: true } } } });
  eq('Categories = 8', categories.length, EXPECTED.categories);
  eq('All categories active', categories.every((c) => c.isActive && !c.deletedAt), true);
  eq('Every category has products', categories.every((c) => c._count.productCategories > 0), true);
  eq('Products = 50', products.length, EXPECTED.products);
  eq('All 50 products ACTIVE and not deleted', products.every((p) => p.status === 'ACTIVE' && p.deletedAt === null), true);
  eq('All 50 products have stock', products.every((p) => (p.inventory?.erpAvailable ?? 0) - (p.inventory?.reservedQuantity ?? 0) > 0), true);
  eq('Every product has a category, brand, 3 images and tags', products.every((p) => p.categories.length >= 1 && p.brand && p.images.length === 3 && p.tags.length >= 2), true);
  eq('No duplicate category links', products.every((p) => new Set(p.categories.map((c) => c.categoryId)).size === p.categories.length), true);

  const isDeal = (p: (typeof products)[number]) => p.erpOnSale === true && p.salePrice !== null && Number(p.salePrice) > 0 && Number(p.salePrice) < Number(p.regularPrice);
  const deals = products.filter(isDeal);
  eq('Exactly 15 products satisfy Flash Deal conditions', deals.length, EXPECTED.flashDeals);
  eq('Flash Deals have compareAtPrice', deals.every((p) => p.compareAtPrice !== null), true);
  eq('Normal products are not flash deals', products.filter((p) => !isDeal(p)).length, EXPECTED.products - EXPECTED.flashDeals);

  const sold = await prisma.orderItem.groupBy({
    by: ['productId'], _sum: { quantity: true },
    where: { productId: { in: products.map((p) => p.id) }, order: { status: { in: ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'PICKED_UP'] } } },
  });
  const soldIds = new Set(sold.filter((s) => (s._sum.quantity ?? 0) > 0).map((s) => s.productId));
  eq('All 20 Best Sellers have counted sales (exactly 20)', soldIds.size, EXPECTED.bestSellers);
  const normalProducts = products.filter((p) => !isDeal(p) && !soldIds.has(p.id));
  eq('Normal products = 15 (neither deal nor best seller)', normalProducts.length, EXPECTED.normal);
  eq('Best sellers and deals do not overlap', products.filter((p) => isDeal(p) && soldIds.has(p.id)).length, 0);

  // ── endpoints ──
  const slugs = new Set(products.map((p) => p.slug));
  const itemsOf = (b: any): any[] => b?.data?.items ?? [];
  const seedItems = (items: any[]) => items.filter((i) => slugs.has(i.slug));
  const flash = await api.get(`${api.prefix}/products/flash-deals?page=1&limit=100`);
  eq('GET flash-deals -> 200', flash.status, 200);
  eq('flash-deals returns the 15 seed deals', seedItems(itemsOf(flash.body)).length, EXPECTED.flashDeals);
  eq('flash-deals total (whole database)', flash.body?.data?.pagination?.total, EXPECTED.flashDeals);
  eq('flash-deals items all onSale', itemsOf(flash.body).every((i) => i.onSale === true && i.price < i.regularPrice), true);
  const flashP1 = await api.get(`${api.prefix}/products/flash-deals?page=1&limit=10`);
  const flashP2 = await api.get(`${api.prefix}/products/flash-deals?page=2&limit=10`);
  eq('flash-deals pagination: 10 + 5, no repeats', itemsOf(flashP1.body).length === 10 && itemsOf(flashP2.body).length === 5 && new Set([...itemsOf(flashP1.body), ...itemsOf(flashP2.body)].map((i) => i.id)).size === 15, true);

  const best = await api.get(`${api.prefix}/products/best-sellers?page=1&limit=100`);
  const bestItems = itemsOf(best.body);
  eq('GET best-sellers -> 200', best.status, 200);
  eq('best-sellers returns the 20 seed best sellers', seedItems(bestItems).length, EXPECTED.bestSellers);
  eq('best-sellers total (whole database)', best.body?.data?.pagination?.total, EXPECTED.bestSellers);
  const expectedOrder = plan20(products, sold);
  eq('best-sellers ranked by units sold (20..1)', JSON.stringify(bestItems.map((i) => i.id)) === JSON.stringify(expectedOrder), true);
  const bestP1 = await api.get(`${api.prefix}/products/best-sellers?page=1&limit=8`);
  const bestP3 = await api.get(`${api.prefix}/products/best-sellers?page=3&limit=8`);
  eq('best-sellers pagination: 8 / page 3 has 4', itemsOf(bestP1.body).length === 8 && itemsOf(bestP3.body).length === 4 && bestP3.body?.data?.pagination?.totalPages === 3, true);

  const catalog = await api.get(`${api.prefix}/catalog/products?page=1&limit=100`);
  eq('GET catalog/products -> 200', catalog.status, 200);
  eq('catalog/products contains all 50 seed products', seedItems(itemsOf(catalog.body)).length, EXPECTED.products);
  const c1 = await api.get(`${api.prefix}/catalog/products?page=1&limit=20`);
  const c3 = await api.get(`${api.prefix}/catalog/products?page=3&limit=20`);
  eq('catalog/products pagination (limit 20)', itemsOf(c1.body).length === 20 && c3.body?.data?.pagination?.page === 3, true);
  const first = seedItems(itemsOf(catalog.body))[0];
  eq('item shape has price/images/brand/categories', Boolean(first && 'price' in first && first.primaryImage && first.brand && first.categories?.length), true);

  const cats = await api.get(`${api.prefix}/catalog/categories`);
  eq('GET catalog/categories -> 200', cats.status, 200);
  const catList: any[] = Array.isArray(cats.body?.data) ? cats.body.data : (cats.body?.data?.categories ?? cats.body?.data?.items ?? []);
  const seedCats = catList.filter((c) => String(c.slug).startsWith(SLUG_PREFIX));
  eq('catalog/categories lists the 8 seed categories', seedCats.length, EXPECTED.categories);
  eq('every listed seed category reports products', seedCats.every((c) => Number(c.productCount) > 0), true);
  return checks;
}

function plan20(products: Array<{ id: string }>, sold: Array<{ productId: string | null; _sum: { quantity: number | null } }>): string[] {
  const ids = new Set(products.map((p) => p.id));
  return sold
    .filter((s) => s.productId && ids.has(s.productId) && (s._sum.quantity ?? 0) > 0)
    .sort((a, b) => (b._sum.quantity ?? 0) - (a._sum.quantity ?? 0) || (a.productId as string).localeCompare(b.productId as string))
    .map((s) => s.productId as string);
}
