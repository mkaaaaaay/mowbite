import type {MapArea} from '@/hooks/useMowerMap';
import {createElement, type ComponentProps, type ReactElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {MapLookSettings} from '@/components/MapLookSettings';
import {settingsStore, type Settings} from '@/lib/settings';
import DecorPanel from './DecorPanel';
import EditorToolbar from './EditorToolbar';
import OrderBox, {NewArea} from './OrderBox';
import {RestorePanel} from './Panels';
import {pinSquare} from './editing';

const noop = () => {};
const pin = (id: string, name: string, x: number, y: number): MapArea => ({id, properties: {type: 'decor', pin: true, name}, outline: pinSquare(x, y)});
const lawn: MapArea = {id: 'l', properties: {type: 'mow'}, outline: [{x: 0, y: 0}, {x: 10, y: 0}, {x: 10, y: 10}, {x: 0, y: 10}]};

// the page as markup, quotes as they are
const markup = (el: ReactElement) => renderToStaticMarkup(el).replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
const panel = (props: Partial<ComponentProps<typeof DecorPanel>>) =>
  markup(
    createElement(DecorPanel, {
      areas: [lawn],
      picked: null,
      armed: null,
      canUndo: false,
      canRedo: false,
      unsaved: false,
      saving: false,
      busy: false,
      offline: false,
      error: null,
      changed: false,
      onArm: noop,
      onCopy: noop,
      onRemove: noop,
      onUndo: noop,
      onRedo: noop,
      onFinish: noop,
      onSaveAnyway: noop,
      onLater: noop,
      onCancel: noop,
      onSwap: noop,
      ...props,
    }),
  );
// the row of pictures: each one's name and whether it's the one the next tap sets
const tiles = (html: string) =>
  [...html.matchAll(/<button role="radio" aria-checked="(true|false)"[^>]*>(?:(?!<\/button>).)*?<span>([^<]*)<\/span><\/button>/g)].map((m) =>
    m[1] === 'true' ? `*${m[2]}` : m[2],
  );

describe('decorating under the map', () => {
  it('offers the usual pictures, then all of them, and says how to set one', () => {
    const html = panel({});
    expect(tiles(html)).toEqual(['Garden gnome', 'Garden lamp', 'Planter', 'Bush', 'Tree', 'Bench', 'Parasol', 'Barbecue']);
    expect(html).toContain('All…');
    expect(html).toContain('Pick a picture below, then tap the map where it should go.');
    // nothing picked, no card
    expect(html).not.toContain('Another one');
  });

  it("puts the garden's own pictures first, one picked from all of them in front until it's set", () => {
    const areas = [lawn, pin('a', 'Statue', 1, 1), pin('b', 'Garden lamp', 2, 2), pin('c', 'Garden lamp', 3, 3)];
    expect(tiles(panel({areas})).slice(0, 3)).toEqual(['Garden lamp', 'Statue', 'Garden gnome']);
    const armed = panel({areas, armed: {look: 'fountain', copy: false}});
    expect(tiles(armed).slice(0, 3)).toEqual(['*Fountain', 'Garden lamp', 'Statue']);
    expect(armed).toContain('Tap the map where the picture "Fountain" should go.');
    expect(tiles(panel({areas, armed: {look: 'lamp', copy: false}}))[0]).toBe('*Garden lamp');
    // a copy isn't one of the row
    const copy = panel({areas, armed: {look: 'lamp', copy: true}});
    expect(tiles(copy)).not.toContain('*Garden lamp');
    expect(copy).toContain('Tap the map where the copy should go.');
    expect(panel({areas})).toContain('Tap a picture to change it, hold and drag to move it.');
  });

  it('shows the pin picked with its size and direction, no ground under it', () => {
    const bench = pin('b', 'Bench', 2, 2);
    const html = panel({areas: [lawn, bench], picked: bench});
    expect(html).toContain('Swap');
    expect(html).toContain('Another one');
    expect(html).toContain('Remove');
    expect(html).toContain("Only a picture, the mower doesn't avoid it.");
    // its usual size, auto
    expect(html).toContain('1.5 m');
    expect(html).toContain('Rotation');
    expect(html).not.toContain('Ground under it');
  });

  it('shows an obstacle or a way picked with its picture only, nothing to copy or remove', () => {
    const box: MapArea = {id: 'o', properties: {type: 'obstacle', name: 'Sandpit'}, outline: [{x: 2, y: 2}, {x: 4, y: 2}, {x: 4, y: 4}, {x: 2, y: 4}]};
    const way: MapArea = {...box, id: 'w', properties: {type: 'nav', name: 'Path'}};
    for (const picked of [box, way]) {
      const html = panel({areas: [lawn, box, way], picked});
      expect(html).toContain('Swap');
      for (const no of ['Another one', 'Remove', "Only a picture, the mower doesn't avoid it."]) expect(html).not.toContain(no);
    }
    expect(panel({areas: [lawn, box], picked: box})).toContain('Ground under it');
  });

  it('asks before saving while the mower is out, says what went wrong', () => {
    const html = panel({busy: true, error: 'timeout'});
    expect(html).toContain('The mower is busy (mowing, docking or recording). Better save once it is done.');
    expect(html).toContain('Save anyway');
    expect(html).toContain('After mowing');
    expect(html).toContain('timeout');
  });

  it('asks the same without a connection, the mower may be out', () => {
    const html = panel({busy: true, offline: true});
    expect(html).toContain("No connection to the mower right now, so it's unclear whether it's out. Better save once it can be reached again.");
    expect(html).toContain('Save anyway');
  });
});

describe('restoring a backup', () => {
  const restore = (idle: boolean, live: boolean, more: Partial<ComponentProps<typeof RestorePanel>> = {}) =>
    markup(
      createElement(RestorePanel, {
        areas: 2,
        backedUp: true,
        idle,
        live,
        ends: false,
        unsaved: false,
        restoring: false,
        confirm: false,
        error: null,
        onRestore: noop,
        onDisarm: noop,
        onClose: noop,
        ...more,
      }),
    );

  it('only goes with the mower connected and not out', () => {
    expect(restore(true, true)).not.toMatch(/<button[^>]*disabled[^>]*>Restore/);
    expect(restore(false, true)).toContain('Only possible while the mower is not busy');
    expect(restore(false, true)).toMatch(/<button[^>]*disabled[^>]*>Restore/);
    expect(restore(true, false)).toContain("The mower can't be reached right now.");
    expect(restore(true, false)).not.toContain('Only possible while the mower is not busy');
    expect(restore(true, false)).toMatch(/<button[^>]*disabled[^>]*>Restore/);
  });

  it("doesn't go with one the mower wouldn't take, only why is said", () => {
    const html = restore(false, true, {blocked: 'Why not.', datumNote: 'Somewhere else.'});
    expect(html).toContain('Why not.');
    for (const s of ['Somewhere else.', 'Only possible while the mower is not busy', 'Restoring replaces the map']) expect(html).not.toContain(s);
    expect(restore(true, true, {blocked: 'Why not.'})).toMatch(/<button[^>]*disabled[^>]*>Restore/);
  });

  it('offers nothing for the map the mower has now', () => {
    const html = restore(true, true, {onMower: true, blocked: 'Why not.'});
    expect(html).toContain('This map is already on the mower.');
    expect(html).not.toMatch(/Why not|Restor/);
    expect(html).toContain('Close');
  });

  it('says what a refusal means below it', () => {
    expect(restore(true, true, {error: 'Refused', errorHelp: 'Do this.'})).toMatch(/Refused<\/p><p[^>]*>Do this\./);
  });
});

describe('decorating, started from the map settings', () => {
  const look = (mapStyle: Settings['mapStyle'], onDecorate?: () => void) => {
    const none = settingsStore.serverSnapshot();
    const spy = vi.spyOn(settingsStore, 'serverSnapshot').mockReturnValue({...none, mapStyle});
    try {
      return markup(createElement(MapLookSettings, {onDecorate}));
    } finally {
      spy.mockRestore();
    }
  };

  it('is under the garden style, only on the map editor', () => {
    expect(look('garden', noop)).toContain('Decorate');
    expect(look(undefined, noop)).not.toContain('Decorate');
    expect(look('garden')).not.toContain('Decorate');
  });

  it("isn't in the editor bar or the list of the areas any more", () => {
    const bar = markup(
      createElement(EditorToolbar, {
        canUndo: true,
        canRedo: false,
        unsaved: true,
        saving: false,
        saveLabel: 'Save map',
        saveError: null,
        onUndo: noop,
        onRedo: noop,
        onSave: noop,
      }),
    );
    expect(bar).toContain('Save map');
    expect(bar).not.toContain('Decorate');
    const list = markup(createElement(OrderBox, {areas: [], idle: true, pictures: false, onSelect: noop, onMove: noop}));
    expect(list).not.toContain('Decorate');
    const add = markup(createElement(NewArea, {empty: true, unsaved: false, onDraw: noop}));
    expect(add).toContain('Draw');
    expect(add).not.toContain('Decorate');
  });
});

describe('the editor bar', () => {
  it('says everything is saved, not while points are set for a new area or a cut', () => {
    const bar = (placing: boolean) =>
      markup(
        createElement(EditorToolbar, {
          canUndo: true,
          canRedo: false,
          unsaved: false,
          placing,
          saving: false,
          saveLabel: 'Save map',
          saveError: null,
          onUndo: noop,
          onRedo: noop,
          onSave: noop,
        }),
      );
    expect(bar(false)).toContain('Everything saved');
    expect(bar(true)).not.toContain('Everything saved');
  });
});
