import {pinSquare} from '@/app/map/editing';
import type {MowerMap} from '@/hooks/useMowerMap';
import {createElement, type ComponentProps} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import MapView from './MapView';
import {changeMapPrefs} from './useMapPrefs';

// the coverage switched on for the mower looked at, before anything is drawn
const stored = new Map([['mapCoverage', JSON.stringify('gps')]]);
vi.stubGlobal('localStorage', {getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v), removeItem: (k: string) => stored.delete(k)});

const map: MowerMap = {
  areas: [
    {id: 'l', properties: {type: 'mow'}, outline: [{x: 0, y: 0}, {x: 10, y: 0}, {x: 10, y: 10}, {x: 0, y: 10}]},
    {id: 'g', properties: {type: 'decor', pin: true, name: 'Garden gnome'}, outline: pinSquare(3, 3)},
    {id: 'k', properties: {type: 'decor', pin: true, name: 'Garden lamp'}, outline: pinSquare(5, 5)},
  ],
  docking_stations: [],
};
const draw = (props: Partial<ComponentProps<typeof MapView>>) =>
  renderToStaticMarkup(createElement(MapView, {map, zoomable: true, mapStyle: 'garden', onSelectArea: () => {}, ...props}));
const count = (html: string, what: string) => html.split(what).length - 1;
// the areas drawn as shapes, a pin has none
const lawn = (html: string) => html.match(/<polygon[^>]*data-area[^>]*>/g) ?? [];

describe('the map while decorating', () => {
  it('rings the pins, the picked one has its frame and handles instead', () => {
    const html = draw({decor: {armed: false}, selectedAreaId: 'g'});
    expect(count(html, 'pinRing')).toBe(1);
    expect(html).toContain('thingFrame');
  });

  it('rings the obstacles and ways too, the picked one has its outline but no points to drag', () => {
    const bed = {id: 'b', properties: {type: 'obstacle', name: 'Bed'}, outline: [{x: 6, y: 6}, {x: 8, y: 6}, {x: 8, y: 8}, {x: 6, y: 8}]};
    const way = {id: 'w', properties: {type: 'nav', name: 'Path'}, outline: [{x: 10, y: 0}, {x: 11, y: 0}, {x: 11, y: 5}, {x: 10, y: 5}]};
    const props = {map: {...map, areas: [...map.areas, bed, way]}, onMoveVertex: () => {}, selectedAreaId: 'b'};
    const html = draw({...props, decor: {armed: false}});
    expect(count(html, 'pinRing')).toBe(3);
    expect(html).toContain('selectedHalo');
    expect(count(html, '_vertex')).toBe(0);
    expect(count(draw(props), '_vertex')).toBe(4);
  });

  it('draws no square for a pin, the areas take no taps', () => {
    const shapes = lawn(draw({decor: {armed: true}}));
    expect(shapes).toHaveLength(1);
    expect(shapes[0]).toContain('pointer-events:none');
  });

  it('has no rings outside of it and the areas take taps again', () => {
    const html = draw({});
    expect(count(html, 'pinRing')).toBe(0);
    expect(lawn(html)).toHaveLength(1);
    expect(lawn(html)[0]).not.toContain('pointer-events:none');
  });
});

describe('the coverage', () => {
  it('kept switched on stays off while its switch is not offered (no container answered), editing goes on', () => {
    expect(draw({snap: {on: true, onToggle: () => {}}})).toContain('aria-label="Snap"');
  });
});

describe('the layers', () => {
  it('leave the jumps of the plan on the map, whatever is switched off', () => {
    const places = {turnPlaces: [{x: 1, y: 1}], jumpPlaces: [{x: 2, y: 2}]};
    const marks = () => ['turnPlace', 'jumpPlace'].map((c) => count(draw(places), c));
    expect(marks()).toEqual([1, 1]);
    changeMapPrefs.setGroup('warnings', false);
    expect(marks()).toEqual([0, 1]);
    changeMapPrefs.setGroup('warnings', true);
  });

  it('switched off for the plan let its lanes and passes through while the angle is turned', () => {
    const lane = [{x: 1, y: 1}, {x: 9, y: 1}];
    const whole = {stripes: [lane], loops: [map.areas[0].outline]};
    const parts = {pieces: [{type: 'lane', points: lane}, {type: 'turn', points: lane}] as ComponentProps<typeof MapView>['pieces']};
    const lanes = (props: Partial<ComponentProps<typeof MapView>>) => (draw(props).match(/<path class="[^"]*stripes[^>]*>/g) ?? []).length;
    expect([lanes(whole), lanes(parts)]).toEqual([2, 2]);
    changeMapPrefs.setGroup('plan', false);
    const kept = JSON.stringify([...stored]);
    expect([lanes(whole), lanes(parts)]).toEqual([0, 0]);
    expect([lanes({...whole, planAnyway: true}), lanes({...parts, planAnyway: true})]).toEqual([2, 1]);
    expect(JSON.stringify([...stored])).toBe(kept);
    changeMapPrefs.setGroup('plan', true);
  });
});
