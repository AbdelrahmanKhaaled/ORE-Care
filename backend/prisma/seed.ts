import { disconnectPrisma, prisma } from '../src/database/prisma.js';
import { seedSkinTypes } from './seeds/skinTypes.seed.js';
import { seedSkinConcerns } from './seeds/skinConcerns.seed.js';
import { seedBeautyGoals } from './seeds/beautyGoals.seed.js';
import { seedCities } from './seeds/cities.seed.js';
import { seedAreas } from './seeds/areas.seed.js';
import { seedUsers } from './seeds/users.seed.js';
import { seedBrands } from './seeds/brands.seed.js';
import { seedCategories } from './seeds/categories.seed.js';
import { seedProducts } from './seeds/products.seed.js';
import { seedCustomerData } from './seeds/customerData.seed.js';
import { seedOrders } from './seeds/orders.seed.js';
import { seedReviews } from './seeds/reviews.seed.js';
import { seedNotifications } from './seeds/notifications.seed.js';
import { seedAppSettings } from './seeds/appSettings.seed.js';
import { seedPermissions } from './seeds/permissions.seed.js';

async function main(): Promise<void> {
  const startTime = Date.now();
  console.log('\n============================================================');
  console.log('   ORÈ CARE — Production-Grade Demo Database Seeder');
  console.log('============================================================\n');

  try {
    // 1. Master Skin Taxonomy
    console.log('[1/14] Seeding Skin Types...');
    const skinTypesResult = await seedSkinTypes(prisma);
    console.log(`       ✓ ${skinTypesResult.total} skin types processed (${skinTypesResult.created} created, ${skinTypesResult.updated} updated)`);

    console.log('[2/14] Seeding Skin Concerns...');
    const skinConcernsResult = await seedSkinConcerns(prisma);
    console.log(`       ✓ ${skinConcernsResult.total} skin concerns processed (${skinConcernsResult.created} created, ${skinConcernsResult.updated} updated)`);

    console.log('[3/14] Seeding Beauty Goals...');
    const beautyGoalsResult = await seedBeautyGoals(prisma);
    console.log(`       ✓ ${beautyGoalsResult.total} beauty goals processed (${beautyGoalsResult.created} created, ${beautyGoalsResult.updated} updated)`);

    // 2. Geography & Logistics
    console.log('[4/14] Seeding Cities...');
    const citiesResult = await seedCities(prisma);
    console.log(`       ✓ ${citiesResult.total} cities processed (${citiesResult.created} created, ${citiesResult.updated} updated)`);

    console.log('[5/14] Seeding Delivery Areas...');
    const areasResult = await seedAreas(prisma);
    console.log(`       ✓ ${areasResult.total} delivery areas processed (${areasResult.created} created, ${areasResult.updated} updated)`);

    // 3. User Accounts (1 Super Admin, 3 Admins, 20 Customers)
    console.log('[6/14] Seeding User Accounts & Profiles...');
    const usersResult = await seedUsers(prisma);
    console.log(`       ✓ ${usersResult.total} accounts secured (1 Super Admin [admin@orecare.com], ${usersResult.admins} Admins, ${usersResult.customers} Customers)`);

    // 4. Brands & Categories
    console.log('[7/14] Seeding Skincare Brands...');
    const brandsResult = await seedBrands(prisma);
    console.log(`       ✓ ${brandsResult.total} brands processed (CeraVe, La Roche-Posay, The Ordinary, Bioderma, Eucerin)`);

    console.log('[8/14] Seeding Catalog Categories...');
    const categoriesResult = await seedCategories(prisma);
    console.log(`       ✓ ${categoriesResult.total} categories processed (Cleansers, Moisturizers, Serums, Sunscreen, Treatments)`);

    // 5. Products, Variants & Inventory
    console.log('[9/14] Seeding Products, Variants & Stock Levels...');
    const productsResult = await seedProducts(prisma);
    console.log(`       ✓ ${productsResult.totalProducts} products seeded (${productsResult.createdVariants} active variants, low-stock alerts configured)`);

    // 6. Customer Skin Data & AI Diagnostics
    console.log('[10/14] Seeding Customer Skin Profiles & AI Telemetry...');
    const customerDataResult = await seedCustomerData(prisma);
    console.log(`        ✓ ${customerDataResult.processed} clinical AI analysis sessions and routine recommendations created`);

    // 7. Orders & Fulfillment
    console.log('[11/14] Seeding Demo Orders & Fulfillment Records...');
    const ordersResult = await seedOrders(prisma);
    console.log(`        ✓ ${ordersResult.total} demo orders created across lifecycle states (Pending, Confirmed, Preparing, Delivery, Delivered)`);

    // 8. Product Reviews
    console.log('[12/14] Seeding Product Reviews & Ratings...');
    const reviewsResult = await seedReviews(prisma);
    console.log(`        ✓ ${reviewsResult.total} verified product reviews processed (ratings 1-5, product scores recalculated)`);

    // 9. Customer Notifications
    console.log('[13/14] Seeding Customer Notifications...');
    const notifsResult = await seedNotifications(prisma);
    console.log(`        ✓ ${notifsResult.total} customer notifications generated (order updates, promotions, routine alerts)`);

    // 10. System Settings & Permissions
    console.log('[14/14] Seeding App Settings & Permission Catalog...');
    const superAdmin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' } });
    const settingsResult = await seedAppSettings(prisma, superAdmin?.id ?? null);
    const permissionsResult = await seedPermissions(prisma);
    console.log(`        ✓ ${settingsResult.total} settings + ${permissionsResult.total} permissions verified`);

    const elapsed = Date.now() - startTime;
    console.log('\n------------------------------------------------------------');
    console.log(`✨ Seeding completed successfully in ${elapsed}ms.`);
    console.log('------------------------------------------------------------\n');
  } catch (error) {
    console.error('\n❌ Seeding failed with error:', error);
    process.exitCode = 1;
  } finally {
    await disconnectPrisma();
  }
}

main();
