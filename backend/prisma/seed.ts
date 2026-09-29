import { disconnectPrisma, prisma } from '../src/database/prisma.js';
import { seedSkinTypes } from './seeds/skinTypes.seed.js';
import { seedSkinConcerns } from './seeds/skinConcerns.seed.js';
import { seedBeautyGoals } from './seeds/beautyGoals.seed.js';
import { seedCities } from './seeds/cities.seed.js';
import { seedAreas } from './seeds/areas.seed.js';
import { seedAdmin } from './seeds/admin.seed.js';
import { seedAppSettings } from './seeds/appSettings.seed.js';
import { seedPermissions } from './seeds/permissions.seed.js';

async function main(): Promise<void> {
  const startTime = Date.now();
  console.log('\n============================================================');
  console.log('   ORÈ CARE — Initial Development Database Seeder');
  console.log('============================================================\n');

  try {
    // 1. Master Skin Taxonomy
    console.log('[1/8] Seeding Skin Types...');
    const skinTypesResult = await seedSkinTypes(prisma);
    console.log(`      ✓ ${skinTypesResult.total} skin types processed (${skinTypesResult.created} created, ${skinTypesResult.updated} updated)`);

    console.log('[2/8] Seeding Skin Concerns...');
    const skinConcernsResult = await seedSkinConcerns(prisma);
    console.log(`      ✓ ${skinConcernsResult.total} skin concerns processed (${skinConcernsResult.created} created, ${skinConcernsResult.updated} updated)`);

    console.log('[3/8] Seeding Beauty Goals...');
    const beautyGoalsResult = await seedBeautyGoals(prisma);
    console.log(`      ✓ ${beautyGoalsResult.total} beauty goals processed (${beautyGoalsResult.created} created, ${beautyGoalsResult.updated} updated)`);

    // 2. Geography & Logistics
    console.log('[4/8] Seeding Cities...');
    const citiesResult = await seedCities(prisma);
    console.log(`      ✓ ${citiesResult.total} cities processed (${citiesResult.created} created, ${citiesResult.updated} updated)`);

    console.log('[5/8] Seeding Delivery Areas...');
    const areasResult = await seedAreas(prisma);
    console.log(`      ✓ ${areasResult.total} delivery areas processed (${areasResult.created} created, ${areasResult.updated} updated)`);

    // 3. Administrative User
    console.log('[6/8] Seeding Super Admin Account...');
    const adminResult = await seedAdmin(prisma);
    console.log(`      ✓ Super Admin: ${adminResult.email} (${adminResult.phoneE164}) [${adminResult.action}]`);

    // 4. System Settings
    console.log('[7/8] Seeding Application Settings...');
    const settingsResult = await seedAppSettings(prisma, adminResult.adminId);
    console.log(`      ✓ ${settingsResult.total} system settings processed (${settingsResult.created} created, ${settingsResult.updated} updated)`);

    console.log('[8/8] Seeding Permission Catalog...');
    const permissionsResult = await seedPermissions(prisma);
    console.log(
      `      ✓ ${permissionsResult.total} permission records processed (${permissionsResult.created} created, ${permissionsResult.updated} updated)`,
    );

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
