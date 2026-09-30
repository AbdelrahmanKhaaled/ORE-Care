import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

interface VariantInput {
  sku: string;
  sizeValue: number;
  sizeUnit: 'ML' | 'G';
  price: number;
  compareAtPrice?: number;
  quantityOnHand: number;
  lowStockThreshold?: number;
}

interface ProductSeedDef {
  brandSlug: string;
  categorySlug: string;
  name: string;
  slug: string;
  shortDescription: string;
  description: string;
  howToUse: string;
  ingredients: string;
  keyIngredient: string;
  status?: 'ACTIVE' | 'DRAFT';
  isFeatured?: boolean;
  images: { url: string; altText: string }[];
  variants: VariantInput[];
  skinTypeCodes: string[];
  concernCodes: string[];
  goalCodes: string[];
}

const PRODUCTS_DATA: ProductSeedDef[] = [
  // ---------------- CERAVE ----------------
  {
    brandSlug: 'cerave',
    categorySlug: 'cleansers',
    name: 'CeraVe Foaming Facial Cleanser',
    slug: 'cerave-foaming-facial-cleanser',
    shortDescription: 'Gentle foaming cleanser for normal-to-oily skin with 3 essential ceramides, niacinamide & hyaluronic acid.',
    description: 'Developed with dermatologists, CeraVe Foaming Facial Cleanser features 3 essential ceramides, hyaluronic acid, and niacinamide to help restore the skin barrier, attract hydration, and calm the skin without over-stripping.',
    howToUse: 'Wet skin with lukewarm water. Massage cleanser into skin in a gentle, circular motion. Rinse thoroughly.',
    ingredients: 'Aqua/Water, Cocamidopropyl Hydroxysultaine, Glycerin, Sodium Lauroyl Sarcosinate, Ceramide NP, Ceramide AP, Ceramide EOP, Niacinamide, Sodium Hyaluronate.',
    keyIngredient: 'Ceramides 1, 3, 6-II + Niacinamide',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=800&h=800&fit=crop&q=80', altText: 'CeraVe Foaming Cleanser Front View' },
      { url: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=800&h=800&fit=crop&q=80', altText: 'CeraVe Foaming Cleanser Texture' },
    ],
    variants: [
      { sku: 'CRV-FOAM-236', sizeValue: 236, sizeUnit: 'ML', price: 420, compareAtPrice: 470, quantityOnHand: 45, lowStockThreshold: 10 },
      { sku: 'CRV-FOAM-473', sizeValue: 473, sizeUnit: 'ML', price: 680, compareAtPrice: 750, quantityOnHand: 32, lowStockThreshold: 10 },
    ],
    skinTypeCodes: ['OILY', 'COMBINATION', 'NORMAL'],
    concernCodes: ['ACNE', 'LARGE_PORES'],
    goalCodes: ['OIL_CONTROL', 'CLEAR_SKIN'],
  },
  {
    brandSlug: 'cerave',
    categorySlug: 'cleansers',
    name: 'CeraVe Hydrating Facial Cleanser',
    slug: 'cerave-hydrating-facial-cleanser',
    shortDescription: 'Non-foaming lotion cleanser designed for normal-to-dry skin with MVE delivery technology.',
    description: 'A gentle face wash with ingredients like ceramides and hyaluronic acid that work to restore the skin natural barrier to help the skin lock in moisture.',
    howToUse: 'Wet skin with lukewarm water. Massage hydrating cleanser into skin in a gentle circular motion. Rinse clean.',
    ingredients: 'Aqua/Water, Glycerin, Cetearyl Alcohol, Ceramide NP, Ceramide AP, Ceramide EOP, Phytosphingosine, Cholesterol, Hyaluronic Acid.',
    keyIngredient: 'Hyaluronic Acid + MVE Delivery',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=800&h=800&fit=crop&q=80', altText: 'CeraVe Hydrating Cleanser' },
    ],
    variants: [
      { sku: 'CRV-HYDR-236', sizeValue: 236, sizeUnit: 'ML', price: 430, compareAtPrice: 480, quantityOnHand: 25, lowStockThreshold: 10 },
      { sku: 'CRV-HYDR-473', sizeValue: 473, sizeUnit: 'ML', price: 690, compareAtPrice: 760, quantityOnHand: 18, lowStockThreshold: 10 },
    ],
    skinTypeCodes: ['DRY', 'SENSITIVE', 'NORMAL'],
    concernCodes: ['DRYNESS', 'BARRIER_DAMAGE'],
    goalCodes: ['HYDRATION', 'SKIN_REPAIR'],
  },
  {
    brandSlug: 'cerave',
    categorySlug: 'cleansers',
    name: 'CeraVe SA Smoothing Cleanser',
    slug: 'cerave-sa-smoothing-cleanser',
    shortDescription: 'Salicylic acid smoothing cleanser for rough, bumpy, and blemish-prone skin textures.',
    description: 'Formulated with Salicylic Acid, this gentle cleanser exfoliates without disrupting the skin natural barrier, leaving skin feeling soft and smooth.',
    howToUse: 'Gently massage onto wet skin. Rinse thoroughly. Avoid eye area.',
    ingredients: 'Aqua/Water, Sodium Lauroyl Sarcosinate, Cocamidopropyl Hydroxysultaine, Glycerin, Niacinamide, Salicylic Acid, Gluconolactone, Ceramide NP.',
    keyIngredient: '0.5% Salicylic Acid + Ceramides',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=800&h=800&fit=crop&q=80', altText: 'CeraVe SA Cleanser' },
    ],
    variants: [
      { sku: 'CRV-SA-236', sizeValue: 236, sizeUnit: 'ML', price: 490, compareAtPrice: 550, quantityOnHand: 4, lowStockThreshold: 8 }, // LOW STOCK DEMO!
    ],
    skinTypeCodes: ['OILY', 'COMBINATION'],
    concernCodes: ['ACNE', 'LARGE_PORES'],
    goalCodes: ['CLEAR_SKIN', 'OIL_CONTROL'],
  },
  {
    brandSlug: 'cerave',
    categorySlug: 'moisturizers',
    name: 'CeraVe Moisturizing Cream',
    slug: 'cerave-moisturizing-cream',
    shortDescription: 'Rich, non-greasy moisturizing cream with 3 essential ceramides for 24-hour hydration.',
    description: 'Provides 24-hour hydration and helps restore the protective skin barrier with three essential ceramides (1, 3, 6-II) and MVE delivery technology.',
    howToUse: 'Apply liberally as often as needed, or as directed by a physician.',
    ingredients: 'Aqua/Water, Glycerin, Cetearyl Alcohol, Caprylic/Capric Triglyceride, Ceteareth-20, Petrolatum, Ceramide NP, Ceramide AP, Ceramide EOP, Dimethicone.',
    keyIngredient: '3 Essential Ceramides + Petrolatum',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1608248597359-009f45694c92?w=800&h=800&fit=crop&q=80', altText: 'CeraVe Moisturizing Cream Tub' },
    ],
    variants: [
      { sku: 'CRV-CREAM-177', sizeValue: 177, sizeUnit: 'ML', price: 380, compareAtPrice: 420, quantityOnHand: 30, lowStockThreshold: 10 },
      { sku: 'CRV-CREAM-454', sizeValue: 454, sizeUnit: 'G', price: 740, compareAtPrice: 820, quantityOnHand: 22, lowStockThreshold: 10 },
    ],
    skinTypeCodes: ['DRY', 'SENSITIVE'],
    concernCodes: ['DRYNESS', 'BARRIER_DAMAGE'],
    goalCodes: ['HYDRATION', 'SKIN_REPAIR'],
  },
  {
    brandSlug: 'cerave',
    categorySlug: 'moisturizers',
    name: 'CeraVe PM Facial Moisturizing Lotion',
    slug: 'cerave-pm-facial-moisturizing-lotion',
    shortDescription: 'Ultra-lightweight nighttime moisturizer with niacinamide and controlled moisture release.',
    description: 'Specifically formulated to moisturize sensitive skin that is normal to dry. Contains 3 essential ceramides and niacinamide to calm skin overnight.',
    howToUse: 'Apply liberally to face and neck at night, or as directed by a dermatologist.',
    ingredients: 'Aqua/Water, Glycerin, Caprylic/Capric Triglyceride, Niacinamide, Cetearyl Alcohol, Ceramide NP, Ceramide AP, Ceramide EOP, Sodium Hyaluronate.',
    keyIngredient: 'Niacinamide + Ceramides',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1608248597359-009f45694c92?w=800&h=800&fit=crop&q=80', altText: 'CeraVe PM Lotion' },
    ],
    variants: [
      { sku: 'CRV-PM-52', sizeValue: 52, sizeUnit: 'ML', price: 460, compareAtPrice: 510, quantityOnHand: 19, lowStockThreshold: 5 },
    ],
    skinTypeCodes: ['NORMAL', 'COMBINATION', 'DRY', 'SENSITIVE'],
    concernCodes: ['DRYNESS', 'REDNESS'],
    goalCodes: ['HYDRATION', 'SOOTHING'],
  },
  {
    brandSlug: 'cerave',
    categorySlug: 'sunscreen',
    name: 'CeraVe AM Facial Moisturizing Lotion SPF 50',
    slug: 'cerave-am-facial-moisturizing-lotion-spf-50',
    shortDescription: 'Daily broad spectrum sunscreen moisturizer with microfine zinc oxide and ceramides.',
    description: 'A morning skincare multitasker, featuring broad spectrum SPF 50 sunscreen along with 3 essential ceramides and hydrating hyaluronic acid.',
    howToUse: 'Apply liberally 15 minutes before sun exposure. Reapply at least every 2 hours.',
    ingredients: 'Homosalate, Octisalate, Octocrylene, Zinc Oxide, Ceramide NP, Ceramide AP, Niacinamide, Sodium Hyaluronate.',
    keyIngredient: 'Zinc Oxide SPF 50 + Ceramides',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=800&h=800&fit=crop&q=80', altText: 'CeraVe AM SPF 50' },
    ],
    variants: [
      { sku: 'CRV-AM-52', sizeValue: 52, sizeUnit: 'ML', price: 540, compareAtPrice: 600, quantityOnHand: 28, lowStockThreshold: 8 },
    ],
    skinTypeCodes: ['NORMAL', 'DRY', 'COMBINATION'],
    concernCodes: ['AGING', 'DRYNESS'],
    goalCodes: ['ANTI_AGING', 'HYDRATION'],
  },
  {
    brandSlug: 'cerave',
    categorySlug: 'serums',
    name: 'CeraVe Skin Renewing Retinol Serum',
    slug: 'cerave-skin-renewing-retinol-serum',
    shortDescription: 'Gentle encapsulated retinol serum that improves fine lines and improves skin texture.',
    description: 'Designed to help diminish the appearance of fine lines and wrinkles while also supporting the skin barrier with 3 essential ceramides and hyaluronic acid.',
    howToUse: 'Apply in small dots where needed around the face and gently smooth until thoroughly absorbed. Use nightly.',
    ingredients: 'Aqua/Water, Glycerin, Caprylic/Capric Triglyceride, Potassium Cetyl Phosphate, Hydrogenated Palm Glycerides, Retinol, Ceramide NP, Ceramide AP.',
    keyIngredient: 'Encapsulated Retinol + Chicory Root',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=800&h=800&fit=crop&q=80', altText: 'CeraVe Skin Renewing Retinol' },
    ],
    variants: [
      { sku: 'CRV-RET-30', sizeValue: 30, sizeUnit: 'ML', price: 620, compareAtPrice: 700, quantityOnHand: 15, lowStockThreshold: 5 },
    ],
    skinTypeCodes: ['NORMAL', 'DRY', 'COMBINATION'],
    concernCodes: ['AGING', 'WRINKLES'],
    goalCodes: ['ANTI_AGING'],
  },
  {
    brandSlug: 'cerave',
    categorySlug: 'treatments',
    name: 'CeraVe Resurfacing Retinol Serum',
    slug: 'cerave-resurfacing-retinol-serum',
    shortDescription: 'Post-acne mark treatment with encapsulated retinol, licorice root extract, and niacinamide.',
    description: 'Helps smooth your skin texture by reducing the appearance of post-acne marks, minimizing the look of pores and improving your skin surface.',
    howToUse: 'Apply evenly to face daily. Avoid contact with eyes and lips. If discomfort occurs during the first application, space out applications.',
    ingredients: 'Aqua/Water, Propanediol, Dimethicone, Cetearyl Ethylhexanoate, Niacinamide, Retinol, Glycyrrhiza Glabra (Licorice) Root Extract, Ceramide NP.',
    keyIngredient: 'Retinol + Licorice Root Extract',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&h=800&fit=crop&q=80', altText: 'CeraVe Resurfacing Retinol' },
    ],
    variants: [
      { sku: 'CRV-RESURF-30', sizeValue: 30, sizeUnit: 'ML', price: 650, compareAtPrice: 720, quantityOnHand: 2, lowStockThreshold: 5 }, // LOW STOCK DEMO!
    ],
    skinTypeCodes: ['OILY', 'COMBINATION'],
    concernCodes: ['ACNE', 'DARK_SPOTS', 'PIGMENTATION'],
    goalCodes: ['CLEAR_SKIN', 'BRIGHTENING'],
  },

  // ---------------- LA ROCHE POSAY ----------------
  {
    brandSlug: 'la-roche-posay',
    categorySlug: 'cleansers',
    name: 'La Roche-Posay Effaclar Purifying Foaming Gel',
    slug: 'lrp-effaclar-purifying-foaming-gel',
    shortDescription: 'Gentle oily skin foaming face wash formulated with zinc pidolate to eliminate excess sebum.',
    description: 'A facial wash for oily skin that gently cleanses impurities and reduces sebum production without over-drying, leaving skin clean, clear, and fresh.',
    howToUse: 'Lather cleanser in the hands with warm water. Apply to the face by gently massaging the skin. Rinse thoroughly.',
    ingredients: 'Aqua/Water, Sodium Laureth Sulfate, PEG-8, Coco-Betaine, Hexylene Glycol, Sodium Chloride, PEG-120 Methyl Glucose Dioleate, Zinc PCA.',
    keyIngredient: 'Thermal Spring Water + Zinc PCA',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=800&h=800&fit=crop&q=80', altText: 'Effaclar Foaming Gel Bottle' },
    ],
    variants: [
      { sku: 'LRP-EFF-200', sizeValue: 200, sizeUnit: 'ML', price: 580, compareAtPrice: 650, quantityOnHand: 34, lowStockThreshold: 10 },
      { sku: 'LRP-EFF-400', sizeValue: 400, sizeUnit: 'ML', price: 890, compareAtPrice: 990, quantityOnHand: 20, lowStockThreshold: 8 },
    ],
    skinTypeCodes: ['OILY', 'COMBINATION'],
    concernCodes: ['ACNE', 'LARGE_PORES'],
    goalCodes: ['OIL_CONTROL', 'CLEAR_SKIN'],
  },
  {
    brandSlug: 'la-roche-posay',
    categorySlug: 'treatments',
    name: 'La Roche-Posay Effaclar Duo+ M Anti-Imperfections',
    slug: 'lrp-effaclar-duo-plus-m',
    shortDescription: 'Triple-action anti-blemish treatment targeting stubborn spots, marks, and recurrence.',
    description: 'Powered by microbiome science with Phylobioma active ingredient to target Phylotype IA1, reducing spots, blackheads, and post-acne marks significantly in 8 hours.',
    howToUse: 'Take a small amount of cream. Apply to the whole face morning and/or evening after cleansing.',
    ingredients: 'Aqua/Water, Glycerin, Dimethicone, Isocetyl Stearate, Niacinamide, Isopropyl Lauroyl Sarcosinate, Silica, Ammonium Polyacryloyldimethyl Taurate, Phylobioma.',
    keyIngredient: 'Phylobioma + Procerad + Niacinamide',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&h=800&fit=crop&q=80', altText: 'Effaclar Duo+ M Tube' },
    ],
    variants: [
      { sku: 'LRP-DUO-40', sizeValue: 40, sizeUnit: 'ML', price: 690, compareAtPrice: 770, quantityOnHand: 42, lowStockThreshold: 10 },
    ],
    skinTypeCodes: ['OILY', 'COMBINATION'],
    concernCodes: ['ACNE', 'DARK_SPOTS', 'PIGMENTATION'],
    goalCodes: ['CLEAR_SKIN', 'BRIGHTENING'],
  },
  {
    brandSlug: 'la-roche-posay',
    categorySlug: 'moisturizers',
    name: 'La Roche-Posay Cicaplast Baume B5+ Ultra-Repairing',
    slug: 'lrp-cicaplast-baume-b5-plus',
    shortDescription: 'Multi-purpose soothing repairing balm for irritated, damaged, or post-procedure skin.',
    description: 'Enriched with Tribioma (a unique prebiotic complex), Madecassoside, and 5% Panthenol to immediately soothe, protect, and accelerate epidermal barrier repair.',
    howToUse: 'Apply twice daily to pre-washed and dried skin. Can be applied to body, face, and lips. Avoid eye contour.',
    ingredients: 'Aqua/Water, Hydrogenated Polyisobutene, Dimethicone, Glycerin, Butyrospermum Parkii Butter, Panthenol, Propanediol, Madecassoside, Tribioma.',
    keyIngredient: '5% Panthenol + Madecassoside + Tribioma',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1608248597359-009f45694c92?w=800&h=800&fit=crop&q=80', altText: 'Cicaplast Baume B5+ Tube' },
    ],
    variants: [
      { sku: 'LRP-CICA-40', sizeValue: 40, sizeUnit: 'ML', price: 480, compareAtPrice: 530, quantityOnHand: 50, lowStockThreshold: 12 },
      { sku: 'LRP-CICA-100', sizeValue: 100, sizeUnit: 'ML', price: 820, compareAtPrice: 900, quantityOnHand: 28, lowStockThreshold: 8 },
    ],
    skinTypeCodes: ['SENSITIVE', 'DRY', 'NORMAL', 'COMBINATION'],
    concernCodes: ['REDNESS', 'BARRIER_DAMAGE', 'DRYNESS'],
    goalCodes: ['SOOTHING', 'SKIN_REPAIR'],
  },
  {
    brandSlug: 'la-roche-posay',
    categorySlug: 'serums',
    name: 'La Roche-Posay Hyalu B5 Hyaluronic Acid Serum',
    slug: 'lrp-hyalu-b5-serum',
    shortDescription: 'Anti-wrinkle concentrate that replumps sensitive skin and repairs the moisture barrier.',
    description: 'Formulated with two types of pure Hyaluronic Acid and Vitamin B5. Plumps skin in 4 hours, visibly reduces wrinkles, and repairs skin barrier.',
    howToUse: 'Fill dropper with serum and apply 3-4 drops in the morning and evening on face and neck.',
    ingredients: 'Aqua/Water, Glycerin, Alcohol Denat., Propylene Glycol, Panthenol, Pentylene Glycol, Dimethicone, PEG-6 Caprylic/Capric Glycerides, Sodium Hyaluronate.',
    keyIngredient: 'Pure Hyaluronic Acid + Vitamin B5',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=800&h=800&fit=crop&q=80', altText: 'Hyalu B5 Dropper' },
    ],
    variants: [
      { sku: 'LRP-HYALU-30', sizeValue: 30, sizeUnit: 'ML', price: 920, compareAtPrice: 1050, quantityOnHand: 24, lowStockThreshold: 6 },
      { sku: 'LRP-HYALU-50', sizeValue: 50, sizeUnit: 'ML', price: 1350, compareAtPrice: 1500, quantityOnHand: 14, lowStockThreshold: 5 },
    ],
    skinTypeCodes: ['NORMAL', 'DRY', 'SENSITIVE'],
    concernCodes: ['DRYNESS', 'WRINKLES', 'AGING'],
    goalCodes: ['HYDRATION', 'ANTI_AGING'],
  },
  {
    brandSlug: 'la-roche-posay',
    categorySlug: 'sunscreen',
    name: 'La Roche-Posay Anthelios UVMune 400 Invisible Fluid SPF50+',
    slug: 'lrp-anthelios-uvmune-400-invisible-fluid',
    shortDescription: 'Ultimate broad-spectrum sunscreen protecting against ultra-long UVA rays with an invisible finish.',
    description: 'With the revolutionary Mexoryl 400 filter, this fluid delivers supreme broad-spectrum protection against insidious ultra-long UVA rays (380-400nm). Non-greasy, non-sticky, invisible on all skin tones.',
    howToUse: 'Shake vigorously before use. Apply liberally 20 minutes before sun exposure. Reapply frequently.',
    ingredients: 'Aqua/Water, Alcohol Denat., Triethyl Citrate, Diisopropyl Sebacate, Silica, Ethylhexyl Salicylate, Bis-Ethylhexyloxyphenol Methoxyphenyl Triazine, Mexoryl 400.',
    keyIngredient: 'Mexoryl 400 UV Filter',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=800&h=800&fit=crop&q=80', altText: 'Anthelios UVMune 400 Fluid' },
    ],
    variants: [
      { sku: 'LRP-ANTH-50', sizeValue: 50, sizeUnit: 'ML', price: 790, compareAtPrice: 880, quantityOnHand: 60, lowStockThreshold: 15 },
    ],
    skinTypeCodes: ['NORMAL', 'COMBINATION', 'SENSITIVE', 'DRY', 'OILY'],
    concernCodes: ['AGING', 'PIGMENTATION'],
    goalCodes: ['ANTI_AGING', 'BRIGHTENING'],
  },
  {
    brandSlug: 'la-roche-posay',
    categorySlug: 'sunscreen',
    name: 'La Roche-Posay Anthelios Oil Correct SPF50+',
    slug: 'lrp-anthelios-oil-correct-spf-50',
    shortDescription: 'Daily photoprotection mattifying gel-cream that reduces pores and corrects imperfections.',
    description: 'Enriched with Salicylic Acid, Niacinamide, and Zinc, this sunscreen offers 12-hour mattifying efficacy while correcting imperfections and shielding from photo-aging.',
    howToUse: 'Apply evenly on face and neck every morning as the last step in your routine.',
    ingredients: 'Aqua/Water, Silica, Isopropyl Myristate, Isopropyl Lauroyl Sarcosinate, Ethylhexyl Triazone, Niacinamide, Salicylic Acid, Zinc PCA.',
    keyIngredient: 'Salicylic Acid + Niacinamide + Zinc',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=800&h=800&fit=crop&q=80', altText: 'Anthelios Oil Correct Tube' },
    ],
    variants: [
      { sku: 'LRP-OILCORR-50', sizeValue: 50, sizeUnit: 'ML', price: 820, compareAtPrice: 910, quantityOnHand: 22, lowStockThreshold: 6 },
    ],
    skinTypeCodes: ['OILY', 'COMBINATION'],
    concernCodes: ['ACNE', 'LARGE_PORES'],
    goalCodes: ['OIL_CONTROL', 'CLEAR_SKIN'],
  },
  {
    brandSlug: 'la-roche-posay',
    categorySlug: 'serums',
    name: 'La Roche-Posay Pure Niacinamide 10 Serum',
    slug: 'lrp-pure-niacinamide-10-serum',
    shortDescription: 'Multi-action dark spot clarifying serum with 10% pure Niacinamide and Hyaluronic Acid.',
    description: 'Formulated with 10% pure Niacinamide to even skin tone, combat hyperpigmentation, and brighten complexion while soothing and boosting elasticity.',
    howToUse: 'Apply 3-4 drops morning and evening to face, neck, and hands.',
    ingredients: 'Aqua/Water, Niacinamide, Glycerin, Alcohol Denat., Hydroxyethylpiperazine Ethane Sulfonic Acid, Dimethicone, Isopropyl Lauroyl Sarcosinate.',
    keyIngredient: '10% Pure Niacinamide',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=800&h=800&fit=crop&q=80', altText: 'Pure Niacinamide 10 Bottle' },
    ],
    variants: [
      { sku: 'LRP-NIAC-30', sizeValue: 30, sizeUnit: 'ML', price: 990, compareAtPrice: 1100, quantityOnHand: 16, lowStockThreshold: 5 },
    ],
    skinTypeCodes: ['NORMAL', 'COMBINATION', 'OILY', 'SENSITIVE'],
    concernCodes: ['DARK_SPOTS', 'PIGMENTATION', 'UNEVEN_TONE'],
    goalCodes: ['BRIGHTENING', 'SOOTHING'],
  },
  {
    brandSlug: 'la-roche-posay',
    categorySlug: 'serums',
    name: 'La Roche-Posay Pure Vitamin C10 Serum',
    slug: 'lrp-pure-vitamin-c10-serum',
    shortDescription: 'Radiance antioxidant serum with 10% pure vitamin C, salicylic acid, and neurosensine.',
    description: 'Reveals sensitive skin full radiance. It corrects skin aging and improves skin quality, leaving skin feeling softer, more hydrated, and glowing.',
    howToUse: 'Apply in the morning on face and neck. Avoid eye contour area. Always follow with SPF sunscreen.',
    ingredients: 'Aqua/Water, Ascorbic Acid, Dimethicone, Glycerin, Alcohol Denat., Potassium Hydroxide, Polysilicone-11, Salicylic Acid, Sodium Hyaluronate.',
    keyIngredient: '10% Pure Vitamin C + Salicylic Acid',
    status: 'DRAFT', // Demo Draft product
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=800&h=800&fit=crop&q=80', altText: 'Pure Vitamin C10 Bottle' },
    ],
    variants: [
      { sku: 'LRP-VITC-30', sizeValue: 30, sizeUnit: 'ML', price: 1050, compareAtPrice: 1180, quantityOnHand: 12, lowStockThreshold: 5 },
    ],
    skinTypeCodes: ['NORMAL', 'COMBINATION', 'DRY'],
    concernCodes: ['UNEVEN_TONE', 'WRINKLES', 'AGING'],
    goalCodes: ['BRIGHTENING', 'ANTI_AGING'],
  },

  // ---------------- THE ORDINARY ----------------
  {
    brandSlug: 'the-ordinary',
    categorySlug: 'serums',
    name: 'The Ordinary Niacinamide 10% + Zinc 1%',
    slug: 'the-ordinary-niacinamide-10-zinc-1',
    shortDescription: 'High-strength vitamin and mineral blemish formula for oil regulation and texture smoothing.',
    description: 'A universal serum for blemish-prone skin that balances sebum activity and smooths skin texture. Backed by zinc PCA to visibly minimize oil shine.',
    howToUse: 'Apply to entire face morning and evening before heavier creams.',
    ingredients: 'Aqua/Water, Niacinamide, Pentylene Glycol, Zinc PCA, Dimethyl Isosorbide, Tamarindus Indica Seed Gum, Xanthan Gum, Isoceteth-20, Ethoxydiglycol.',
    keyIngredient: '10% Niacinamide + 1% Zinc PCA',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1608248597359-009f45694c92?w=800&h=800&fit=crop&q=80', altText: 'The Ordinary Niacinamide Dropper' },
    ],
    variants: [
      { sku: 'ORD-NIA-30', sizeValue: 30, sizeUnit: 'ML', price: 340, compareAtPrice: 390, quantityOnHand: 65, lowStockThreshold: 15 },
      { sku: 'ORD-NIA-60', sizeValue: 60, sizeUnit: 'ML', price: 560, compareAtPrice: 630, quantityOnHand: 38, lowStockThreshold: 10 },
    ],
    skinTypeCodes: ['OILY', 'COMBINATION'],
    concernCodes: ['ACNE', 'LARGE_PORES'],
    goalCodes: ['OIL_CONTROL', 'CLEAR_SKIN'],
  },
  {
    brandSlug: 'the-ordinary',
    categorySlug: 'serums',
    name: 'The Ordinary Hyaluronic Acid 2% + B5',
    slug: 'the-ordinary-hyaluronic-acid-2-b5',
    shortDescription: 'Multi-depth hydration support formula with ultra-pure vegan hyaluronic acid.',
    description: 'Combines low-, medium- and high-molecular weight hyaluronic acid alongside a next-generation HA crosspolymer for multi-depth moisture delivery.',
    howToUse: 'Apply a few drops to face morning and evening prior to creams. Best applied on damp skin.',
    ingredients: 'Aqua/Water, Sodium Hyaluronate, Pentylene Glycol, Propanediol, Sodium Hyaluronate Crosspolymer, Panthenol, Ahnfeltia Concinna Extract.',
    keyIngredient: '2% Hyaluronic Acid + Provitamin B5',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=800&h=800&fit=crop&q=80', altText: 'The Ordinary HA Bottle' },
    ],
    variants: [
      { sku: 'ORD-HA-30', sizeValue: 30, sizeUnit: 'ML', price: 350, compareAtPrice: 400, quantityOnHand: 55, lowStockThreshold: 12 },
      { sku: 'ORD-HA-60', sizeValue: 60, sizeUnit: 'ML', price: 580, compareAtPrice: 650, quantityOnHand: 3, lowStockThreshold: 8 }, // LOW STOCK DEMO!
    ],
    skinTypeCodes: ['DRY', 'NORMAL', 'SENSITIVE', 'COMBINATION'],
    concernCodes: ['DRYNESS'],
    goalCodes: ['HYDRATION'],
  },
  {
    brandSlug: 'the-ordinary',
    categorySlug: 'treatments',
    name: 'The Ordinary AHA 30% + BHA 2% Peeling Solution',
    slug: 'the-ordinary-aha-30-bha-2-peeling-solution',
    shortDescription: '10-minute exfoliating facial peeling mask targeting dullness, uneven texture, and blemishes.',
    description: 'Alpha hydroxy acids (AHA) exfoliate the skin topmost layer for a brighter, more even appearance. Beta hydroxy acids (BHA) deeply clear pore congestion.',
    howToUse: 'Clean face and wait for skin to dry. Do not use on wet skin. Apply evenly across face and neck using fingertips. Leave on for no more than 10 minutes. Rinse with lukewarm water.',
    ingredients: 'Glycolic Acid, Aqua/Water, Aloe Barbadensis Leaf Water, Sodium Hydroxide, Daucus Carota Sativa Extract, Propanediol, Salicylic Acid, Lactic Acid, Tartaric Acid.',
    keyIngredient: '30% Alpha Hydroxy Acid + 2% Salicylic Acid',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&h=800&fit=crop&q=80', altText: 'The Ordinary Peeling Solution Red Bottle' },
    ],
    variants: [
      { sku: 'ORD-PEEL-30', sizeValue: 30, sizeUnit: 'ML', price: 420, compareAtPrice: 480, quantityOnHand: 48, lowStockThreshold: 10 },
    ],
    skinTypeCodes: ['OILY', 'COMBINATION', 'NORMAL'],
    concernCodes: ['ACNE', 'UNEVEN_TONE', 'LARGE_PORES'],
    goalCodes: ['BRIGHTENING', 'CLEAR_SKIN'],
  },
  {
    brandSlug: 'the-ordinary',
    categorySlug: 'treatments',
    name: 'The Ordinary Glycolic Acid 7% Toning Solution',
    slug: 'the-ordinary-glycolic-acid-7-toning-solution',
    shortDescription: 'Exfoliating toner that gently resurfaces skin to promote radiant luminosity and clear texture.',
    description: 'Offers gentle exfoliation for improved skin radiance and visible clarity. The formula also improves the appearance of skin texture with continued use.',
    howToUse: 'Use ideally in the evening, no more frequently than once daily. After cleaning, saturate a cotton pad and sweep across face and neck.',
    ingredients: 'Aqua/Water, Glycolic Acid, Rosa Damascena Flower Water, Centaurea Cyanus Flower Water, Aloe Barbadensis Leaf Water, Propanediol, Glycerin, Tasmannia Lanceolata.',
    keyIngredient: '7% Glycolic Acid + Tasmanian Pepperberry',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&h=800&fit=crop&q=80', altText: 'Glycolic Acid Bottle' },
    ],
    variants: [
      { sku: 'ORD-GLYC-240', sizeValue: 240, sizeUnit: 'ML', price: 590, compareAtPrice: 670, quantityOnHand: 31, lowStockThreshold: 8 },
    ],
    skinTypeCodes: ['NORMAL', 'COMBINATION', 'OILY'],
    concernCodes: ['UNEVEN_TONE', 'PIGMENTATION', 'DARK_SPOTS'],
    goalCodes: ['BRIGHTENING'],
  },
  {
    brandSlug: 'the-ordinary',
    categorySlug: 'moisturizers',
    name: 'The Ordinary Natural Moisturizing Factors + HA',
    slug: 'the-ordinary-natural-moisturizing-factors-ha',
    shortDescription: 'Non-greasy surface hydration moisturizer delivering essential amino acids and lipids.',
    description: 'Natural Moisturizing Factors (NMF) keep the outer layer of the skin protected and well-hydrated. NMF are made up of multiple amino acids, fatty acids, and hyaluronic acid.',
    howToUse: 'Apply after serums as needed for effective surface hydration.',
    ingredients: 'Aqua/Water, Caprylic/Capric Triglyceride, Cetyl Alcohol, Propanediol, Stearyl Alcohol, Glycerin, Sodium Hyaluronate, Arginine, Aspartic Acid, Glycine.',
    keyIngredient: 'Amino Acids + Dermal Lipids + HA',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1608248597359-009f45694c92?w=800&h=800&fit=crop&q=80', altText: 'The Ordinary NMF Tube' },
    ],
    variants: [
      { sku: 'ORD-NMF-30', sizeValue: 30, sizeUnit: 'ML', price: 320, compareAtPrice: 360, quantityOnHand: 40, lowStockThreshold: 10 },
      { sku: 'ORD-NMF-100', sizeValue: 100, sizeUnit: 'ML', price: 540, compareAtPrice: 610, quantityOnHand: 24, lowStockThreshold: 8 },
    ],
    skinTypeCodes: ['NORMAL', 'DRY', 'SENSITIVE', 'COMBINATION'],
    concernCodes: ['DRYNESS'],
    goalCodes: ['HYDRATION', 'SKIN_REPAIR'],
  },
  {
    brandSlug: 'the-ordinary',
    categorySlug: 'treatments',
    name: 'The Ordinary Retinol 0.5% in Squalane',
    slug: 'the-ordinary-retinol-05-in-squalane',
    shortDescription: 'Moderate-strength anti-aging serum suspended in hydrating squalane oil.',
    description: 'A water-free solution containing 0.5% pure Retinol to reduce the appearance of fine lines, photodamage, and general skin aging.',
    howToUse: 'Apply a small amount to face in the PM as part of your skincare regimen, after water-based serums but before heavier treatments.',
    ingredients: 'Squalane, Caprylic/Capric Triglyceride, Simmondsia Chinensis Seed Oil, Retinol, Solanum Lycopersicum Fruit Extract, Rosmarinus Officinalis Leaf Extract.',
    keyIngredient: '0.5% Pure Retinol + Plant Squalane',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&h=800&fit=crop&q=80', altText: 'The Ordinary Retinol Bottle' },
    ],
    variants: [
      { sku: 'ORD-RET-30', sizeValue: 30, sizeUnit: 'ML', price: 390, compareAtPrice: 440, quantityOnHand: 22, lowStockThreshold: 6 },
    ],
    skinTypeCodes: ['NORMAL', 'DRY', 'COMBINATION'],
    concernCodes: ['AGING', 'WRINKLES'],
    goalCodes: ['ANTI_AGING'],
  },
  {
    brandSlug: 'the-ordinary',
    categorySlug: 'serums',
    name: 'The Ordinary Caffeine Solution 5% + EGCG',
    slug: 'the-ordinary-caffeine-solution-5-egcg',
    shortDescription: 'Targeted eye contour serum reducing dark circles, under-eye bags, and puffiness.',
    description: 'Formulated with an extremely high concentration of caffeine supplemented with highly-purified Epigallocatechin Gallatyl Glucoside (EGCG) from green tea leaves.',
    howToUse: 'Massage a small amount onto the eye contour morning and evening.',
    ingredients: 'Aqua/Water, Caffeine, Maltodextrin, Glycerin, Propanediol, Epigallocatechin Gallatyl Glucoside, Gallyl Glucoside, Hyaluronic Acid, Oxidized Glutathione.',
    keyIngredient: '5% Caffeine + Green Tea EGCG',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=800&h=800&fit=crop&q=80', altText: 'The Ordinary Caffeine Bottle' },
    ],
    variants: [
      { sku: 'ORD-CAFF-30', sizeValue: 30, sizeUnit: 'ML', price: 360, compareAtPrice: 410, quantityOnHand: 29, lowStockThreshold: 8 },
    ],
    skinTypeCodes: ['NORMAL', 'DRY', 'OILY', 'COMBINATION', 'SENSITIVE'],
    concernCodes: ['UNEVEN_TONE', 'DARK_SPOTS'],
    goalCodes: ['BRIGHTENING'],
  },
  {
    brandSlug: 'the-ordinary',
    categorySlug: 'cleansers',
    name: 'The Ordinary Squalane Cleanser',
    slug: 'the-ordinary-squalane-cleanser',
    shortDescription: 'Moisturizing balm-to-oil cleanser that gently dissolves facial makeup and impurities.',
    description: 'A gentle cleansing product formulated to target makeup removal whilst leaving the skin feeling smooth and moisturized with squalane and lipophilic esters.',
    howToUse: 'Rub cleanser between palms for 10-30 seconds until texture transforms into oil-like consistency. Massage into dry face and rinse with warm water.',
    ingredients: 'Squalane, Aqua/Water, Coco-Caprylate/Caprate, Glycerin, Sucrose Stearate, Ethyl Macadamiate, Caprylic/Capric Triglyceride, Hydrogenated Starch Hydrolysate.',
    keyIngredient: 'Plant-Derived Squalane',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=800&h=800&fit=crop&q=80', altText: 'Squalane Cleanser Tube' },
    ],
    variants: [
      { sku: 'ORD-SQUAL-50', sizeValue: 50, sizeUnit: 'ML', price: 380, compareAtPrice: 430, quantityOnHand: 35, lowStockThreshold: 8 },
      { sku: 'ORD-SQUAL-150', sizeValue: 150, sizeUnit: 'ML', price: 720, compareAtPrice: 800, quantityOnHand: 17, lowStockThreshold: 5 },
    ],
    skinTypeCodes: ['DRY', 'NORMAL', 'SENSITIVE'],
    concernCodes: ['DRYNESS'],
    goalCodes: ['HYDRATION', 'SKIN_REPAIR'],
  },

  // ---------------- BIODERMA ----------------
  {
    brandSlug: 'bioderma',
    categorySlug: 'cleansers',
    name: 'Bioderma Sensibio H2O Micellar Water',
    slug: 'bioderma-sensibio-h2o-micellar-water',
    shortDescription: 'The iconic dermatological micellar water that cleanses, removes makeup, and soothes sensitive skin.',
    description: 'Composed of micelles with exceptional cleansing and makeup removing properties, Sensibio H2O deeply cleanses the face morning and evening, thus preventing pollutants from penetrating.',
    howToUse: 'Soak a cotton pad with Sensibio H2O. Gently cleanse and/or remove makeup from your face and eyes. No rinsing required.',
    ingredients: 'Aqua/Water, PEG-6 Caprylic/Capric Glycerides, Fructooligosaccharides, Mannitol, Xylitol, Rhamnose, Cucumis Sativus (Cucumber) Fruit Extract, Propylene Glycol.',
    keyIngredient: 'Biomimetic Micelles + Cucumber Extract',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=800&h=800&fit=crop&q=80', altText: 'Sensibio H2O Bottle' },
    ],
    variants: [
      { sku: 'BIO-SEN-250', sizeValue: 250, sizeUnit: 'ML', price: 470, compareAtPrice: 530, quantityOnHand: 45, lowStockThreshold: 10 },
      { sku: 'BIO-SEN-500', sizeValue: 500, sizeUnit: 'ML', price: 750, compareAtPrice: 840, quantityOnHand: 33, lowStockThreshold: 10 },
    ],
    skinTypeCodes: ['SENSITIVE', 'NORMAL', 'DRY', 'COMBINATION'],
    concernCodes: ['REDNESS', 'BARRIER_DAMAGE'],
    goalCodes: ['SOOTHING', 'SKIN_REPAIR'],
  },
  {
    brandSlug: 'bioderma',
    categorySlug: 'cleansers',
    name: 'Bioderma Sebium Gel Moussant Actif',
    slug: 'bioderma-sebium-gel-moussant-actif',
    shortDescription: 'Intensive purifying foaming gel unclogging pores and clearing deep-set blackheads.',
    description: 'Combines a duo of smoothing active ingredients (Glycolic Acid + Salicylic Acid) that cleanses deep down, unblocks pores, and respects skin balance.',
    howToUse: 'Apply to wet skin. Lather and rinse thoroughly. Use morning and/or evening.',
    ingredients: 'Aqua/Water, Caprylyl/Capryl Glucoside, Propanediol, Glycerin, Zinc Gluconate, Salicylic Acid, Glycolic Acid, Sodium Hydroxide, Copper Sulfate.',
    keyIngredient: '1.8% Glycolic Acid + 1% Salicylic Acid',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=800&h=800&fit=crop&q=80', altText: 'Sebium Gel Moussant Actif' },
    ],
    variants: [
      { sku: 'BIO-SEB-200', sizeValue: 200, sizeUnit: 'ML', price: 540, compareAtPrice: 610, quantityOnHand: 27, lowStockThreshold: 8 },
    ],
    skinTypeCodes: ['OILY', 'COMBINATION'],
    concernCodes: ['ACNE', 'LARGE_PORES'],
    goalCodes: ['OIL_CONTROL', 'CLEAR_SKIN'],
  },
  {
    brandSlug: 'bioderma',
    categorySlug: 'moisturizers',
    name: 'Bioderma Atoderm Intensive Baume',
    slug: 'bioderma-atoderm-intensive-baume',
    shortDescription: 'Ultra-soothing, lipid-replenishing skin care for severe dryness, itching, and atopic skin.',
    description: 'Quickly stops itching and reduces the urge to scratch thanks to its anti-pruritus active ingredient PEA. Enriched with soothing and purifying agents, it instantly calms irritation.',
    howToUse: 'Apply once or twice a day to clean skin. Face and body.',
    ingredients: 'Aqua/Water, Glycerin, Paraffinum Liquidum, Helianthus Annuus Seed Oil, Behenyl Alcohol, Sucrose Stearate, Canola Oil, Hydroxyethyl Acrylate, PEA.',
    keyIngredient: 'Lipigenium + Skin Barrier Therapy',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1608248597359-009f45694c92?w=800&h=800&fit=crop&q=80', altText: 'Atoderm Intensive Baume' },
    ],
    variants: [
      { sku: 'BIO-ATO-200', sizeValue: 200, sizeUnit: 'ML', price: 620, compareAtPrice: 690, quantityOnHand: 30, lowStockThreshold: 8 },
      { sku: 'BIO-ATO-500', sizeValue: 500, sizeUnit: 'ML', price: 980, compareAtPrice: 1100, quantityOnHand: 18, lowStockThreshold: 5 },
    ],
    skinTypeCodes: ['DRY', 'SENSITIVE'],
    concernCodes: ['DRYNESS', 'REDNESS', 'BARRIER_DAMAGE'],
    goalCodes: ['SOOTHING', 'SKIN_REPAIR', 'HYDRATION'],
  },
  {
    brandSlug: 'bioderma',
    categorySlug: 'sunscreen',
    name: 'Bioderma Photoderm Max Aquafluide SPF50+',
    slug: 'bioderma-photoderm-max-aquafluide-spf-50',
    shortDescription: 'Dry-touch matte fluid offering very high sun defense with cellular bioprotection.',
    description: 'An exclusive combination of dermatological UVA/UVB filters and the Cellular Protection patent provides optimal protection against the harmful effects of UV rays and free radicals.',
    howToUse: 'Apply several times a day when exposed to the sun. Apply evenly and generously before exposure.',
    ingredients: 'Aqua/Water, Dicaprylyl Carbonate, Octocrylene, Methylene Bis-Benzotriazolyl Tetramethylbutylphenol, Butyl Methoxydibenzoylmethane, Glycerin, Silica.',
    keyIngredient: 'Cellular Bioprotection Patent',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=800&h=800&fit=crop&q=80', altText: 'Photoderm Aquafluide' },
    ],
    variants: [
      { sku: 'BIO-PHOTO-40', sizeValue: 40, sizeUnit: 'ML', price: 580, compareAtPrice: 650, quantityOnHand: 36, lowStockThreshold: 10 },
    ],
    skinTypeCodes: ['COMBINATION', 'OILY', 'NORMAL'],
    concernCodes: ['AGING', 'PIGMENTATION'],
    goalCodes: ['ANTI_AGING', 'OIL_CONTROL'],
  },
  {
    brandSlug: 'bioderma',
    categorySlug: 'treatments',
    name: 'Bioderma Pigmentbio C-Concentrate',
    slug: 'bioderma-pigmentbio-c-concentrate',
    shortDescription: 'High-potency brightening corrective concentrate targeting stubborn dark patches and melasma.',
    description: 'Inspired by leading dermatological treatments, LumiReveal Technology acts on every stage of melanin production to correct existing dark spots and prevent new ones from forming.',
    howToUse: 'Apply 5 drops every evening to face and neck after cleansing with Pigmentbio H2O. Use as a 1-month treatment.',
    ingredients: 'Aqua/Water, Propanediol, Glycolic Acid, Glycerin, Dipropylene Glycol, Propylheptyl Caprylate, Sodium Hydroxide, Ascorbyl Glucoside, Niacinamide, Salicylic Acid.',
    keyIngredient: 'Fresh Vitamin C + Glycolic Acid + LumiReveal',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&h=800&fit=crop&q=80', altText: 'Pigmentbio C-Concentrate' },
    ],
    variants: [
      { sku: 'BIO-PIGM-15', sizeValue: 15, sizeUnit: 'ML', price: 790, compareAtPrice: 890, quantityOnHand: 20, lowStockThreshold: 5 },
    ],
    skinTypeCodes: ['NORMAL', 'COMBINATION', 'DRY'],
    concernCodes: ['DARK_SPOTS', 'PIGMENTATION', 'UNEVEN_TONE'],
    goalCodes: ['BRIGHTENING'],
  },
  {
    brandSlug: 'bioderma',
    categorySlug: 'serums',
    name: 'Bioderma Hydrabio Serum',
    slug: 'bioderma-hydrabio-serum',
    shortDescription: 'Intense moisture generating concentrate generating continuous plumping hydration.',
    description: 'Every day, pollution, stress, and cold weather disrupt the skin cellular activity. Hydrabio Serum with Aquagenium patent re-teaches the skin to hydrate itself.',
    howToUse: 'Apply morning and/or evening on face and neck after cleansing and toning.',
    ingredients: 'Aqua/Water, Glycerin, Xylitol, Sodium Polyacrylate, Dimethicone, Cyclopentasiloxane, Trideceth-6, Disodium EDTA, Niacinamide, Pyrus Malus Fruit Extract.',
    keyIngredient: 'Aquagenium Patent + Hyaluronic Acid',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=800&h=800&fit=crop&q=80', altText: 'Hydrabio Serum Dropper' },
    ],
    variants: [
      { sku: 'BIO-HYDR-40', sizeValue: 40, sizeUnit: 'ML', price: 690, compareAtPrice: 770, quantityOnHand: 25, lowStockThreshold: 6 },
    ],
    skinTypeCodes: ['DRY', 'SENSITIVE', 'NORMAL'],
    concernCodes: ['DRYNESS'],
    goalCodes: ['HYDRATION', 'SKIN_REPAIR'],
  },

  // ---------------- EUCERIN ----------------
  {
    brandSlug: 'eucerin',
    categorySlug: 'serums',
    name: 'Eucerin Anti-Pigment Dual Serum',
    slug: 'eucerin-anti-pigment-dual-serum',
    shortDescription: 'Patented Thiamidol dual-chamber serum proven to reduce hyperpigmentation by up to 75%.',
    description: 'Brings together two serums that work in different ways: Thiamidol (an effective and patented ingredient that acts at the root cause of hyperpigmentation) and concentrated Hyaluronic Acid.',
    howToUse: 'Apply once a day (morning or evening) to a well-cleansed face, neck and décolleté. Gently massage into skin.',
    ingredients: 'Aqua, Alcohol Denat., Butylene Glycol, Glycerin, Octocrylene, Isopropyl Palmitate, Cetearyl Isononanoate, Distarch Phosphate, Isobutylamido Thiazolyl Resorcinol (Thiamidol).',
    keyIngredient: 'Patented Thiamidol + Concentrated HA',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&h=800&fit=crop&q=80', altText: 'Eucerin Anti-Pigment Dual Serum Dispenser' },
    ],
    variants: [
      { sku: 'EUC-DUAL-30', sizeValue: 30, sizeUnit: 'ML', price: 1150, compareAtPrice: 1290, quantityOnHand: 28, lowStockThreshold: 8 },
    ],
    skinTypeCodes: ['NORMAL', 'COMBINATION', 'DRY'],
    concernCodes: ['DARK_SPOTS', 'PIGMENTATION', 'UNEVEN_TONE'],
    goalCodes: ['BRIGHTENING', 'ANTI_AGING'],
  },
  {
    brandSlug: 'eucerin',
    categorySlug: 'moisturizers',
    name: 'Eucerin Anti-Pigment Day Cream SPF 30',
    slug: 'eucerin-anti-pigment-day-cream-spf-30',
    shortDescription: 'Moisturizing day cream with Thiamidol and UVA/UVB filters to prevent sun-induced spot formation.',
    description: 'Effectively reduces dark spots and prevents their re-appearance. SPF 30 and UVA protection prevents future sun-induced pigment spots from developing.',
    howToUse: 'Apply in the morning to a well-cleansed face, neck and décolleté. Gently massage into skin.',
    ingredients: 'Aqua, Glycerin, Homosalate, Alcohol Denat., Butyl Methoxydibenzoylmethane, Ethylhexyl Salicylate, Ethylhexyl Triazone, Thiamidol, Tapioca Starch.',
    keyIngredient: 'Thiamidol + SPF 30 UVA/UVB',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&h=800&fit=crop&q=80', altText: 'Anti-Pigment Day Cream Jar' },
    ],
    variants: [
      { sku: 'EUC-DAY-50', sizeValue: 50, sizeUnit: 'ML', price: 890, compareAtPrice: 990, quantityOnHand: 21, lowStockThreshold: 5 },
    ],
    skinTypeCodes: ['NORMAL', 'DRY', 'COMBINATION'],
    concernCodes: ['DARK_SPOTS', 'PIGMENTATION'],
    goalCodes: ['BRIGHTENING', 'ANTI_AGING'],
  },
  {
    brandSlug: 'eucerin',
    categorySlug: 'sunscreen',
    name: 'Eucerin Oil Control Dry Touch Sun Gel-Cream SPF 50+',
    slug: 'eucerin-oil-control-dry-touch-sun-gel-cream-spf-50',
    shortDescription: 'Advanced spectral technology sunscreen with 8-hour anti-shine oil control for acne-prone skin.',
    description: 'Tailored to oily and acne-prone skin types. Advanced Spectral Technology combines broadband and photostable UVA/UVB filters with L-Carnitine and lipid-absorbing pigments.',
    howToUse: 'Apply generously before sun exposure and reapply frequently, especially after swimming, perspiring, or toweling.',
    ingredients: 'Aqua, C12-15 Alkyl Benzoate, Alcohol Denat., Butyl Methoxydibenzoylmethane, Butylene Glycol Dicaprylate/Dicaprate, Ethylhexyl Triazone, L-Carnitine, Glycyrrhetinic Acid.',
    keyIngredient: 'L-Carnitine + Advanced Spectral Technology',
    status: 'ACTIVE',
    isFeatured: true,
    images: [
      { url: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&h=800&fit=crop&q=80', altText: 'Eucerin Oil Control Sun Gel-Cream' },
    ],
    variants: [
      { sku: 'EUC-OIL-50', sizeValue: 50, sizeUnit: 'ML', price: 750, compareAtPrice: 840, quantityOnHand: 44, lowStockThreshold: 10 },
    ],
    skinTypeCodes: ['OILY', 'COMBINATION'],
    concernCodes: ['ACNE', 'LARGE_PORES'],
    goalCodes: ['OIL_CONTROL', 'CLEAR_SKIN'],
  },
  {
    brandSlug: 'eucerin',
    categorySlug: 'cleansers',
    name: 'Eucerin DermoPurifyer Oil Control Cleansing Gel',
    slug: 'eucerin-dermopurifyer-oil-control-cleansing-gel',
    shortDescription: 'Soap-free, fragrance-free daily cleanser with 6% Ampho-Tensides for blemish-prone skin.',
    description: 'A non-comedogenic face wash for acne-prone skin. It gently eliminates excess sebum while removing dirt and make-up without drying.',
    howToUse: 'Use the cleansing gel as a first step in your skin care routine, twice daily. Lather with water and massage onto wet face.',
    ingredients: 'Aqua, Sodium Cocoamphoacetate, Propylene Glycol, Sodium Laureth Sulfate, Sodium Chloride, Citric Acid, Sodium Benzoate, Salicylic Acid.',
    keyIngredient: '6% Ampho-Tensides + Salicylic Acid',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&h=800&fit=crop&q=80', altText: 'DermoPurifyer Cleansing Gel' },
    ],
    variants: [
      { sku: 'EUC-DERM-200', sizeValue: 200, sizeUnit: 'ML', price: 490, compareAtPrice: 550, quantityOnHand: 32, lowStockThreshold: 8 },
      { sku: 'EUC-DERM-400', sizeValue: 400, sizeUnit: 'ML', price: 790, compareAtPrice: 880, quantityOnHand: 20, lowStockThreshold: 5 },
    ],
    skinTypeCodes: ['OILY', 'COMBINATION'],
    concernCodes: ['ACNE', 'LARGE_PORES'],
    goalCodes: ['OIL_CONTROL', 'CLEAR_SKIN'],
  },
  {
    brandSlug: 'eucerin',
    categorySlug: 'treatments',
    name: 'Eucerin Hyaluron-Filler Night Peeling & Serum',
    slug: 'eucerin-hyaluron-filler-night-peeling-serum',
    shortDescription: 'Dual-efficacy anti-aging overnight treatment exfoliating skin texture and replumping wrinkles.',
    description: 'A dual-action night serum that exfoliates and refines skin texture, promotes skin cell renewal, and plumps up even the deepest wrinkles with Glycolic and Lactic acids.',
    howToUse: 'Apply once a day in the evening to a well-cleansed face, neck and décolleté. Press the top of the dispenser in the middle to release the optimal combination of both formulas.',
    ingredients: 'Aqua, Glycerin, Alcohol Denat., Glycolic Acid, Dimethicone, Tapioca Starch, Cetearyl Alcohol, Glyceryl Stearate, Sodium Hyaluronate, Gluconolactone.',
    keyIngredient: 'AHA Complex + High & Low Molecular HA',
    status: 'ACTIVE',
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&h=800&fit=crop&q=80', altText: 'Hyaluron-Filler Night Peeling' },
    ],
    variants: [
      { sku: 'EUC-HYAL-30', sizeValue: 30, sizeUnit: 'ML', price: 980, compareAtPrice: 1100, quantityOnHand: 16, lowStockThreshold: 5 },
    ],
    skinTypeCodes: ['NORMAL', 'DRY', 'COMBINATION'],
    concernCodes: ['AGING', 'WRINKLES', 'UNEVEN_TONE'],
    goalCodes: ['ANTI_AGING', 'BRIGHTENING'],
  },
  {
    brandSlug: 'eucerin',
    categorySlug: 'moisturizers',
    name: 'Eucerin Aquaphor Soothing Skin Balm',
    slug: 'eucerin-aquaphor-soothing-skin-balm',
    shortDescription: 'Clinically proven water-free ointment that accelerates skin regeneration for very dry, cracked skin.',
    description: 'Creates a semi-occlusive, protective barrier over skin that supports the natural transfer of water vapor and oxygen to and from skin, allowing skin to breathe and strengthen its natural barrier.',
    howToUse: 'Apply as frequently as needed on affected areas. Do not apply on open, bleeding or wet wounds.',
    ingredients: 'Paraffinum Liquidum, Cera Microcristallina, Ceresin, Lanolin Alcohol, Panthenol, Glycerin, Bisabolol.',
    keyIngredient: 'Panthenol + Bisabolol + Glycerin',
    status: 'DRAFT', // Demo draft
    isFeatured: false,
    images: [
      { url: 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=800&h=800&fit=crop&q=80', altText: 'Aquaphor Soothing Skin Balm' },
    ],
    variants: [
      { sku: 'EUC-AQUA-45', sizeValue: 45, sizeUnit: 'ML', price: 340, compareAtPrice: 380, quantityOnHand: 25, lowStockThreshold: 6 },
      { sku: 'EUC-AQUA-220', sizeValue: 220, sizeUnit: 'ML', price: 680, compareAtPrice: 750, quantityOnHand: 14, lowStockThreshold: 4 },
    ],
    skinTypeCodes: ['DRY', 'SENSITIVE'],
    concernCodes: ['DRYNESS', 'BARRIER_DAMAGE'],
    goalCodes: ['SKIN_REPAIR', 'HYDRATION'],
  },
];

