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
    nameAr: 'ترطيب عميق وامتلاء',
    sortOrder: 1,
    isActive: true,
  },
  {
    code: 'BRIGHTENING',
    name: 'Glass Skin & Radiant Glow',
    nameAr: 'إشراقة ونضارة',
    sortOrder: 2,
    isActive: true,
  },
  {
    code: 'ANTI_AGING',
    name: 'Firming & Youthful Elasticity',
    nameAr: 'شد البشرة ومرونتها',
    sortOrder: 3,
    isActive: true,
  },
  {
    code: 'OIL_CONTROL',
    name: 'Pore Minimizing & Oil Balance',
    nameAr: 'تقليل المسام وتوازن الدهون',
    sortOrder: 4,
    isActive: true,
  },
  {
    code: 'SKIN_REPAIR',
    name: 'Barrier Restoration & Defense',
    nameAr: 'ترميم حاجز البشرة وحمايته',
    sortOrder: 5,
    isActive: true,
  },
  {
    code: 'SOOTHING',
    name: 'Calming Redness & Reactivity',
    nameAr: 'تهدئة الاحمرار والتهيج',
    sortOrder: 6,
    isActive: true,
  },
  {
    code: 'CLEAR_SKIN',
    name: 'Blemish Defense & Clarification',
    nameAr: 'الحد من الشوائب وصفاء البشرة',
    sortOrder: 7,
    isActive: true,
  },
];

export async function seedBeautyGoals(prisma: PrismaClient): Promise<SeedResult> {
  let created = 0;

  for (const item of BEAUTY_GOALS) {
    const existing = await prisma.beautyGoal.findUnique({
      where: { code: item.code },
    });

    // Create-only: admins manage these options in the dashboard, so a re-run must never undo their edits.
    if (!existing) {
      await prisma.beautyGoal.create({
        data: {
          id: generateUuidV7(),
          ...item,
          nameEn: item.name,
        },
      });
      created++;
    }
  }

  return { entity: 'beauty_goals', total: BEAUTY_GOALS.length, created, updated: 0 };
}
