import { describe, expect, it } from 'vitest';

import { CSV_START, csvLine, toCsv } from '@/common/utils/csv.js';

describe('CSV', () => {
  it.each([['=1+1', "'=1+1"], ['+cmd', "'+cmd"], ['-2+3', "'-2+3"], ['@SUM(A1)', "'@SUM(A1)"], ['\t=1', "'\t=1"], ['  =1', "'  =1"], ['=HYPERLINK("http://x","y")', '"\'=HYPERLINK(""http://x"",""y"")"'], ['\r=1', '"\'\r=1"']])(
    'never writes %j as a formula', (value, written) => {
      expect(csvLine([value])).toBe(`${written}\r\n`);
    });

  it('keeps numbers, dates, Arabic and ordinary text as they are', () => {
    expect(csvLine([-5, 0.25, true, false, null, undefined, Number.NaN, new Date('2027-01-31T10:00:00Z'), 'كريم', 'a-b=c'])).toBe('-5,0.25,true,false,,,,2027-01-31T10:00:00.000Z,كريم,a-b=c\r\n');
  });

  it('quotes separators, quotes and line breaks', () => {
    expect(csvLine(['a,b', 'say "hi"', 'two\nlines'])).toBe('"a,b","say ""hi""","two\nlines"\r\n');
  });

  it('starts with the mark that makes Excel read Arabic', () => {
    expect(toCsv([['a'], ['b']])).toBe(`${CSV_START}a\r\nb\r\n`);
    expect(CSV_START.charCodeAt(0)).toBe(0xfeff);
  });
});
