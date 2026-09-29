import { Prisma } from '../../src/generated/prisma/client.js';
import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

export interface SeedResult {
  entity: string;
  total: number;
  created: number;
  updated: number;
}

interface AreaSeedDefinition {
  cityName: string;
  name: string;
  deliveryFee: number;
  isDeliverable: boolean;
  isActive: boolean;
}

const AREAS: AreaSeedDefinition[] = [
  // Cairo
  { cityName: 'Cairo', name: 'New Cairo (Tagamoa)', deliveryFee: 40.0, isDeliverable: true, isActive: true },
  { cityName: 'Cairo', name: 'Maadi', deliveryFee: 35.0, isDeliverable: true, isActive: true },
  { cityName: 'Cairo', name: 'Zamalek', deliveryFee: 35.0, isDeliverable: true, isActive: true },
  { cityName: 'Cairo', name: 'Heliopolis (Masr El Gedida)', deliveryFee: 35.0, isDeliverable: true, isActive: true },
  { cityName: 'Cairo', name: 'Nasr City', deliveryFee: 35.0, isDeliverable: true, isActive: true },
  { cityName: 'Cairo', name: 'El Shorouk', deliveryFee: 50.0, isDeliverable: true, isActive: true },
  { cityName: 'Cairo', name: 'Madinaty', deliveryFee: 50.0, isDeliverable: true, isActive: true },
  { cityName: 'Cairo', name: 'Downtown Cairo', deliveryFee: 35.0, isDeliverable: true, isActive: true },
  { cityName: 'Cairo', name: 'Mokattam', deliveryFee: 40.0, isDeliverable: true, isActive: true },

  // Giza
  { cityName: 'Giza', name: 'Dokki', deliveryFee: 35.0, isDeliverable: true, isActive: true },
  { cityName: 'Giza', name: 'Mohandessin', deliveryFee: 35.0, isDeliverable: true, isActive: true },
  { cityName: 'Giza', name: 'Sheikh Zayed City', deliveryFee: 45.0, isDeliverable: true, isActive: true },
  { cityName: 'Giza', name: '6th of October City', deliveryFee: 45.0, isDeliverable: true, isActive: true },
  { cityName: 'Giza', name: 'Haram', deliveryFee: 35.0, isDeliverable: true, isActive: true },
  { cityName: 'Giza', name: 'Faisal', deliveryFee: 35.0, isDeliverable: true, isActive: true },

  // Alexandria
  { cityName: 'Alexandria', name: 'Smouha', deliveryFee: 55.0, isDeliverable: true, isActive: true },
  { cityName: 'Alexandria', name: 'Gleem', deliveryFee: 55.0, isDeliverable: true, isActive: true },
  { cityName: 'Alexandria', name: 'Sidi Gaber', deliveryFee: 55.0, isDeliverable: true, isActive: true },
  { cityName: 'Alexandria', name: 'Montaza', deliveryFee: 60.0, isDeliverable: true, isActive: true },
  { cityName: 'Alexandria', name: 'Roushdy', deliveryFee: 55.0, isDeliverable: true, isActive: true },

  // Qalyubia
  { cityName: 'Qalyubia', name: 'Banha', deliveryFee: 60.0, isDeliverable: true, isActive: true },
  { cityName: 'Qalyubia', name: 'Shubra El Kheima', deliveryFee: 40.0, isDeliverable: true, isActive: true },
  { cityName: 'Qalyubia', name: 'Obour City', deliveryFee: 45.0, isDeliverable: true, isActive: true },
];

export async function seedAreas(prisma: PrismaClient): Promise<SeedResult> {
  let created = 0;
  let updated = 0;

  // Cache cities by name
  const allCities = await prisma.city.findMany();
  const cityMap = new Map<string, string>();
  for (const c of allCities) {
    cityMap.set(c.name, c.id);
  }

  for (const item of AREAS) {
    const cityId = cityMap.get(item.cityName);
    if (!cityId) {
      throw new Error(`Cannot seed area "${item.name}": City "${item.cityName}" not found.`);
    }

    const existing = await prisma.area.findUnique({
      where: {
        cityId_name: {
          cityId,
          name: item.name,
        },
      },
    });

    const feeDecimal = new Prisma.Decimal(item.deliveryFee.toFixed(2));

    if (existing) {
      await prisma.area.update({
        where: { id: existing.id },
        data: {
          deliveryFee: feeDecimal,
          isDeliverable: item.isDeliverable,
          isActive: item.isActive,
        },
      });
      updated++;
    } else {
      await prisma.area.create({
        data: {
          id: generateUuidV7(),
          cityId,
          name: item.name,
          deliveryFee: feeDecimal,
          isDeliverable: item.isDeliverable,
          isActive: item.isActive,
        },
      });
      created++;
    }
  }

  return { entity: 'areas', total: AREAS.length, created, updated };
}
