import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const PAGES = ['app/hand/page.tsx', 'app/record/page.tsx', 'app/record/Station.tsx', 'app/calibration/Drive.tsx'];

describe('the drive view without words that stay', () => {
  it('has each page that drives say its step, a new one shows the hint again', () => {
    for (const f of PAGES) {
      const uses = read(f).split('<DriveView').slice(1);
      expect(uses.length, f).toBeGreaterThan(0);
      for (const u of uses) expect(u.slice(0, u.indexOf('>\n')), f).toMatch(/\n\s+step=\{/);
    }
  });

  it('says the blade turns only in the pill, its warning behind the (i) of the hint', () => {
    for (const f of [...PAGES, 'components/DriveView.tsx']) expect(read(f), f).not.toContain("'Blade is running.'");
    const view = read('components/DriveView.tsx');
    expect(view).toContain('onOpen={hints.hold}');
    expect(view).not.toContain('bladeLine');
  });

  it('shows an answer sideways only for its time, the pill brings the hint back', () => {
    const view = read('components/DriveView.tsx');
    expect(view).toContain('warn && hints.answer &&');
    expect(view.match(/onClick=\{hints\.show\}/g)).toHaveLength(1);
    expect(view.match(/\{pill\(/g)).toHaveLength(2);
  });
});
