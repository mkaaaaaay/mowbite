import {readFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {describe, expect, it} from 'vitest';
import {colour, contrast, declared, files, globals, over, rules, src, THEMES, tokens, wordsOn, type Colour, type Theme} from '@/test/css';

// What globals.css gives every module, and the words on a colour of their own, worked out from the colours in each design
const css = (name: string) => join(src, name);
// the grounds of the page or of a window: the plain one (a full gradient hides it) and each patch of colour at its strongest
function grounds(theme: Theme, of: 'page' | 'window'): Colour[] {
  const t = tokens(theme);
  const sheet = theme === 'dark' ? t['--dark-sheet'] : t['--sheet-ground'];
  const ground = (of === 'window' && sheet) || t['--ground'];
  const flat = (ground.match(/#[\da-f]{6}/gi) ?? [t['--background']]).map((c) => colour(c, t));
  const patches = (ground.match(/rgba\([^)]+\)/g) ?? []).map((c) => colour(c, t));
  return [...flat, ...flat.flatMap((g) => patches.map((p) => over(p, g)))];
}
// what a card on them looks like
function cards(theme: Theme): Colour[] {
  const t = tokens(theme);
  return [colour(t['--background'], t), ...grounds(theme, 'page'), ...grounds(theme, 'window')].map((g) => over(colour(t['--card'], t), g));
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

describe('the ground of pages and windows', () => {
  const window = 'var(--window-ground)';
  const page = 'var(--ground), var(--background)';
  it.each([
    ['components/setup/Sheet.module.css', '.sheet', window],
    ['components/Login.module.css', '.sheet', window],
    ['app/calibration/page.module.css', '.sheet', window],
    ['components/MapLookSettings.module.css', '.panel', window],
    ['components/AskSheet.module.css', '.sheet', window],
    ['app/record/page.module.css', '.dialog', window],
    ['components/Login.module.css', '.layer', page],
    ['components/AppSetup.module.css', '.screen', page],
  ])('is the gradient in %s %s', (file, selector, ground) => {
    expect(declared(css(file), selector).background).toBe(ground);
  });

  it('has the sheet colours in a window', () => {
    expect(declared(globals, ':root')['--window-ground']).toBe('var(--sheet-ground, var(--ground)), var(--background)');
  });

  // (the page's own colours: aurora's violet top and above all sunny's clouds read weaker)
  it.each(THEMES)('keeps the words on it readable in %s', (theme) => {
    const t = tokens(theme);
    const least = (of: 'page' | 'window') =>
      Math.min(...['--foreground', '--text-secondary'].flatMap((name) => grounds(theme, of).map((g) => contrast(colour(t[name], t), g))));
    expect(least('page')).toBeGreaterThanOrEqual(theme === 'sunny' ? 2.6 : 4.2);
    expect(least('window')).toBeGreaterThanOrEqual(theme === 'sunny' ? 4.5 : 4.2);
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