export async function seedProducts(prisma: PrismaClient) {
  // 1. Fetch reference maps
  const brands = await prisma.brand.findMany();
  const brandMap = new Map(brands.map((b) => [b.slug, b.id]));

  const categories = await prisma.category.findMany();
  const categoryMap = new Map(categories.map((c) => [c.slug, c.id]));

  const skinTypes = await prisma.skinType.findMany();
  const skinTypeMap = new Map(skinTypes.map((st) => [st.code, st.id]));

  const skinConcerns = await prisma.skinConcern.findMany();
  const skinConcernMap = new Map(skinConcerns.map((sc) => [sc.code, sc.id]));

  const beautyGoals = await prisma.beautyGoal.findMany();
  const beautyGoalMap = new Map(beautyGoals.map((bg) => [bg.code, bg.id]));

  let createdProducts = 0;
  let updatedProducts = 0;
  let createdVariants = 0;

  for (const def of PRODUCTS_DATA) {
    const brandId = brandMap.get(def.brandSlug);
    const categoryId = categoryMap.get(def.categorySlug);

    if (!brandId) {
      console.warn(`[seedProducts] Brand ${def.brandSlug} not found, skipping product ${def.slug}`);
      continue;
    }

    const existingProduct = await prisma.product.findUnique({
      where: { slug: def.slug },
      include: { variants: true },
    });

    let productId: string;

    if (existingProduct) {
      productId = existingProduct.id;
      await prisma.product.update({
        where: { id: productId },
        data: {
          name: def.name,
          brandId,
          shortDescription: def.shortDescription,
          description: def.description,
          howToUse: def.howToUse,
          ingredients: def.ingredients,
          keyIngredient: def.keyIngredient,
          status: def.status ?? 'ACTIVE',
          isFeatured: def.isFeatured ?? false,
          publishedAt: def.status === 'DRAFT' ? null : new Date(),
        },
      });
      updatedProducts++;
    } else {
      productId = generateUuidV7();
      await prisma.product.create({
        data: {
          id: productId,
          brandId,
          name: def.name,
          slug: def.slug,
          shortDescription: def.shortDescription,
          description: def.description,
          howToUse: def.howToUse,
          ingredients: def.ingredients,
          keyIngredient: def.keyIngredient,
          status: def.status ?? 'ACTIVE',
          isFeatured: def.isFeatured ?? false,
          publishedAt: def.status === 'DRAFT' ? null : new Date(),
        },
      });
      createdProducts++;
    }

    // Connect Category (via ProductCategory)
    if (categoryId) {
      const existingRel = await prisma.productCategory.findUnique({
        where: {
          productId_categoryId: { productId, categoryId },
        },
      });
      if (!existingRel) {
        await prisma.productCategory.create({
          data: { productId, categoryId },
        });
      }
    }

    // Connect Images
    for (let idx = 0; idx < def.images.length; idx++) {
      const img = def.images[idx]!;
      const existingImg = await prisma.productImage.findFirst({
        where: { productId, sortOrder: idx },
      });
      if (!existingImg) {
        await prisma.productImage.create({
          data: {
            id: generateUuidV7(),
            productId,
            url: img.url,
            altText: img.altText,
            sortOrder: idx,
            isPrimary: idx === 0,
          },
        });
      }
    }

    // Connect Skin Taxonomy relations
    for (const stCode of def.skinTypeCodes) {
      const skinTypeId = skinTypeMap.get(stCode);
      if (skinTypeId) {
        const existing = await prisma.productSkinType.findUnique({
          where: { productId_skinTypeId: { productId, skinTypeId } },
        });
        if (!existing) {
          await prisma.productSkinType.create({
            data: { productId, skinTypeId },
          });
        }
      }
    }

    for (const scCode of def.concernCodes) {
      const skinConcernId = skinConcernMap.get(scCode);
      if (skinConcernId) {
        const existing = await prisma.productSkinConcern.findUnique({
          where: { productId_skinConcernId: { productId, skinConcernId } },
        });
        if (!existing) {
          await prisma.productSkinConcern.create({
            data: { productId, skinConcernId },
          });
        }
      }
    }

    for (const bgCode of def.goalCodes) {
      const beautyGoalId = beautyGoalMap.get(bgCode);
      if (beautyGoalId) {
        const existing = await prisma.productBeautyGoal.findUnique({
          where: { productId_beautyGoalId: { productId, beautyGoalId } },
        });
        if (!existing) {
          await prisma.productBeautyGoal.create({
            data: { productId, beautyGoalId },
          });
        }
      }
    }

    // Seed Variants & Inventory
    for (const varDef of def.variants) {
      const existingVar = await prisma.productVariant.findUnique({
        where: { sku: varDef.sku },
      });

      let variantId: string;
      if (existingVar) {
        variantId = existingVar.id;
        await prisma.productVariant.update({
          where: { id: variantId },
          data: {
            price: varDef.price,
            compareAtPrice: varDef.compareAtPrice ?? null,
            sizeValue: varDef.sizeValue,
            sizeUnit: varDef.sizeUnit,
          },
        });
      } else {
        variantId = generateUuidV7();
        await prisma.productVariant.create({
          data: {
            id: variantId,
            productId,
            sku: varDef.sku,
            sizeValue: varDef.sizeValue,
            sizeUnit: varDef.sizeUnit,
            price: varDef.price,
            compareAtPrice: varDef.compareAtPrice ?? null,
            isActive: true,
          },
        });
        createdVariants++;
      }

      // Inventory record
      const existingInv = await prisma.inventory.findUnique({
        where: { variantId },
      });

      if (!existingInv) {
        await prisma.inventory.create({
          data: {
            variantId,
            quantityOnHand: varDef.quantityOnHand,
            lowStockThreshold: varDef.lowStockThreshold ?? 5,
          },
        });

        // Initial Restock movement
        await prisma.inventoryMovement.create({
          data: {
            id: generateUuidV7(),
            variantId,
            type: 'RESTOCK',
            quantityDelta: varDef.quantityOnHand,
            quantityAfter: varDef.quantityOnHand,
            note: 'Initial catalog onboarding stock',
          },
        });
      }
    }
  }

  return {
    entity: 'products',
    totalProducts: PRODUCTS_DATA.length,
    createdProducts,
    updatedProducts,
    createdVariants,
  };
}
