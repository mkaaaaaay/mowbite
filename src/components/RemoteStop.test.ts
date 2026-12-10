import {readdirSync, readFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {describe, expect, it} from 'vitest';

// a dialog lies in a layer over the page and covers the page's STOP: each one brings its own
const SRC = join(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir, {withFileTypes: true}).flatMap((d) => {
    const p = join(dir, d.name);
    if (d.isDirectory()) return sources(p);
    return d.name.endsWith('.tsx') ? [p] : [];
  });
}

describe('the STOP over a layer', () => {
  it('comes with every dialog', () => {
    const short = sources(SRC).flatMap((file) => {
      const src = readFileSync(file, 'utf8');
      const dialogs = src.match(/role="(alert)?dialog"/g)?.length ?? 0;
      const stops = src.match(/<RemoteStop \/>/g)?.length ?? 0;
      return stops < dialogs ? [`${relative(SRC, file)}: ${dialogs} dialogs, ${stops} STOP`] : [];
    });
    expect(short).toEqual([]);
  });
});
