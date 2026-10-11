import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

export interface BrandSeedItem {
  name: string;
  slug: string;
  tagline: string;
  description: string;
  logoUrl: string;
  bannerUrl: string;
  sortOrder: number;
  isActive: boolean;
}

export const DEMO_BRANDS: BrandSeedItem[] = [
  {
    name: 'CeraVe',
    slug: 'cerave',
    tagline: 'Dermatologist developed',
    description: 'Formulated with three essential ceramides (1, 3, 6-II) to help restore and maintain the skin natural protective barrier.',
    logoUrl: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=200&h=200&fit=crop&crop=faces&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=1200&h=400&fit=crop&q=80',
    sortOrder: 1,
    isActive: true,
  },
  {
    name: 'COSRX',
    slug: 'cosrx',
    tagline: 'Korean Skincare',
    description: 'Effective skincare solutions with natural ingredients and minimal formulations.',
    logoUrl: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=200&h=200&fit=crop&crop=faces&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=1200&h=400&fit=crop&q=80',
    sortOrder: 2,
    isActive: true,
  },
  {
    name: 'VICHY',
    slug: 'vichy',
    tagline: 'Dermatological care',
    description: 'Strengthening skin health with Vichy Volcanic Water and clinical dermatological actives.',
    logoUrl: 'https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=200&h=200&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=1200&h=400&fit=crop&q=80',
    sortOrder: 3,
    isActive: true,
  },
  {
    name: 'The Ordinary',
    slug: 'the-ordinary',
    tagline: 'Clinical formulations',
    description: 'Targeted single-ingredient scientific treatments offering transparent active concentrations at accessible pricing.',
    logoUrl: 'https://images.unsplash.com/photo-1612817288484-6f916006741a?w=200&h=200&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1612817288484-6f916006741a?w=1200&h=400&fit=crop&q=80',
    sortOrder: 4,
    isActive: true,
  },
  {
    name: 'La Roche Posay',
    slug: 'la-roche-posay',
    tagline: 'Better life for sensitive skin',
    description: 'Thermal spring water-based dermo-cosmetic solutions clinically tested on allergic, reactive, and acne-prone skin types.',
    logoUrl: 'https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=200&h=200&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=1200&h=400&fit=crop&q=80',
    sortOrder: 5,
    isActive: true,
  },
  {
    name: 'Bioderma',
    slug: 'bioderma',
    tagline: 'Biology at the service of dermatology',
    description: 'Pioneers of micellar water, preserving skin biology through biomimetic ingredients and high dermatological safety.',
    logoUrl: 'https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=200&h=200&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=1200&h=400&fit=crop&q=80',
    sortOrder: 6,
    isActive: true,
  },
  {
    name: 'Eucerin',
    slug: 'eucerin',
    tagline: 'Medical skincare that works',
    description: 'Over 100 years of skin science delivering targeted remedies for hyperpigmentation, severe dryness, and eczema.',
    logoUrl: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=200&h=200&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=1200&h=400&fit=crop&q=80',
    sortOrder: 7,
    isActive: true,
  },
];

export async function seedBrands(prisma: PrismaClient) {
  let created = 0;
  let updated = 0;

  for (const item of DEMO_BRANDS) {
    const existing = await prisma.brand.findFirst({
      where: {
        OR: [{ slug: item.slug }, { name: item.name }],
      },
    });

    if (existing) {
      await prisma.brand.update({
        where: { id: existing.id },
        data: {
          name: item.name,
          slug: item.slug,
          tagline: item.tagline,
          description: item.description,
          logoUrl: item.logoUrl,
          bannerUrl: item.bannerUrl,
          sortOrder: item.sortOrder,
          isActive: item.isActive,
        },
      });
      updated++;
    } else {
      await prisma.brand.create({
        data: {
          id: generateUuidV7(),
          ...item,
        },
      });
      created++;
    }
  }

  return { entity: 'brands', total: DEMO_BRANDS.length, created, updated };
}
