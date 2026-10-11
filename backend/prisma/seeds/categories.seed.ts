import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

export interface CategorySeedItem {
  name: string;
  slug: string;
  description: string;
  imageUrl: string;
  sortOrder: number;
  isActive: boolean;
}

export const DEMO_CATEGORIES: CategorySeedItem[] = [
  {
    name: 'Cleansers',
    slug: 'cleansers',
    description: 'Purifying foaming washes, gentle micellar waters, and soothing gel cleansers for daily skin preparation.',
    imageUrl: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=600&h=600&fit=crop&q=80',
    sortOrder: 1,
    isActive: true,
  },
  {
    name: 'Moisturizers',
    slug: 'moisturizers',
    description: 'Barrier-repair creams, lightweight lotions, and ceramide-infused hydration balms.',
    imageUrl: 'https://images.unsplash.com/photo-1612817288484-6f916006741a?w=600&h=600&fit=crop&q=80',
    sortOrder: 2,
    isActive: true,
  },
  {
    name: 'Serums',
    slug: 'serums',
    description: 'High-potency active formulations featuring hyaluronic acid, niacinamide, peptides, and vitamin C.',
    imageUrl: 'https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=600&h=600&fit=crop&q=80',
    sortOrder: 3,
    isActive: true,
  },
  {
    name: 'Sunscreen',
    slug: 'sunscreen',
    description: 'Broad-spectrum UVA/UVB mineral and chemical sunscreens with lightweight, non-comedogenic finishes.',
    imageUrl: 'https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=600&h=600&fit=crop&q=80',
    sortOrder: 4,
    isActive: true,
  },
  {
    name: 'Treatments',
    slug: 'treatments',
    description: 'Targeted clinical exfoliants, spot treatments, retinoids, and intensive restorative barrier pastes.',
    imageUrl: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=600&h=600&fit=crop&q=80',
    sortOrder: 5,
    isActive: true,
  },
];

export async function seedCategories(prisma: PrismaClient) {
  let created = 0;
  let updated = 0;

  for (const item of DEMO_CATEGORIES) {
    const existing = await prisma.category.findUnique({
      where: { slug: item.slug },
    });

    if (existing) {
      await prisma.category.update({
        where: { slug: item.slug },
        data: {
          name: item.name,
          description: item.description,
          imageUrl: item.imageUrl,
          sortOrder: item.sortOrder,
          isActive: item.isActive,
        },
      });
      updated++;
    } else {
      await prisma.category.create({
        data: {
          id: generateUuidV7(),
          ...item,
        },
      });
      created++;
    }
  }

  return { entity: 'categories', total: DEMO_CATEGORIES.length, created, updated };
}
