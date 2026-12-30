/**
 * Measures recommendations and routine generation with a large synthetic catalogue. Not part of the test run:
 *   QA_DATABASE_URL=mysql://root:<pw>@127.0.0.1:3319/qa_perf node --import tsx tests/mysql/recommendations.perf.ts
 * Needs a freshly migrated, empty QA database and refuses anything else. The process also plays the clients, so its memory is an
 * upper limit for the server. PERF_ONLY=<regular expression> measures a part; PERF_ADMIN=off leaves out the dashboard.
 */
import { performance } from 'node:perf_hooks';

const url = process.env.QA_DATABASE_URL ?? '';
if (!/^mysql:\/\/[^@]+@127\.0\.0\.1:3319\/qa_perf[a-z0-9_]*$/.test(url)) throw new Error('QA_DATABASE_URL must point at the isolated QA MySQL (127.0.0.1:3319, qa_perf*).');
Object.assign(process.env, {
  NODE_ENV: 'test', PORT: '4009', API_PREFIX: '/api/v1', CORS_ORIGINS: 'http://localhost:3000', DATABASE_URL: url, JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-123', OTP_PROVIDER: 'mock',
  SKIN_ROUTINE_ENABLED: 'true', PERSONALIZED_RECOMMENDATIONS_ENABLED: 'true', FIREBASE_SERVICE_ACCOUNT_PATH: '', JOBS_PAUSED: 'true',
});

const SIZE = { products: 20_000, users: 20_000, orders: 100_000, events: 500_000 };

const { default: request } = await import('supertest');
const { createApp } = await import('../../src/app.js');
const { generateAccessToken } = await import('../../src/common/utils/jwt.js');
const { appInfo } = await import('../../src/config/app-info.js');
const { env } = await import('../../src/config/env.js');
const { prisma } = await import('../../src/database/prisma.js');
const { NOTICE_VERSION } = await import('../../src/modules/skin-questionnaire/questionnaire.catalogue.js');
const { seedBeautyGoals } = await import('../../prisma/seeds/beautyGoals.seed.js');
const { seedPermissions } = await import('../../prisma/seeds/permissions.seed.js');
const { seedSkinConcerns } = await import('../../prisma/seeds/skinConcerns.seed.js');
const { seedSkinTypes } = await import('../../prisma/seeds/skinTypes.seed.js');

const log = console.log.bind(console);
console.log = () => undefined;
const app = createApp({ config: env, appInfo, prisma, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as never });
const server = app.listen(0);

