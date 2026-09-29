import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

export interface SeedResult {
  entity: string;
  total: number;
  created: number;
  updated: number;
}

const BEAUTY_GOALS = [
  {
    code: 'HYDRATION',
    name: 'Deep Hydration & Plumpness',
    sortOrder: 1,
    isActive: true,
  },
  {
    code: 'BRIGHTENING',
    name: 'Glass Skin & Radiant Glow',
    sortOrder: 2,
    isActive: true,
  },
  {
    code: 'ANTI_AGING',
    name: 'Firming & Youthful Elasticity',
    sortOrder: 3,
    isActive: true,
  },
  {
    code: 'OIL_CONTROL',
    name: 'Pore Minimizing & Oil Balance',
    sortOrder: 4,
    isActive: true,
  },
  {
    code: 'SKIN_REPAIR',
    name: 'Barrier Restoration & Defense',
    sortOrder: 5,
    isActive: true,
  },
  {
    code: 'SOOTHING',
    name: 'Calming Redness & Reactivity',
    sortOrder: 6,
    isActive: true,
  },
  {
    code: 'CLEAR_SKIN',
    name: 'Blemish Defense & Clarification',
    sortOrder: 7,
    isActive: true,
  },
];

export async function seedBeautyGoals(prisma: PrismaClient): Promise<SeedResult> {
  let created = 0;
  let updated = 0;

  for (const item of BEAUTY_GOALS) {
    const existing = await prisma.beautyGoal.findUnique({
      where: { code: item.code },
    });

    if (existing) {
      await prisma.beautyGoal.update({
        where: { code: item.code },
        data: {
          name: item.name,
          sortOrder: item.sortOrder,
          isActive: item.isActive,
        },
      });
      updated++;
    } else {
      await prisma.beautyGoal.create({
        data: {
          id: generateUuidV7(),
          ...item,
        },
      });
      created++;
    }
  }

  return { entity: 'beauty_goals', total: BEAUTY_GOALS.length, created, updated };
}
