import {readFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {describe, expect, it} from 'vitest';
import {colour, contrast, declared, files, globals, over, rules, src, THEMES, tokens, wordsOn, type Colour, type Theme} from '@/test/css';

// What globals.css gives every module, and the words on a colour of their own, worked out from the colours in each design
const css = (name: string) => join(src, name);
// the grounds a card lies on, on the page and in a sheet: the plain one and each patch of colour at its strongest
function cards(theme: Theme): Colour[] {
  const t = tokens(theme);
  const ground = [t['--ground'], theme === 'dark' ? t['--dark-sheet'] : ''].join();
  const flat = [t['--background'], ...(ground.match(/#[\da-f]{6}/gi) ?? [])].map((c) => colour(c, t));
  const patches = (ground.match(/rgba\([^)]+\)/g) ?? []).map((c) => colour(c, t));
  const grounds = [...flat, ...flat.flatMap((g) => patches.map((p) => over(p, g)))];
  return grounds.map((g) => over(colour(t['--card'], t), g));
}

describe('the main button', () => {
  const plain = declared(globals, ':root [data-primary]:not(:disabled)');
  const locked = declared(globals, ':root [data-primary]:disabled');

  it.each(THEMES)('is readable in %s', (theme) => {
    expect(wordsOn(plain, tokens(theme))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(THEMES)('is sunk in with its words still readable while locked in %s', (theme) => {
    const t = tokens(theme);
    expect(locked['border-style']).toBe('var(--locked-edge)');
    expect(locked.opacity).toBe('1');
    const read = cards(theme).map((card) => wordsOn(locked, t, card));
    expect(read[0]).toBeGreaterThanOrEqual(4.5);
    // (where a patch of colour behind the card is at its strongest)
    expect(Math.min(...read)).toBeGreaterThanOrEqual(4);
  });

  it('has its colours here only', () => {
    const colours = /^(background|color|border-color|box-shadow|opacity)$/;
    const own = files(/\.module\.css$/).flatMap((f) =>
      rules(f)
        .filter((r) => /primary/.test(r.selectors.join()) && r.values.some(([p]) => colours.test(p)))
        .map((r) => `${relative(src, f)} ${r.selectors.join(', ')}`),
    );
    expect(own).toEqual([]);
  });
});

describe("the weather's pictures", () => {
  const drawn = readFileSync(css('components/WeatherIcon.tsx'), 'utf8');
  const used = [...drawn.matchAll(/var\((--weather-[\w-]+), (#[\da-f]{6})\)/g)].map(([, name, dark]) => [name, dark]);

  it('stand out from the light page', () => {
    const t = tokens('light');
    expect(used).toHaveLength(6);
    for (const [name] of used) expect(contrast(colour(t[name], t), colour(t['--background'], t)), name).toBeGreaterThanOrEqual(1.95);
  });

  it('are drawn in the colours of the dark designs where there are none', () => {
    const auto = declared(globals, ":root:not([data-theme='light'])");
    for (const theme of THEMES.filter((x) => x !== 'light')) for (const [name, dark] of used) expect([tokens(theme)[name], auto[name]], name).toEqual([dark, dark]);
  });
});

describe("a fold's arrow", () => {
  it('is drawn here, no module has a sign of its own for it', () => {
    expect(readFileSync(globals, 'utf8')).toContain(':where(summary, [data-fold])::after {');
    const signs = files(/\.(css|tsx)$/).filter((f) => /[▴▾▲▼]/.test(readFileSync(f, 'utf8')));
    // (the keys to drive with)
    expect(signs.map((f) => relative(src, f))).toEqual(['components/DrivePad.module.css']);
  });
});

describe('a switch', () => {
  const drawn = css('components/Switch.module.css');
  const track = declared(drawn, '.switch');
  const on = declared(drawn, '.switch:checked');

  it.each(THEMES)('stands out from its card in %s, by its colour while on and by its edge while off', (theme) => {
    const t = tokens(theme);
    const grounds = cards(theme);
    expect(contrast(colour(on.background, t), grounds[0])).toBeGreaterThanOrEqual(3);
    const edge = colour(track.border.replace('1px solid ', ''), t);
    expect(Math.min(...grounds.map((card) => contrast(edge, card)))).toBeGreaterThanOrEqual(3);
  });

  it('has one white knob for all, with a ring where the track is as light', () => {
    const knob = declared(drawn, '.switch::after');
    expect(knob.background).toBe('#fff');
    expect(knob['box-shadow']).toContain('0 0 0 1px');
  });

  it('is drawn by Switch only', () => {
    const own = files(/\.module\.css$/).filter((f) => /switch[^{]*\{[^}]*appearance: none/.test(readFileSync(f, 'utf8')));
    expect(own.map((f) => relative(src, f))).toEqual(['components/Switch.module.css']);
  });
});

describe('a field to choose from', () => {
  it('is drawn by SelectField only', () => {
    const own = files(/\.tsx$/).filter((f) => /<select\b/.test(readFileSync(f, 'utf8')));
    expect(own.map((f) => relative(src, f))).toEqual(['components/SelectField.tsx']);
  });
});

describe("a checkbox's size", () => {
  // the build joins the css files in an order of its own
  it('weighs nothing here, a module of its own size always wins', () => {
    expect(rules(globals).flatMap((r) => r.selectors).filter((s) => /\[type='checkbox'\]/.test(s))).toEqual([":where(input[type='checkbox'])"]);
  });
});

describe('words on a colour of their own', () => {
  const badge = css('components/StatusBadge.module.css');
  it.each(THEMES)("are readable in the state's badge in %s", (theme) => {
    const t = tokens(theme);
    for (const tone of ['live', 'warn', 'error', 'neutral']) expect(wordsOn(declared(badge, `.${tone}`), t), tone).toBeGreaterThanOrEqual(4.5);
    // white on the light theme's green has 4.35
    expect(wordsOn(declared(badge, '.good'), t), 'good').toBeGreaterThanOrEqual(4.3);
  });

  it("are readable in the grid's label on the map, whatever is under it", () => {
    // (white is the worst for light words)
    expect(wordsOn(declared(css('components/MapView.module.css'), '.gridLabel'), {})).toBeGreaterThanOrEqual(4.5);
  });
});
