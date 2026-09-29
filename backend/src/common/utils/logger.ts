type LogLevel = 'debug' | 'info' | 'warn' | 'error';

function write(level: LogLevel, message: string, meta?: unknown): void {
  if (process.env.NODE_ENV === 'test' && level !== 'error') return;

  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${message}`;
  const args = meta === undefined ? [line] : [line, meta];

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
