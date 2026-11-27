import { expect, test } from '@playwright/test';
import { formatRupees, parseRupees } from '../../app/public/js/common.js';

// The UI's own conversion between the paise the API uses and the rupees the user sees.
test.describe('formatRupees', { tag: '@unit' }, () => {
  const cases: [number, string][] = [
    [0, '0.00'],
    [5, '0.05'],
    [100, '1.00'],
    [125005, '1250.05'],
    [-5, '-0.05'],
    [-125005, '-1250.05'],
  ];
  for (const [paise, text] of cases) {
    test(`${paise} paise shows as ${text}`, () => {
      expect(formatRupees(paise)).toBe(text);
    });
  }
});

test.describe('parseRupees', { tag: '@unit' }, () => {
  const valid: [string, number][] = [
    ['1250', 125000],
    ['1250.5', 125050],
    ['1250.05', 125005],
    [' 1.00 ', 100],
    ['0.05', 5],
  ];
  for (const [text, paise] of valid) {
    test(`"${text}" is ${paise} paise`, () => {
      expect(parseRupees(text)).toBe(paise);
    });
  }

  for (const text of ['', '12a', '-1', '1250.055', '.5', '1,250.00']) {
    test(`"${text}" is not an amount`, () => {
      expect(parseRupees(text)).toBeNaN();
    });
  }
});
