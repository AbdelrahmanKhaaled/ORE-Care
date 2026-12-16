import type { Prisma } from '../../src/generated/prisma/client.js';
import type { PrismaClient } from '../../src/database/prisma.js';
import { DEFAULT_SHIPPING_SETTINGS, SHIPPING_SETTINGS_KEY } from '../../src/modules/settings/shipping-settings.types.js';

export interface SeedResult {
  entity: string;
  total: number;
  created: number;
  updated: number;
}

interface SettingDefinition {
  key: string;
  value: Prisma.InputJsonObject;
}

const APP_SETTINGS: SettingDefinition[] = [
  {
    key: 'store_profile',
    value: {
      name: 'ORÈ CARE',
      tagline: 'Elevated Skincare & Korean Beauty Rituals',
      currency: 'SAR',
      defaultLocale: 'en',
      supportEmail: 'support@orecare.com',
      supportPhone: '+201000000001',
      whatsapp: '+201000000001',
      vatNumber: '300-123-456',
      vatPercentage: 14.0,
    },
  },
  {
    key: 'delivery_policy',
    value: {
      standardFee: 35.0,
      expressFee: 65.0,
      freeDeliveryThreshold: 500.0,
      estimatedStandardDaysMin: 1,
      estimatedStandardDaysMax: 3,
      estimatedExpressHours: 4,
    },
  },
  {
    key: 'order_rules',
    value: {
      allowGuestCheckout: false,
      maxCartQuantityPerItem: 10,
      cancelWindowMinutes: 30,
      returnWindowDays: 14,
      codEnabled: true,
      maxCodAmount: 5000.0,
    },
  },
  {
    key: 'ai_skin_advisor',
    value: {
      isEnabled: true,
      dailyFreeSessions: 3,
      provider: 'mock',
      confidenceThreshold: 75,
      featuredRoutineSteps: ['CLEANSER', 'TONER', 'SERUM', 'MOISTURIZER', 'SUNSCREEN'],
    },
  },
  {
    key: 'auth_security',
    value: {
      otpExpirySeconds: 300,
      maxOtpAttempts: 5,
      otpChannel: 'WHATSAPP',
      jwtAccessExpiry: '15m',
      jwtRefreshExpiryDays: 30,
    },
  },
  {
    key: 'mobile_app_config',
    value: {
      minIosVersion: '1.0.0',
      minAndroidVersion: '1.0.0',
      forceUpdate: false,
      maintenanceMode: false,
      announcementBanner: {
        enabled: true,
        message: 'Welcome to ORÈ CARE — Enjoy complimentary delivery on orders over 500 SAR!',
      },
    },
  },
];

/**
 * Settings an administrator edits from the dashboard: created with their initial value when missing, never
 * overwritten by a later seed run (migration 20261216120000_shipping_settings inserts the same row).
 */
const ADMIN_EDITABLE_SETTINGS: SettingDefinition[] = [
  { key: SHIPPING_SETTINGS_KEY, value: { ...DEFAULT_SHIPPING_SETTINGS } },
];

export async function seedAppSettings(prisma: PrismaClient, adminUserId?: string): Promise<SeedResult> {
  let created = 0;
  let updated = 0;

  for (const item of APP_SETTINGS) {
    const existing = await prisma.appSetting.findUnique({
      where: { key: item.key },
    });

    if (existing) {
      await prisma.appSetting.update({
        where: { key: item.key },
        data: {
          value: item.value,
          updatedBy: adminUserId ?? null,
        },
      });
      updated++;
    } else {
      await prisma.appSetting.create({
        data: {
          key: item.key,
          value: item.value,
          updatedBy: adminUserId ?? null,
        },
      });
      created++;
    }
  }

  for (const item of ADMIN_EDITABLE_SETTINGS) {
    const existing = await prisma.appSetting.findUnique({ where: { key: item.key } });
    if (existing) continue;
    await prisma.appSetting.create({ data: { key: item.key, value: item.value, updatedBy: adminUserId ?? null } });
    created++;
  }

  return { entity: 'app_settings', total: APP_SETTINGS.length + ADMIN_EDITABLE_SETTINGS.length, created, updated };
}
