import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

export interface SeedResult {
  entity: string;
  total: number;
  created: number;
  updated: number;
}

const SKIN_TYPES = [
  {
    code: 'OILY',
    name: 'Oily Skin',
    description: 'Characterized by excess sebum production, visible pores, and frequent shine throughout the day.',
    iconUrl: '/assets/icons/skin-types/oily.svg',
    sortOrder: 1,
    isActive: true,
  },
  {
    code: 'DRY',
    name: 'Dry Skin',
    description: 'Prone to tightness, flaking, rough texture, and requires intensive moisture and lipid barrier support.',
    iconUrl: '/assets/icons/skin-types/dry.svg',
    sortOrder: 2,
    isActive: true,
  },
  {
    code: 'COMBINATION',
    name: 'Combination Skin',
    description: 'Oily T-zone (forehead, nose, chin) paired with normal or dry cheeks, requiring balanced care.',
    iconUrl: '/assets/icons/skin-types/combination.svg',
    sortOrder: 3,
    isActive: true,
  },
  {
    code: 'SENSITIVE',
    name: 'Sensitive Skin',
    description: 'Easily irritated, reactive to environmental stressors or active ingredients, with redness and stinging.',
    iconUrl: '/assets/icons/skin-types/sensitive.svg',
    sortOrder: 4,
    isActive: true,
  },
  {
    code: 'NORMAL',
    name: 'Normal Skin',
    description: 'Well-balanced moisture and oil levels with minimal sensitivity, even tone, and fine pores.',
    iconUrl: '/assets/icons/skin-types/normal.svg',
    sortOrder: 5,
    isActive: true,
  },
];

export async function seedSkinTypes(prisma: PrismaClient): Promise<SeedResult> {
  let created = 0;
  let updated = 0;

  for (const item of SKIN_TYPES) {
    const existing = await prisma.skinType.findUnique({
      where: { code: item.code },
    });

    if (existing) {
      await prisma.skinType.update({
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
      await prisma.skinType.create({
        data: {
          id: generateUuidV7(),
          ...item,
        },
      });
      created++;
    }
  }

  return { entity: 'skin_types', total: SKIN_TYPES.length, created, updated };
}
