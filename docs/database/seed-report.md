# ORÈ CARE — Development Database Seed Report

**Document Version:** 1.0.0  
**Execution Date:** 2026-09-28  
**Environment:** Development (`ore_care_v2`)  
**ORM:** Prisma 7.10.0  
**Database Engine:** MySQL 8.0.30 (InnoDB, `utf8mb4_unicode_ci`)  
**Identifier Strategy:** RFC 9562 UUID v7 (`backend/src/common/utils/uuid.ts`)  
**Master Entrypoint:** [`backend/prisma/seed.ts`](../../backend/prisma/seed.ts)  
**Seeds Directory:** [`backend/prisma/seeds/`](../../backend/prisma/seeds/)  

---

## 1. Seed Files Created

| Seed File | Target Entity / Table | Strategy & Idempotency Key |
|---|---|---|
| [`backend/prisma/seeds/skinTypes.seed.ts`](../../backend/prisma/seeds/skinTypes.seed.ts) | `SkinType` (`skin_types`) | Upsert based on unique `code` |
| [`backend/prisma/seeds/skinConcerns.seed.ts`](../../backend/prisma/seeds/skinConcerns.seed.ts) | `SkinConcern` (`skin_concerns`) | Upsert based on unique `code` |
| [`backend/prisma/seeds/beautyGoals.seed.ts`](../../backend/prisma/seeds/beautyGoals.seed.ts) | `BeautyGoal` (`beauty_goals`) | Upsert based on unique `code` |
| [`backend/prisma/seeds/cities.seed.ts`](../../backend/prisma/seeds/cities.seed.ts) | `City` (`cities`) | Upsert based on unique `name` |
| [`backend/prisma/seeds/areas.seed.ts`](../../backend/prisma/seeds/areas.seed.ts) | `Area` (`areas`) | Upsert based on composite unique `(cityId, name)` |
| [`backend/prisma/seeds/admin.seed.ts`](../../backend/prisma/seeds/admin.seed.ts) | `User`, `UserProfile` (`users`, `user_profiles`) | Find by unique `email` / `phoneE164`, update or create with scrypt password hash |
| [`backend/prisma/seeds/appSettings.seed.ts`](../../backend/prisma/seeds/appSettings.seed.ts) | `AppSetting` (`app_settings`) | Upsert based on primary key `key` |
| [`backend/prisma/seed.ts`](../../backend/prisma/seed.ts) | Orchestrator | Sequential runner with timing and connection cleanup |

---

## 2. Seeded Records Inventory

Total domain records inserted: **55 records** across 8 tables.

### 2.1 Skin Types (5 Records)
| Code | Name | Description | Sort Order |
|---|---|---|---|
| `OILY` | Oily Skin | Excess sebum production, visible pores, frequent shine | 1 |
| `DRY` | Dry Skin | Prone to tightness, flaking, rough texture, lipid barrier needs | 2 |
| `COMBINATION` | Combination Skin | Oily T-zone paired with normal/dry cheeks | 3 |
| `SENSITIVE` | Sensitive Skin | Easily irritated, reactive to active ingredients, redness | 4 |
| `NORMAL` | Normal Skin | Well-balanced moisture and sebum, fine pores, even tone | 5 |

### 2.2 Skin Concerns (8 Records)
| Code | Name | Description | Sort Order |
|---|---|---|---|
| `ACNE` | Acne & Blemishes | Breakouts, blackheads, whiteheads, clogged pores | 1 |
| `DARK_SPOTS` | Dark Spots & Hyperpigmentation | Post-inflammatory marks, sun spots, excess melanin | 2 |
| `DRYNESS` | Dryness & Dehydration | Trans-epidermal water loss, tight sensation | 3 |
| `WRINKLES` | Fine Lines & Wrinkles | Collagen reduction, expression lines, loss of elasticity | 4 |
| `REDNESS` | Redness & Sensitivity | Flushing, rosacea-prone reactions, inflammation | 5 |
| `UNEVEN_TONE` | Uneven Tone & Dullness | Lack of radiance, rough surface texture | 6 |
| `LARGE_PORES` | Enlarged Pores & Texture | Dilated pores and congestion managed with Niacinamide/BHA | 7 |
| `BARRIER_DAMAGE` | Damaged Skin Barrier | Compromised stratum corneum needing lipid replenishment | 8 |

### 2.3 Beauty Goals (7 Records)
| Code | Name | Sort Order |
|---|---|---|
| `HYDRATION` | Deep Hydration & Plumpness | 1 |
| `BRIGHTENING` | Glass Skin & Radiant Glow | 2 |
| `ANTI_AGING` | Firming & Youthful Elasticity | 3 |
| `OIL_CONTROL` | Pore Minimizing & Oil Balance | 4 |
| `SKIN_REPAIR` | Barrier Restoration & Defense | 5 |
| `SOOTHING` | Calming Redness & Reactivity | 6 |
| `CLEAR_SKIN` | Blemish Defense & Clarification | 7 |

### 2.4 Egyptian Geography & Logistics (4 Cities, 23 Areas)
- **Cairo (9 Areas):**
  - New Cairo (Tagamoa) — 40.00 EGP
  - Maadi — 35.00 EGP
  - Zamalek — 35.00 EGP
  - Heliopolis (Masr El Gedida) — 35.00 EGP
  - Nasr City — 35.00 EGP
  - El Shorouk — 50.00 EGP
  - Madinaty — 50.00 EGP
  - Downtown Cairo — 35.00 EGP
  - Mokattam — 40.00 EGP
- **Giza (6 Areas):**
  - Dokki — 35.00 EGP
  - Mohandessin — 35.00 EGP
  - Sheikh Zayed City — 45.00 EGP
  - 6th of October City — 45.00 EGP
  - Haram — 35.00 EGP
  - Faisal — 35.00 EGP
