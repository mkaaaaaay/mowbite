import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import de from './i18n/de';
import {noStartText} from './startReason';

const api = JSON.parse(readFileSync(join(__dirname, 'os-api.schema.json'), 'utf8'));
// what MowBite OS can give as the reason at start_mowing
const CODES: string[] = api.$defs.actions.items.properties.reason.enum;
// said by cards of their own
const ELSEWHERE = ['EMERGENCY', 'DATA_ROLLBACK'];

describe('why the mower takes no start', () => {
  it('is said for every reason of MowBite OS, in both languages', () => {
    expect(CODES.length).toBeGreaterThan(20);
    for (const code of CODES.filter((c) => !ELSEWHERE.includes(c))) {
      const text = noStartText(code);
      expect(text, code).toMatch(/^Can't start right now: [^.]+[^. ](\. [A-Z][^.]+[^. ])?\.$/);
      expect(text, code).not.toMatch(/[A-Z]{2,}_|[{}]/);
    }
    expect(de["Can't start right now: {reason}."]).toBe('Start gerade nicht möglich: {reason}.');
    expect(noStartText('NO_POSITION')).toBe("Can't start right now: no position.");
    expect(noStartText('STORAGE_NOT_WRITABLE')).toBe("Can't start right now: the mower can't write to its storage.");
  });

  it('never shows a code this app has no words for', () => {
    for (const code of ['BRAND_NEW', 'toString', '']) expect(noStartText(code)).toBe("Can't start right now.");
  });

  it('is left to the card that says it already', () => {
    for (const code of ELSEWHERE) expect(noStartText(code)).toBeNull();
    expect(noStartText(null)).toBeNull();
  });
});