/** `kind` keeps the IDs of different tables apart. */
const id = (kind: number, n: string) => `CONCAT('0000000${kind}-0000-7000-8000-', LPAD(LOWER(HEX(${n})), 12, '0'))`;
const idOf = (kind: number, n: number) => `0000000${kind}-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const sql = (statement: string) => prisma.$executeRawUnsafe(statement);

async function load() {
  if ((await prisma.product.count()) > 0) return;
  await Promise.all([seedSkinTypes(prisma), seedSkinConcerns(prisma), seedBeautyGoals(prisma), seedPermissions(prisma)]);
  await sql('CREATE TABLE _seq (n INT PRIMARY KEY)');
  const digits = '(SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
  await sql(`INSERT INTO _seq SELECT a.d + b.d*10 + c.d*100 + d.d*1000 + e.d*10000 + f.d*100000 FROM ${digits} a, ${digits} b, ${digits} c, ${digits} d, ${digits} e, ${digits} f WHERE f.d < 5`);
  await sql(`INSERT INTO brands (id, name, slug, is_active, updated_at) SELECT ${id(1, 'n')}, CONCAT('Brand ', n), CONCAT('brand-', n), 1, NOW(3) FROM _seq WHERE n < 200`);
  await sql(`INSERT INTO categories (id, parent_id, name, slug, is_active, updated_at) SELECT ${id(2, 'n')}, IF(n < 6, NULL, ${id(2, 'n % 6')}), CONCAT('Category ', n), CONCAT('category-', n), 1, NOW(3) FROM _seq WHERE n < 66 ORDER BY n`);
  await sql(`INSERT INTO products (id, brand_id, name, slug, status, rating_avg, rating_count, erp_external_id, sku, regular_price, currency, created_at, updated_at)
    SELECT ${id(3, 'n')}, ${id(1, 'n % 200')}, CONCAT('Synthetic ', n), CONCAT('p-', n), 'ACTIVE', 3 + (n % 20) / 10, n % 50, CONCAT('perf-', n), CONCAT('PERF-', n), 20 + n % 480, 'SAR', NOW(3) - INTERVAL n % 700 DAY, NOW(3) FROM _seq WHERE n < ${SIZE.products}`);
  await sql(`INSERT INTO inventory (product_id, erp_available, updated_at) SELECT ${id(3, 'n')}, IF(n % 10 = 9, 0, 50), NOW(3) FROM _seq WHERE n < ${SIZE.products}`);
  await sql(`INSERT INTO product_categories (product_id, category_id) SELECT ${id(3, 'n')}, ${id(2, '6 + n % 60')} FROM _seq WHERE n < ${SIZE.products}`);
  await sql(`INSERT INTO ingredients (id, normalized_name, name_en, updated_at) SELECT ${id(4, 'n')}, CONCAT('ingredient ', n), CONCAT('Ingredient ', n), NOW(3) FROM _seq WHERE n < 500`);

  // 60 % face skincare, all of it approved: the worst case for the engines.
  const steps = (await prisma.routineStepDefinition.findMany({ where: { isActive: true, code: { in: ['CLEANSER', 'SERUM', 'MOISTURIZER', 'SUNSCREEN'] } }, orderBy: { code: 'asc' } })).map((s) => s.id);
  const pick = (list: string[], by: string) => `ELT(1 + ${by} % ${list.length}, ${list.map((v) => `'${v}'`).join(', ')})`;
  const face = `n < ${SIZE.products} AND n % 10 < 6`;
  const sunscreen = (await prisma.routineStepDefinition.findFirstOrThrow({ where: { code: 'SUNSCREEN' } })).id;
  await sql(`INSERT INTO product_intelligence (product_id, care_class, routine_step_id, use_morning, use_evening, usage_frequency, instructions_ar, instructions_en, ingredients_declaration, allergen_declaration, sensitive_skin, general_care,
      restriction_status, routine_enabled, recommendation_enabled, admin_priority, review_status, version, safety_version, approved_version, approved_safety_version, routine_completeness, recommendation_completeness, updated_at)
    SELECT ${id(3, 'n')}, 'FACE_SKINCARE', ${pick(steps, 'n DIV 10')}, 1, IF(${pick(steps, 'n DIV 10')} = '${sunscreen}', 0, 1), 'DAILY', 'x', 'x', 'COMPLETE', 'NONE_DECLARED', 'SUITABLE', 'SUITABLE', 'NONE', 1, 1, n % 101, 'APPROVED', 1, 1, 1, 1, 100, 100, NOW(3) FROM _seq WHERE ${face}`);
  const types = (await prisma.skinType.findMany({ where: { isActive: true } })).map((t) => t.id);
  const concerns = (await prisma.skinConcern.findMany({ where: { canonicalId: null } })).map((c) => c.id);
  const goals = (await prisma.beautyGoal.findMany()).map((g) => g.id);
  for (const shift of [0, 1, 2]) await sql(`INSERT IGNORE INTO product_skin_types (product_id, skin_type_id) SELECT ${id(3, 'n')}, ${pick(types, `(n DIV 7 + ${shift})`)} FROM _seq WHERE ${face}`);
  for (const shift of [0, 3]) await sql(`INSERT IGNORE INTO product_skin_concerns (product_id, skin_concern_id) SELECT ${id(3, 'n')}, ${pick(concerns, `(n DIV 3 + ${shift})`)} FROM _seq WHERE ${face}`);
  await sql(`INSERT IGNORE INTO product_beauty_goals (product_id, beauty_goal_id) SELECT ${id(3, 'n')}, ${pick(goals, '(n DIV 5)')} FROM _seq WHERE ${face}`);
  // Two shared ingredients (one rule allows them together) and 18 others per product.
  await sql(`INSERT IGNORE INTO product_ingredients (product_id, ingredient_id, sort_order) SELECT ${id(3, 'p.n')}, ${id(4, 'IF(i.n < 2, i.n, 2 + (p.n * 7 + i.n * 13) % 498)')}, i.n FROM _seq p JOIN _seq i ON i.n < 20 WHERE p.n < ${SIZE.products} AND p.n % 10 < 6`);

  await sql(`INSERT INTO users (id, full_name, phone_country_code, phone_number, phone_e164, password_hash, role, status, updated_at) SELECT ${id(5, 'n')}, 'Synthetic', '+20', CONCAT('19', LPAD(n, 8, '0')), CONCAT('+2019', LPAD(n, 8, '0')), 'x', 'CUSTOMER', 'ACTIVE', NOW(3) FROM _seq WHERE n < ${SIZE.users}`);
  await sql(`INSERT INTO skin_personalization_consents (id, user_id, granted, notice_version) SELECT ${id(6, 'n')}, ${id(5, 'n')}, 1, '${NOTICE_VERSION}' FROM _seq WHERE n < ${SIZE.users}`);
  // A few products sell far more than the rest; the first 50 customers are very active.
  const popular = (seed: number) => `FLOOR(POW(RAND(${seed}), 3) * ${SIZE.products})`;
  await sql(`INSERT INTO orders (id, order_number, user_id, status, fulfillment_type, currency, subtotal_amount, total_amount, customer_name, customer_phone, placed_at, completed_at, updated_at)
    SELECT ${id(7, 'n')}, CONCAT('PERF-', n), ${id(5, `IF(n < 5000, n % 50, n % ${SIZE.users})`)}, IF(n % 10 = 0, 'CANCELLED', 'DELIVERED'), 'DELIVERY', 'SAR', 10, 10, 'x', 'x', NOW(3) - INTERVAL n % 400 DAY, IF(n % 10 = 0, NULL, NOW(3) - INTERVAL n % 400 DAY), NOW(3) FROM _seq WHERE n < ${SIZE.orders}`);
  await sql(`INSERT INTO order_items (id, order_id, product_id, product_name, brand_name, sku, unit_price, quantity, line_total)
    SELECT ${id(8, 'o.n * 5 + l.n')}, ${id(7, 'o.n')}, ${id(3, popular(1))}, 'x', 'x', 'x', 10, 1, 10 FROM _seq o JOIN _seq l ON l.n < 1 + o.n % 5 WHERE o.n < ${SIZE.orders} AND l.n < 5`);
  await sql(`INSERT INTO recommendation_events (id, user_id, type, product_id, product_ids, section, context_id, occurred_at)
    SELECT ${id(9, 'n')}, ${id(5, `IF(n < 25000, n % 50, n % ${SIZE.users})`)}, e.type, IF(e.type = 'IMPRESSION', NULL, ${id(3, popular(2))}),
      IF(e.type = 'IMPRESSION', JSON_ARRAY(${Array.from({ length: 8 }, (_, i) => id(3, popular(3 + i))).join(', ')}), NULL), IF(e.type IN ('IMPRESSION', 'CLICK'), 'POPULAR', NULL), NULL, NOW(3) - INTERVAL n % 180 DAY
    FROM (SELECT n, ELT(1 + n % 10, 'PRODUCT_VIEW', 'PRODUCT_VIEW', 'PRODUCT_VIEW', 'PRODUCT_VIEW', 'PRODUCT_VIEW', 'SEARCH_OPEN', 'IMPRESSION', 'IMPRESSION', 'IMPRESSION', 'CLICK') AS type FROM _seq WHERE n < ${SIZE.events}) e`);
  await sql('DROP TABLE _seq');
  await sql('ANALYZE TABLE products, inventory, product_categories, product_intelligence, product_skin_types, product_skin_concerns, orders, order_items, recommendation_events').catch(() => undefined);
}

const as = (n: number) => ({ Authorization: `Bearer ${generateAccessToken({ userId: idOf(5, n), phoneE164: `+2019${String(n).padStart(8, '0')}`, email: null, role: 'CUSTOMER' })}` });
const selects = async () => Number((await prisma.$queryRawUnsafe<Array<{ Value: string }>>("SHOW GLOBAL STATUS LIKE 'Com_select'"))[0]!.Value);

/** Longer than an app or a proxy should wait. Counted apart from failures. */
const SLOW_MS = 5_000;
let failures = 0;

async function measure(name: string, runs: number, work: (n: number) => Promise<{ status: number; body: { data: unknown } }>, parallel = 1) {
  if (process.env.PERF_ONLY && !new RegExp(process.env.PERF_ONLY).test(name)) return;
  await work(0);
  const times: number[] = [];
  const before = await selects();
  const started = performance.now();
  let next = 1;
  let failed = 0;
  let peak = 0;
  const watch = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 50);
  await Promise.all(Array.from({ length: parallel }, async () => {
    while (next <= runs) {
      const n = next++;
      const at = performance.now();
      const res = await work(n);
      times.push(performance.now() - at);
      if (res.status >= 400 && failed++ === 0) log(`${name}: ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
    }
  }));
  clearInterval(watch);
  failures += failed;
  const slow = times.filter((time) => time > SLOW_MS).length;
  const total = performance.now() - started;
  times.sort((a, b) => a - b);
  const at = (share: number) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * share))]!);
  log(`${name.padEnd(52)} p50 ${String(at(0.5)).padStart(5)} ms   p95 ${String(at(0.95)).padStart(5)} ms   max ${String(at(1)).padStart(5)} ms   SELECTs ${((await selects()) - before) / runs | 0}   ${(runs / (total / 1000)).toFixed(1)}/s   failed ${failed}   over 5 s ${slow}   rss ${Math.round(peak / 1e6)} MB`);
}

