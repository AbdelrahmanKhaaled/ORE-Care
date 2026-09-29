import crypto from 'node:crypto';

const KEY_LENGTH = 64;
const SALT_BYTES = 16;

/**
 * Hashes a plain text password using cryptographic scrypt derivation.
 * Output format: `scrypt:<salt_hex>:<hash_hex>`
 */
export async function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
    crypto.scrypt(password, salt, KEY_LENGTH, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`scrypt:${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

/** Synchronous version of `hashPassword` */
export function hashPasswordSync(password: string): string {
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, KEY_LENGTH);
  return `scrypt:${salt}:${derivedKey.toString('hex')}`;
}

/**
 * Securely compares a plain text password against an scrypt stored hash using timingSafeEqual.
 */
export async function comparePassword(plainPassword: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const parts = storedHash.split(':');
      if (parts.length !== 3 || parts[0] !== 'scrypt') {
        return resolve(false);
      }

      const salt = parts[1];
      const expectedKey = Buffer.from(parts[2] ?? '', 'hex');

      crypto.scrypt(plainPassword, salt ?? '', KEY_LENGTH, (err, derivedKey) => {
        if (err) return resolve(false);
        if (derivedKey.length !== expectedKey.length) return resolve(false);
        resolve(crypto.timingSafeEqual(derivedKey, expectedKey));
      });
    } catch {
      resolve(false);
    }
  });
}

/** Synchronous version of `comparePassword` */
export function comparePasswordSync(plainPassword: string, storedHash: string): boolean {
  try {
    const parts = storedHash.split(':');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      return false;
    }

    const salt = parts[1];
    const expectedKey = Buffer.from(parts[2] ?? '', 'hex');
    const derivedKey = crypto.scryptSync(plainPassword, salt ?? '', KEY_LENGTH);

    if (derivedKey.length !== expectedKey.length) return false;
    return crypto.timingSafeEqual(derivedKey, expectedKey);
  } catch {
    return false;
  }
}
