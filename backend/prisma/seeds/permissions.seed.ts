import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';
import { PERMISSION_CATALOG } from '../../src/modules/permissions/permissions.catalog.js';
import type { SeedResult } from './skinTypes.seed.js';

/**
 * Upserts permission modules and permissions by code.
 * Safe to run more than once. Does not assign permissions to users.
 */
export async function seedPermissions(prisma: PrismaClient): Promise<SeedResult> {
  let created = 0;
  let updated = 0;
  let total = 0;

  for (const moduleSeed of PERMISSION_CATALOG) {
    total += 1;
    const existingModule = await prisma.permissionModule.findUnique({ where: { code: moduleSeed.code } });
    const moduleRecord = existingModule
      ? await prisma.permissionModule.update({
          where: { code: moduleSeed.code },
          data: {
            name: moduleSeed.name,
            description: moduleSeed.description,
            sortOrder: moduleSeed.sortOrder,
          },
        })
      : await prisma.permissionModule.create({
          data: {
            id: generateUuidV7(),
            code: moduleSeed.code,
            name: moduleSeed.name,
            description: moduleSeed.description,
            sortOrder: moduleSeed.sortOrder,
          },
        });

    if (existingModule) updated += 1;
    else created += 1;

    for (const permissionSeed of moduleSeed.permissions) {
      total += 1;
      const existingPermission = await prisma.permission.findUnique({ where: { code: permissionSeed.code } });
      if (existingPermission) {
        await prisma.permission.update({
          where: { code: permissionSeed.code },
          data: {
            name: permissionSeed.name,
            description: permissionSeed.description,
            moduleId: moduleRecord.id,
          },
        });
        updated += 1;
      } else {
        await prisma.permission.create({
          data: {
            id: generateUuidV7(),
            moduleId: moduleRecord.id,
            code: permissionSeed.code,
            name: permissionSeed.name,
            description: permissionSeed.description,
          },
        });
        created += 1;
      }
    }
  }

  return { entity: 'permissions', total, created, updated };
}
