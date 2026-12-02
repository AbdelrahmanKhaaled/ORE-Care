import { disconnectPrisma, prisma } from '../src/database/prisma.js';
import { seedAppSettings } from './seeds/appSettings.seed.js';
import { seedAreas } from './seeds/areas.seed.js';
import { seedBeautyGoals } from './seeds/beautyGoals.seed.js';
import { seedCities } from './seeds/cities.seed.js';
import { seedPermissions } from './seeds/permissions.seed.js';
import { seedSkinConcerns } from './seeds/skinConcerns.seed.js';
import { seedSkinTypes } from './seeds/skinTypes.seed.js';
import { seedUsers } from './seeds/users.seed.js';

/**
 * Seeds application reference data only (taxonomy, geography, accounts, settings, permissions).
 *
 * The catalog (products, brands, categories, branches, stock) is owned by INBUCO and is imported by the ERP
 * synchronisation (`npm run erp:sync -w @ore-care/backend -- full` or POST /admin/erp/sync/full). No dummy catalog,
 * orders, reviews or customer telemetry is seeded any more.
 */
async function main(): Promise<void> {
  const startTime = Date.now();
  console.log('\n============================================================');
  console.log('   ORÈ CARE — Reference Data Seeder (catalog comes from INBUCO)');
  console.log('============================================================\n');

  try {
    console.log('[1/7] Seeding Skin Types...');
    const skinTypesResult = await seedSkinTypes(prisma);
    console.log(`       ✓ ${skinTypesResult.total} skin types processed (${skinTypesResult.created} created, ${skinTypesResult.updated} updated)`);

    console.log('[2/7] Seeding Skin Concerns...');
    const skinConcernsResult = await seedSkinConcerns(prisma);
    console.log(`       ✓ ${skinConcernsResult.total} skin concerns processed (${skinConcernsResult.created} created, ${skinConcernsResult.updated} updated)`);

    console.log('[3/7] Seeding Beauty Goals...');
    const beautyGoalsResult = await seedBeautyGoals(prisma);
    console.log(`       ✓ ${beautyGoalsResult.total} beauty goals processed (${beautyGoalsResult.created} created, ${beautyGoalsResult.updated} updated)`);

    console.log('[4/7] Seeding Cities...');
    const citiesResult = await seedCities(prisma);
    console.log(`       ✓ ${citiesResult.total} cities processed (${citiesResult.created} created, ${citiesResult.updated} updated)`);

    console.log('[5/7] Seeding Delivery Areas...');
    const areasResult = await seedAreas(prisma);
    console.log(`       ✓ ${areasResult.total} delivery areas processed (${areasResult.created} created, ${areasResult.updated} updated)`);

    console.log('[6/7] Seeding User Accounts & Profiles...');
    const usersResult = await seedUsers(prisma);
    console.log(`       ✓ ${usersResult.total} accounts secured (1 Super Admin [admin@orecare.com], ${usersResult.admins} Admins, ${usersResult.customers} Customers)`);

    console.log('[7/7] Seeding App Settings & Permission Catalog...');
    const superAdmin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' } });
    const settingsResult = await seedAppSettings(prisma, superAdmin?.id);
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
