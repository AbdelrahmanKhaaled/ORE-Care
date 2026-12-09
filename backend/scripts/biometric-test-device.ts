/**
 * Plays the phone in manual tests of biometric sign-in (Postman, staging QA): a software ES256 key stands in for the
 * Secure Enclave / Android Keystore key. Talks to no server and touches no database.
 *
 *   npx tsx scripts/biometric-test-device.ts keygen [keyFile]
 *     Creates a P-256 test key (PKCS#8 PEM, owner-only file) and prints a deviceId and the publicKey to register.
 *   npx tsx scripts/biometric-test-device.ts sign "<signedMessage>" [keyFile]
 *     Prints the base64 DER signature of the challenge's signedMessage, for POST /auth/biometric/verify.
 *
 * keyFile defaults to ore-care-biometric-test-key.pem in the OS temp folder. It is a throwaway test key: never use it
 * for a real account you care about, and never commit it.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_KEY_FILE = path.join(os.tmpdir(), 'ore-care-biometric-test-key.pem');

function usage(): never {
  console.error('Usage:\n  biometric-test-device keygen [keyFile]\n  biometric-test-device sign "<signedMessage>" [keyFile]');
  process.exit(1);
}

const [command, ...args] = process.argv.slice(2);

if (command === 'keygen') {
  const keyFile = args[0] ?? DEFAULT_KEY_FILE;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  fs.writeFileSync(keyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  console.log(JSON.stringify({
    keyFile,
    deviceId: crypto.randomUUID(),
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    algorithm: 'ES256',
  }, null, 2));
} else if (command === 'sign') {
  const [signedMessage, keyFile = DEFAULT_KEY_FILE] = args;
  if (!signedMessage) usage();
  const privateKey = crypto.createPrivateKey(fs.readFileSync(keyFile));
  console.log(crypto.sign('sha256', Buffer.from(signedMessage, 'utf8'), privateKey).toString('base64'));
} else {
  usage();
}
