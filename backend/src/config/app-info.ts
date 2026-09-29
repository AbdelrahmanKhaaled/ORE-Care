import { readFileSync } from 'node:fs';

export interface AppInfo {
  name: string;
  version: string;
}

// Resolves to backend/package.json from both src/config (tsx) and dist/config (node).
const packageJson = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version?: string;
};

export const appInfo: AppInfo = {
  name: 'ore-care-backend',
  version: packageJson.version ?? '0.0.0',
};
