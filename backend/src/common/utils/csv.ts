export type CsvValue = string | number | boolean | Date | null | undefined;

/**
 * Text that a spreadsheet would run as a formula gets an apostrophe in front, which spreadsheets show as plain text. Numbers
 * are written as they are: a negative number is not a formula.
 */
const FORMULA = /^[\s]*[=+\-@\t\r]/;

function cell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (value instanceof Date) return value.toISOString();
  const text = FORMULA.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** RFC 4180. The byte order mark makes Excel read Arabic correctly. */
export const csvLine = (values: readonly CsvValue[]): string => `${values.map(cell).join(',')}\r\n`;
export const CSV_START = '\uFEFF';
export const toCsv = (rows: ReadonlyArray<readonly CsvValue[]>): string => CSV_START + rows.map(csvLine).join('');
