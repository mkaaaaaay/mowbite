import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';
import {declared} from '@/test/css';
import {THINGS, type MapThing} from './mapThings';

// the previews and the fields go by the table, the map by its css
it('has what the map draws without a choice in the plain style', () => {
  const css = readFileSync('src/components/MapView.module.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const plain = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel]) => !/garden|thin|dots/.test(sel)).map(([, , body]) => body).join('\n');
  const usual = (name: string, key: string) => {
    const all = [...plain.matchAll(new RegExp(`var\\(--${name}-${key}, ((?:[^()]|\\([^()]*\\))+)\\)`, 'g'))].map((m) => m[1]);
    expect(new Set(all).size, `--${name}-${key} in the css, one value`).toBe(1);
    return all[0];
  };
  const vars: Record<string, string> = {'var(--lawn-opacity)': '0.56', 'var(--swath-opacity)': '0.42'};
  const globals = readFileSync('src/app/globals.css', 'utf8');
  for (const [name, value] of Object.entries(vars)) expect(globals).toContain(`${name.slice(4, -1)}: ${value};`);
  for (const t of THINGS as readonly MapThing[]) {
    if (t.kind === 'line') {
      expect([t.key, usual('w', t.key), usual('d', t.key)]).toEqual([t.key, `${t.width}px`, t.dash ?? 'none']);
      usual('l', t.key);
    }
    if (t.kind !== 'point') {
      const o = usual('o', t.key);
      expect([t.key, +(vars[o] ?? o)]).toEqual([t.key, t.opacity ?? 1]);
    }
    // (the icons have their size on their own)
    if ((t.kind === 'point' || t.kind === 'warning') && t.key !== 'mower' && t.key !== 'dock') expect(usual('s', t.key)).toBe('none');
    if (!t.key.startsWith('cover')) expect(css).toContain(`var(--dim-${t.key}, `);
  }
});

it('draws the turns among the lanes with the size, the opacity and the highlight of the checks, in their own color', () => {
  const [turn, fit] = ['.turnPlace', '.fitPlace'].map((c) => declared('src/components/MapView.module.css', c));
  expect(turn).toEqual({...fit, stroke: 'var(--own-checks, var(--accent))'});
});
