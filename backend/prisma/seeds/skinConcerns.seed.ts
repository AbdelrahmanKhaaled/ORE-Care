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
    description: 'Active breakouts, blackheads, whiteheads, and clogged pores requiring gentle chemical exfoliation.',
    iconUrl: '/assets/icons/skin-concerns/acne.svg',
    sortOrder: 1,
    isActive: true,
  },
  {
    code: 'DARK_SPOTS',
    name: 'Dark Spots & Hyperpigmentation',
    description: 'Post-inflammatory marks, sun spots, and uneven melanin patches requiring tyrosinase inhibitors.',
    iconUrl: '/assets/icons/skin-concerns/dark-spots.svg',
    sortOrder: 2,
    isActive: true,
  },
  {
    code: 'DRYNESS',
    name: 'Dryness & Dehydration',
    description: 'Trans-epidermal water loss, tight skin sensation, and rough patches needing humectants and ceramides.',
    iconUrl: '/assets/icons/skin-concerns/dryness.svg',
    sortOrder: 3,
    isActive: true,
  },
  {
    code: 'WRINKLES',
    name: 'Fine Lines & Wrinkles',
    description: 'Loss of elasticity, collagen reduction, and expression lines addressed with peptides and retinoids.',
    iconUrl: '/assets/icons/skin-concerns/wrinkles.svg',
    sortOrder: 4,
    isActive: true,
  },
  {
    code: 'REDNESS',
    name: 'Redness & Sensitivity',
    description: 'Flushing, rosacea-prone reactions, and inflammation needing soothing agents like Centella and Panthenol.',
    iconUrl: '/assets/icons/skin-concerns/redness.svg',
    sortOrder: 5,
    isActive: true,
  },
  {
    code: 'UNEVEN_TONE',
    name: 'Uneven Tone & Dullness',
    description: 'Lack of radiant glow and rough surface texture requiring brightening antioxidants and Vitamin C.',
    iconUrl: '/assets/icons/skin-concerns/uneven-tone.svg',
    sortOrder: 6,
    isActive: true,
  },
  {
    code: 'LARGE_PORES',
    name: 'Enlarged Pores & Texture',
    description: 'Visible pore dilation and excess sebum congestion best managed with Niacinamide and BHA.',
    iconUrl: '/assets/icons/skin-concerns/large-pores.svg',
    sortOrder: 7,
    isActive: true,
  },
  {
    code: 'BARRIER_DAMAGE',
    name: 'Damaged Skin Barrier',
    description: 'Compromised stratum corneum prone to stinging, stinging from gentle products, needing lipid replenishment.',
    iconUrl: '/assets/icons/skin-concerns/barrier-damage.svg',
    sortOrder: 8,
    isActive: true,
  },
  {
    code: 'AGING',
    name: 'Premature Aging & Loss of Elasticity',
    description: 'Loss of firmness, structural collagen thinning, and deep expression contours.',
    iconUrl: '/assets/icons/skin-concerns/wrinkles.svg',
    sortOrder: 9,
    isActive: true,
  },
  {
    code: 'PIGMENTATION',
    name: 'Hyperpigmentation & Melasma',
    description: 'Persistent dark patches, sun-induced pigmentation, and localized discoloration.',
    iconUrl: '/assets/icons/skin-concerns/dark-spots.svg',
    sortOrder: 10,
    isActive: true,
  },
];

export async function seedSkinConcerns(prisma: PrismaClient): Promise<SeedResult> {
  let created = 0;
  let updated = 0;

  for (const item of SKIN_CONCERNS) {
    const existing = await prisma.skinConcern.findUnique({
      where: { code: item.code },
    });

    if (existing) {
      await prisma.skinConcern.update({
        where: { code: item.code },
        data: {
          name: item.name,
          description: item.description,
          iconUrl: item.iconUrl,
          sortOrder: item.sortOrder,
          isActive: item.isActive,
        },
      });
      updated++;
    } else {
      await prisma.skinConcern.create({
        data: {
          id: generateUuidV7(),
          ...item,
        },
      });
      created++;
    }
  }

  return { entity: 'skin_concerns', total: SKIN_CONCERNS.length, created, updated };
}