const api = (method: 'get' | 'post' | 'put', path: string, headers: Record<string, string> = {}, body?: object) => {
  const req = request(server)[method](`/api/v1${path}`).set(headers);
  return (body ? req.send(body) : req) as unknown as Promise<{ status: number; body: { data: never } }>;
};

try {
  let at = performance.now();
  await load();
  // Activity is only used for adults, so everybody has a date of birth.
  await sql("INSERT IGNORE INTO user_profiles (user_id, date_of_birth, updated_at) SELECT id, '1990-01-01', NOW(3) FROM users");
  log(`dataset ready in ${Math.round((performance.now() - at) / 1000)} s:`, JSON.stringify({ ...SIZE, products: await prisma.product.count(), orderLines: await prisma.orderItem.count(), events: await prisma.recommendationEvent.count() }));
  if ((await prisma.compatibilityRule.count()) === 0) {
    const adminId = idOf(5, SIZE.users - 1);
    await prisma.user.update({ where: { id: adminId }, data: { role: 'SUPER_ADMIN' } });
    const admin = { Authorization: `Bearer ${generateAccessToken({ userId: adminId, phoneE164: 'x', email: null, role: 'SUPER_ADMIN' })}` };
    const rule = await api('post', '/admin/product-intelligence/compatibility-rules', admin, { scope: 'SAME_ROUTINE', effect: 'ALLOW', left: { type: 'INGREDIENT', id: idOf(4, 0) }, right: { type: 'INGREDIENT', id: idOf(4, 1) }, reasonEn: 'Synthetic', reasonAr: 'تجريبي' });
    if (rule.status !== 201) throw new Error(JSON.stringify(rule.body));
    const { id: ruleId, version } = rule.body.data as { id: string; version: number };
    await api('post', `/admin/product-intelligence/compatibility-rules/${ruleId}/approve`, admin, { expectedVersion: version });
    // A new rule sends every product it touches back to review. Here they are all reviewed again.
    await sql("UPDATE product_intelligence SET review_status = 'APPROVED', approved_version = version, approved_safety_version = safety_version WHERE missing_fields = ''");
  }
  const refresher = app.locals.recommendationRefresh as { refresh(): Promise<void> } & Record<string, () => Promise<void>>;
  const mb = (bytes: number) => Math.round(bytes / 1e6);
  for (const label of process.env.PERF_ONLY ? [] : ['first', 'second']) {
    globalThis.gc?.();
    const idle = process.memoryUsage();
    const peak = { rss: idle.rss, heap: idle.heapUsed };
    const watch = setInterval(() => {
      const { rss, heapUsed } = process.memoryUsage();
      Object.assign(peak, { rss: Math.max(peak.rss, rss), heap: Math.max(peak.heap, heapUsed) });
    }, 20);
    at = performance.now();
    await refresher.refresh();
    clearInterval(watch);
    log(`refresh, ${label} run: ${((performance.now() - at) / 1000).toFixed(1)} s; rss ${mb(idle.rss)} -> peak ${mb(peak.rss)} MB (+${mb(peak.rss - idle.rss)}); heap ${mb(idle.heapUsed)} -> peak ${mb(peak.heap)} MB (+${mb(peak.heap - idle.heapUsed)})`);
  }
  log('stats', await prisma.productRecommendationStats.count(), 'pairs', await prisma.productCopurchase.count(), 'metric rows', await prisma.recommendationMetricDaily.count());

  const typeIds = (await prisma.skinType.findMany({ where: { isActive: true }, orderBy: { id: 'asc' } })).map((t) => t.id);
  const concernIds = (await prisma.skinConcern.findMany({ where: { canonicalId: null, isActive: true, code: { in: ['ACNE', 'DRYNESS', 'LARGE_PORES'] } } })).map((c) => c.id);
  for (let n = await prisma.skinProfile.count(); n <= 60; n += 1) {
    const details = await api('get', '/skin-profile/details', as(n));
    const saved = await api('put', '/skin-profile/answers', as(n), {
      questionnaireVersion: 1, expectedProfileVersion: (details.body.data as { version: number }).version, noticeVersion: NOTICE_VERSION,
      answers: { ageRange: 'AGE_25_35', skinType: typeIds[n % typeIds.length], sensitivity: 'LOW', concerns: [concernIds[n % concernIds.length]], allergies: { selection: ['NONE'] } },
    });
    if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));
  }
  const RUNS = 40;
  await measure('home, guest', RUNS, () => api('get', '/recommendations/home'));
  await measure('home, customer with profile and 600+ activities', RUNS, (n) => api('get', '/recommendations/home', as(n)));
  await measure('home, customer with little activity, no profile', RUNS, (n) => api('get', '/recommendations/home', as(1000 + n)));
  await measure('product page, guest', RUNS, (n) => api('get', `/recommendations/products/${idOf(3, n * 37 % 9000 * 10 / 10 | 0)}`));
  await measure('product page, customer with profile and activity', RUNS, (n) => api('get', `/recommendations/products/${idOf(3, n * 37)}`, as(n)));
  await measure('older GET /recommendations', RUNS, (n) => api('get', '/recommendations', as(n)));
  const batch = (n: number) => ({ events: Array.from({ length: 20 }, (_, i) => ({ type: 'PRODUCT_VIEW', productId: idOf(3, n * 50 + i) })) });
  await measure('events, 20 new views in one request', RUNS, (n) => api('post', '/recommendations/events', as(2000 + n), batch(n)));
  await measure('events, the same 20 again', RUNS, (n) => api('post', '/recommendations/events', as(2000 + n), batch(n)));
  await measure('routine generation', 20, (n) => api('post', '/routines', as(n), {}));
  await measure('routine, current', RUNS, () => api('get', '/routines/current', as(1)));
  // The first step with a product, for each of 20 customers. Asked again whenever new routines were made.
  const steps = new Map<number, string>();
  const findSteps = async () => { for (let n = 0; n <= 20; n += 1) {
    const { routine } = (await api('get', '/routines/current', as(n))).body.data as { routine: { id: string; periods: Array<{ steps: Array<{ id: string; product: unknown }> }> } | null };
    const step = routine?.periods.flatMap((period) => period.steps).find((s) => s.product);
    if (routine && step) steps.set(n, `/routines/${routine.id}/steps/${step.id}/alternatives`);
  } };
  await findSteps();
  await measure('routine, alternatives of a step', RUNS, (n) => api('get', steps.get(n % 21) ?? steps.get(1)!, as(steps.has(n % 21) ? n % 21 : 1)));
  for (const parallel of [10, 25]) {
    const runs = parallel * 4;
    await measure(`${parallel} at a time: home, guest`, runs, () => api('get', '/recommendations/home'), parallel);
    await measure(`${parallel} at a time: home, very active customer`, runs, (n) => api('get', '/recommendations/home', as(n % 50)), parallel);
    await measure(`${parallel} at a time: home, little activity`, runs, (n) => api('get', '/recommendations/home', as(1000 + n)), parallel);
    await measure(`${parallel} at a time: product page, guest`, runs, (n) => api('get', `/recommendations/products/${idOf(3, n * 37)}`), parallel);
    await measure(`${parallel} at a time: product page, customer`, runs, (n) => api('get', `/recommendations/products/${idOf(3, n * 37)}`, as(n % 50)), parallel);
    await measure(`${parallel} at a time: older GET`, runs, (n) => api('get', '/recommendations', as(n % 60)), parallel);
    await measure(`${parallel} at a time: routine generation`, parallel * 2, (n) => api('post', '/routines', as(n % 60), {}), parallel);
    await findSteps();
    await measure(`${parallel} at a time: alternatives`, runs, (n) => api('get', steps.get(1 + (n % 20)) ?? steps.get(1)!, as(steps.has(1 + (n % 20)) ? 1 + (n % 20) : 1)), parallel);
  }
  await measure('home, 10 customers at a time', 80, (n) => api('get', '/recommendations/home', as(n % 50)), 10);
  await measure('events, 20 customers at a time', 200, (n) => api('post', '/recommendations/events', as(3000 + n), batch(n % 100)), 20);
  await measure('best sellers page (existing endpoint)', RUNS, () => api('get', '/catalog/products?sort=popularity&limit=12'));
  if (process.env.PERF_ADMIN !== 'off') {
    const adminId = idOf(5, SIZE.users - 1);
    const admin = { Authorization: `Bearer ${generateAccessToken({ userId: adminId, phoneE164: 'x', email: null, role: 'SUPER_ADMIN' })}` };
    const dashboard = (path: string) => api('get', `/admin/skin-intelligence/${path}`, admin);
    const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
    const year = `from=${day(365)}&to=${day(0)}`;
    await measure('dashboard: overview', RUNS, () => dashboard('overview'));
    await measure('dashboard: recommendation analytics, 30 days', RUNS, () => dashboard('analytics/recommendations'));
    await measure('dashboard: recommendation analytics, 366 days', RUNS, () => dashboard(`analytics/recommendations?${year}`));
    await measure('dashboard: products of the sections, 366 days', RUNS, () => dashboard(`analytics/recommendations/products?${year}`));
    await measure('dashboard: routine analytics, 366 days', RUNS, () => dashboard(`analytics/routines?${year}`));
    await measure('dashboard: questionnaire analytics, 366 days', RUNS, () => dashboard(`analytics/questionnaire?${year}`));
    await measure('dashboard: health', RUNS, () => dashboard('health'));
    await measure('dashboard: approval queue, first page', RUNS, () => api('get', '/admin/products?limit=20&excludedBecause=NOT_APPROVED', admin));
    await measure('dashboard: export of up to 10,000 products', 3, () => dashboard('exports/catalogue.csv?completeness=NOT_STARTED'));
    const pages = ['overview', 'analytics/recommendations', 'analytics/routines', 'analytics/questionnaire', 'health'];
    // The same customers as above, now while four administrators keep opening the dashboard.
    let open = true;
    const administrators = Promise.all(Array.from({ length: 4 }, async (_, who) => {
      for (let n = who; open; n += 1) if ((await dashboard(pages[n % pages.length]!)).status !== 200) throw new Error('dashboard');
    }));
    await measure('home, 10 customers and 4 administrators at a time', 80, (n) => api('get', '/recommendations/home', as(n % 50)), 10);
    open = false;
    await administrators;
  }
  log(`heap ${Math.round(process.memoryUsage().heapUsed / 1e6)} MB, rss ${Math.round(process.memoryUsage().rss / 1e6)} MB, failed requests ${failures}`);
} finally {
  server.close();
  await prisma.$disconnect();
}
process.exit(failures === 0 ? 0 : 1);
