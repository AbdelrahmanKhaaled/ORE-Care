import { createRequire } from "node:module";
import path from "node:path";
import { randomUUID } from "node:crypto";

/** Direct access to the ISOLATED QA MySQL only (127.0.0.1:3317). Never point this anywhere else. */
const requireBackend = createRequire(path.resolve(__dirname, "../../backend/package.json"));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const mysql = requireBackend("mysql2/promise") as typeof import("mysql2/promise");

async function withDb<T>(fn: (c: import("mysql2/promise").Connection) => Promise<T>): Promise<T> {
  const c = await mysql.createConnection({ host: "127.0.0.1", port: 3317, user: "root", password: "qa_root_pw", database: "qa_e2e" });
  try { return await fn(c); } finally { await c.end(); }
}

/** Inserts (idempotently) an active branch with Arabic name/address and returns its id. */
export async function ensureArabicBranch(): Promise<string> {
  return withDb(async (c) => {
    const [rows] = await c.query("SELECT id FROM branches WHERE erp_external_id = 'inbuco-qa-ar'");
    const existing = (rows as { id: string }[])[0];
    if (existing) return existing.id;
    const id = randomUUID();
    await c.query(
      "INSERT INTO branches (id, erp_external_id, name, name_ar, name_en, slug, is_default, address_line, district, city, phone, is_active, created_at, updated_at) VALUES (?,?,?,?,?,?,0,?,?,?,?,1,NOW(),NOW())",
      [id, "inbuco-qa-ar", "فرع العليا - الرياض", "فرع العليا - الرياض", null, "olaya-ar-branch", "شارع العليا ١٢ (بجوار Starbucks)، الطابق الثاني", "حي العليا", "الرياض", "0112345678"],
    );
    return id;
  });
}

/** Clones the QA super admin as a plain ADMIN with NO permissions (same password) and returns its email. */
export async function ensureRestrictedAdmin(): Promise<string> {
  return withDb(async (c) => {
    const email = "limited-admin@qa.test";
    const [exists] = await c.query("SELECT id FROM users WHERE email = ?", [email]);
    if ((exists as unknown[]).length) return email;
    const [rows] = await c.query("SELECT * FROM users WHERE email = 'admin@qa.test'");
    const row = { ...(rows as Record<string, unknown>[])[0]! };
    row.id = randomUUID(); row.email = email; row.role = "ADMIN"; row.full_name = "Limited Admin";
    row.phone_number = "1000000002"; row.phone_e164 = "+201000000002";
    const cols = Object.keys(row);
    await c.query(`INSERT INTO users (${cols.map((k) => `\`${k}\``).join(",")}) VALUES (${cols.map(() => "?").join(",")})`, cols.map((k) => row[k]));
    return email;
  });
}
