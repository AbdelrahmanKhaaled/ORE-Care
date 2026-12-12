type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * Server logs are not an API response, but ORM/driver errors can echo the query arguments they failed on (a refund payout
 * destination, a token, a password hash). Sensitive-looking key/value pairs and bearer tokens are masked before printing.
 */
const SENSITIVE_PAIR =
  /((?:payout[_-]?)?destination|iban|pass(?:word|wd)?(?:Hash)?|secret|token|authorization|api[-_]?key|x-signature|cookie)(["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;}]+)/gi;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;

export function redactLogText(text: string): string {
  return text.replace(BEARER, 'Bearer [REDACTED]').replace(SENSITIVE_PAIR, (_m, key: string, sep: string) => `${key}${sep}[REDACTED]`);
}

function safeMeta(meta: unknown): unknown {
  if (meta instanceof Error) return redactLogText(meta.stack ?? `${meta.name}: ${meta.message}`);
  if (typeof meta === 'string') return redactLogText(meta);
  return meta;
}

function write(level: LogLevel, message: string, meta?: unknown): void {
  if (process.env.NODE_ENV === 'test' && level !== 'error') return;

  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${redactLogText(message)}`;
  const args = meta === undefined ? [line] : [line, safeMeta(meta)];

  if (level === 'error') console.error(...args);
  else if (level === 'warn') console.warn(...args);
  else console.log(...args);
}

export const logger = {
  debug: (message: string, meta?: unknown) => write('debug', message, meta),
  info: (message: string, meta?: unknown) => write('info', message, meta),
  warn: (message: string, meta?: unknown) => write('warn', message, meta),
  error: (message: string, meta?: unknown) => write('error', message, meta),
};