- **Alexandria (5 Areas):**
  - Smouha — 55.00 EGP
  - Gleem — 55.00 EGP
  - Sidi Gaber — 55.00 EGP
  - Montaza — 60.00 EGP
  - Roushdy — 55.00 EGP
- **Qalyubia (3 Areas):**
  - Banha — 60.00 EGP
  - Shubra El Kheima — 40.00 EGP
  - Obour City — 45.00 EGP

### 2.5 Development Super Administrator (1 User + 1 Profile)
- **ID (UUID v7):** `01a0e734-ec7e-7560-a94e-0560bc36a255`
- **Full Name:** `ORÈ CARE Administrator`
- **Email:** `admin@orecare.com`
- **Phone (E.164):** `+201000000000`
- **Role:** `SUPER_ADMIN`
- **Status:** `ACTIVE`
- **Password Hashing:** Standard cryptographic scrypt key derivation (`scrypt:<salt>:<hash>`)
- **Profile:** Linked `UserProfile` with `preferredAreaId` referencing New Cairo.

### 2.6 Application System Settings (6 Records)
| Setting Key | Purpose | Key Values |
|---|---|---|
| `store_profile` | Store brand identity & contact info | Currency: `EGP`, VAT: `14%`, Email: `support@orecare.com` |
| `delivery_policy` | Delivery pricing & fulfillment SLAs | Standard: `35.00 EGP`, Express: `65.00 EGP`, Free Threshold: `500.00 EGP` |
| `order_rules` | Commercial ordering boundaries | Max cart item qty: `10`, Cancel window: `30m`, Return window: `14d`, Max COD: `5000 EGP` |
| `ai_skin_advisor` | AI consultation rules & routine steps | Enabled: `true`, Daily free: `3`, Steps: `CLEANSER`, `TONER`, `SERUM`, `MOISTURIZER`, `SUNSCREEN` |
| `auth_security` | Token & OTP security policies | OTP expiry: `300s`, Max attempts: `5`, JWT access expiry: `15m`, Refresh: `30d` |
| `mobile_app_config` | Mobile app client configurations | Min iOS/Android: `1.0.0`, Maintenance: `false`, Announcement banner: active |

---

## 3. Execution Verification

### 3.1 First Execution (Clean Insert)
```powershell
PS F:\Abdo Khaled projects\Qeema_Node_Projects\ORE_Care\backend> npx prisma db seed
Loaded Prisma config from prisma.config.ts.

Running seed command `node --import tsx prisma/seed.ts` ...

============================================================
   ORÈ CARE — Initial Development Database Seeder
============================================================

[1/7] Seeding Skin Types...
      ✓ 5 skin types processed (5 created, 0 updated)
[2/7] Seeding Skin Concerns...
      ✓ 8 skin concerns processed (8 created, 0 updated)
[3/7] Seeding Beauty Goals...
      ✓ 7 beauty goals processed (7 created, 0 updated)
[4/7] Seeding Cities...
      ✓ 4 cities processed (4 created, 0 updated)
[5/7] Seeding Delivery Areas...
      ✓ 23 delivery areas processed (23 created, 0 updated)
[6/7] Seeding Super Admin Account...
      ✓ Super Admin: admin@orecare.com (+201000000000) [created]
[7/7] Seeding Application Settings...
      ✓ 6 system settings processed (6 created, 0 updated)

------------------------------------------------------------
✨ Seeding completed successfully in 686ms.
------------------------------------------------------------
```

### 3.2 Second Execution (Idempotency Test)
```powershell
PS F:\Abdo Khaled projects\Qeema_Node_Projects\ORE_Care\backend> npx prisma db seed
Loaded Prisma config from prisma.config.ts.

Running seed command `node --import tsx prisma/seed.ts` ...

============================================================
   ORÈ CARE — Initial Development Database Seeder
============================================================

[1/7] Seeding Skin Types...
      ✓ 5 skin types processed (0 created, 5 updated)
[2/7] Seeding Skin Concerns...
      ✓ 8 skin concerns processed (0 created, 8 updated)
[3/7] Seeding Beauty Goals...
      ✓ 7 beauty goals processed (0 created, 7 updated)
[4/7] Seeding Cities...
      ✓ 4 cities processed (0 created, 4 updated)
[5/7] Seeding Delivery Areas...
      ✓ 23 delivery areas processed (0 created, 23 updated)
[6/7] Seeding Super Admin Account...
      ✓ Super Admin: admin@orecare.com (+201000000000) [updated]
[7/7] Seeding Application Settings...
      ✓ 6 system settings processed (0 created, 6 updated)

------------------------------------------------------------
✨ Seeding completed successfully in 420ms.
------------------------------------------------------------
```
- **0 duplicate records created.**
- **0 foreign key violations.**
- **Total runtime: < 450ms.**

---

## 4. Configuration Integration

### Package.json Configuration
In [`backend/package.json`](../../backend/package.json):
```json
{
  "scripts": {
    "prisma:seed": "prisma db seed"
  },
  "prisma": {
    "seed": "tsx prisma/seed.ts"
  }
}
```

In [`backend/prisma.config.ts`](../../backend/prisma.config.ts):
```typescript
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node --import tsx prisma/seed.ts',
  },
  // ...
});
```

---

## 5. Final Status

- **Status:** **SUCCESSFUL**
- **Idempotency:** **VERIFIED**
- **Master Data Populated:** Skin Types, Skin Concerns, Beauty Goals, Cities, Areas, Super Admin User & Profile, Application Settings.
- **Next Phase:** Backend Business Modules Implementation (Authentication & Customer Identity).
