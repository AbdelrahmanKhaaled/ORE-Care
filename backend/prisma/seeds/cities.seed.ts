import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

export interface SeedResult {
  entity: string;
  total: number;
  created: number;
  updated: number;
}

const CITIES = [
  {
    name: 'Cairo',
    sortOrder: 1,
    isActive: true,
  },
  {
    name: 'Giza',
    sortOrder: 2,
    isActive: true,
  },
  {
    name: 'Alexandria',
    sortOrder: 3,
    isActive: true,
  },
  {
    name: 'Qalyubia',
    sortOrder: 4,
    isActive: true,
  },
];

export async function seedCities(prisma: PrismaClient): Promise<SeedResult> {
  let created = 0;
  let updated = 0;

  for (const item of CITIES) {
    const existing = await prisma.city.findUnique({
      where: { name: item.name },
    });

    if (existing) {
      await prisma.city.update({
        where: { name: item.name },
        data: {
          sortOrder: item.sortOrder,
          isActive: item.isActive,
        },
      });
      updated++;
    } else {
      await prisma.city.create({
        data: {
          id: generateUuidV7(),
          ...item,
        },
      });
      created++;
    }
  }

  return { entity: 'cities', total: CITIES.length, created, updated };
}
