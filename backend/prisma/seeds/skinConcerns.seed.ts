import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

export interface SeedResult {
  entity: string;
  total: number;
  created: number;
  updated: number;
}

const SKIN_CONCERNS = [
  {
    code: 'ACNE',
    name: 'Acne & Blemishes',
    nameAr: 'حب الشباب والشوائب',
    description: 'Active breakouts, blackheads, whiteheads, and clogged pores requiring gentle chemical exfoliation.',
    iconUrl: '/assets/icons/skin-concerns/acne.svg',
    sortOrder: 1,
    isActive: true,
  },
  {
    code: 'DARK_SPOTS',
    name: 'Dark Spots & Hyperpigmentation',
    nameAr: 'البقع الداكنة وفرط التصبغ',
    description: 'Post-inflammatory marks, sun spots, and uneven melanin patches requiring tyrosinase inhibitors.',
    iconUrl: '/assets/icons/skin-concerns/dark-spots.svg',
    sortOrder: 2,
    isActive: true,
  },
  {
    code: 'DRYNESS',
    name: 'Dryness & Dehydration',
    nameAr: 'الجفاف ونقص الترطيب',
    description: 'Trans-epidermal water loss, tight skin sensation, and rough patches needing humectants and ceramides.',
    iconUrl: '/assets/icons/skin-concerns/dryness.svg',
    sortOrder: 3,
    isActive: true,
  },
  {
    code: 'WRINKLES',
    name: 'Fine Lines & Wrinkles',
    nameAr: 'الخطوط الدقيقة والتجاعيد',
    description: 'Loss of elasticity, collagen reduction, and expression lines addressed with peptides and retinoids.',
    iconUrl: '/assets/icons/skin-concerns/wrinkles.svg',
    sortOrder: 4,
    isActive: true,
  },
  {
    code: 'REDNESS',
    name: 'Redness & Sensitivity',
    nameAr: 'الاحمرار والحساسية',
    description: 'Flushing, rosacea-prone reactions, and inflammation needing soothing agents like Centella and Panthenol.',
    iconUrl: '/assets/icons/skin-concerns/redness.svg',
    sortOrder: 5,
    isActive: true,
  },
  {
    code: 'UNEVEN_TONE',
    name: 'Uneven Tone & Dullness',
    nameAr: 'تفاوت لون البشرة والبهتان',
    description: 'Lack of radiant glow and rough surface texture requiring brightening antioxidants and Vitamin C.',
    iconUrl: '/assets/icons/skin-concerns/uneven-tone.svg',
    sortOrder: 6,
    isActive: true,
  },
  {
    code: 'LARGE_PORES',
    name: 'Enlarged Pores & Texture',
    nameAr: 'المسام الواسعة وملمس البشرة',
    description: 'Visible pore dilation and excess sebum congestion best managed with Niacinamide and BHA.',
    iconUrl: '/assets/icons/skin-concerns/large-pores.svg',
    sortOrder: 7,
    isActive: true,
  },
  {
    code: 'BARRIER_DAMAGE',
    name: 'Damaged Skin Barrier',
    nameAr: 'ضعف حاجز البشرة',
    description: 'Compromised stratum corneum prone to stinging, stinging from gentle products, needing lipid replenishment.',
    iconUrl: '/assets/icons/skin-concerns/barrier-damage.svg',
    sortOrder: 8,
    isActive: true,
  },
  {
    code: 'AGING',
    name: 'Premature Aging & Loss of Elasticity',
    nameAr: 'الشيخوخة المبكرة وفقدان المرونة',
    description: 'Loss of firmness, structural collagen thinning, and deep expression contours.',
    iconUrl: '/assets/icons/skin-concerns/wrinkles.svg',
    sortOrder: 9,
    isActive: true,
  },
  {
    code: 'PIGMENTATION',
    name: 'Hyperpigmentation & Melasma',
    nameAr: 'فرط التصبغ والكلف',
    description: 'Persistent dark patches, sun-induced pigmentation, and localized discoloration.',
    iconUrl: '/assets/icons/skin-concerns/dark-spots.svg',
    sortOrder: 10,
    isActive: true,
  },
];

/** Overlapping options merged into a canonical one (same mapping as the product intelligence migration). */
const MERGED_CONCERNS = { AGING: 'WRINKLES', PIGMENTATION: 'DARK_SPOTS' } as const;

export async function seedSkinConcerns(prisma: PrismaClient): Promise<SeedResult> {
  let created = 0;
  const createdCodes = new Set<string>();

  for (const item of SKIN_CONCERNS) {
    const existing = await prisma.skinConcern.findUnique({
      where: { code: item.code },
    });

    // Create-only: admins manage these options in the dashboard, so a re-run must never undo their edits.
    if (!existing) {
      await prisma.skinConcern.create({
        data: {
          id: generateUuidV7(),
          ...item,
          nameEn: item.name,
          descriptionEn: item.description,
        },
      });
      created++;
      createdCodes.add(item.code);
    }
  }

  // Only for rows created just now, so an admin decision on an existing installation is kept.
  for (const [code, canonicalCode] of Object.entries(MERGED_CONCERNS)) {
    if (!createdCodes.has(code)) continue;
    const canonical = await prisma.skinConcern.findUnique({ where: { code: canonicalCode }, select: { id: true } });
    if (canonical) await prisma.skinConcern.update({ where: { code }, data: { canonicalId: canonical.id } });
  }

  return { entity: 'skin_concerns', total: SKIN_CONCERNS.length, created, updated: 0 };
}
