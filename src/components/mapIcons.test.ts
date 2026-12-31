import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {wheelBoxes} from '@/lib/robotShape';
import {TRON_SHAPE, TRON_WHEELS} from '@/lib/tronShape';
import {speedStep} from './iconArt';
import {MapDocks} from './MapGround';
import {DOCK_ICONS, MOWER_ICONS, MowerArt, mowerIcon} from './mapIcons';

const svgOf = (icon: React.ReactNode) => renderToStaticMarkup(createElement('svg', null, icon));
const drawn = (key: string, o?: Parameters<(typeof MOWER_ICONS)[number]['draw']>[0]) => svgOf(mowerIcon(key).draw(o));

describe("the mower's icons", () => {
  it('draws the Tron as wide over its length as it was measured', () => {
    const {wheel_left, wheel_right} = wheelBoxes(TRON_WHEELS.track, TRON_WHEELS.wheel_radius, TRON_WHEELS.wheel_width);
    const all = [...TRON_SHAPE.flatMap((p) => p.points), ...wheel_left, ...wheel_right];
    const across = (axis: 0 | 1) => Math.max(...all.map((p) => p[axis])) - Math.min(...all.map((p) => p[axis]));
    expect(mowerIcon('tron').fit).toBeCloseTo(across(1) / across(0), 3);
  });

  it('makes a real mower as narrow as it is once, not again in a box that is', () => {
    const icon = mowerIcon('tron');
    const narrow = `scale(1 ${icon.fit})`;
    expect(svgOf(createElement(MowerArt, {icon}))).toContain(narrow);
    expect(svgOf(createElement(MowerArt, {icon, fitted: true}))).not.toContain(narrow);
  });

  it('leaves the details out where the Tron is small, its stop button stays', () => {
    const [large, small] = [drawn('tron', {px: 40}), drawn('tron', {px: 39})];
    expect(large).toContain('STOP');
    expect(small).not.toContain('<text');
    expect(small).toContain('#f0303b');
    expect(small.length).toBeLessThan(large.length / 3);
    expect(drawn('tron')).toBe(large);
  });

  it('gives each gradient and clip it uses', () => {
    const looks = {stands: {}, mows: {speed: 0.4, blades: true}, small: {speed: 0.4, px: 20}, emergency: {speed: 0.4, blades: true, emergency: true}, charges: {charging: true}};
    const all = [
      ...MOWER_ICONS.flatMap(({key}) => Object.entries(looks).map(([name, look]) => [`${key} ${name}`, drawn(key, look)])),
      ...DOCK_ICONS.flatMap(({key, draw}) => [false, true].map((awaited) => [`dock ${key} ${awaited}`, svgOf(draw({awaited}))])),
    ];
    for (const [key, svg] of all) {
      for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) expect([key, id, svg.includes(`id="${id}"`)]).toEqual([key, id, true]);
    }
  });

  it('is at rest while a mower stands and a dock waits for none', () => {
    // figures live on their own: they blink, breathe and look around
    for (const {key, upright} of MOWER_ICONS) if (!upright) expect([key, drawn(key).includes('<animate')]).toEqual([key, false]);
    for (const {key, draw} of DOCK_ICONS) {
      expect([key, svgOf(draw()).includes('<animate')]).toEqual([key, false]);
      expect([key, svgOf(draw({awaited: true})).includes('<animate')]).toEqual([key, true]);
    }
  });

  it('moves with the mower and its blade', () => {
    for (const {key} of MOWER_ICONS) expect([key, drawn(key, {speed: 0.4, blades: true}).includes('<animate')]).toEqual([key, true]);
    expect(drawn('sa650', {blades: true})).toContain('#d6f58a');
  });

  it('neither drives, cuts nor charges on an emergency stop', () => {
    // the openmower's wheel runs out
    for (const {key} of MOWER_ICONS.filter((icon) => icon.key !== 'openmower'))
      expect([key, drawn(key, {emergency: true, speed: 0.4, blades: true, charging: true})]).toEqual([key, drawn(key, {emergency: true})]);
    expect(drawn('openmower', {emergency: true, blades: true})).toBe(drawn('openmower', {emergency: true}));
  });
});

describe('a real station on the map', () => {
  // 100 px per m, the way onto the contacts north
  const at = {toScreen: (x: number, y: number): [number, number] => [x * 100, -y * 100], scale: 100, k: 1};
  const stations = [{id: 'd', position: {x: 0, y: 0}, heading: Math.PI / 2}];
  const body = {front: 0.6, rear: 0.12, width: 0.47} as NonNullable<Parameters<typeof MapDocks>[0]['body']>;
  type Docks = Parameters<typeof MapDocks>[0];
  const docks = (icons: Docks['icons'], more?: Partial<Docks>) => svgOf(createElement(MapDocks, {at, stations, icons, body, dockFootprint: null, awaited: false, layer: 'plate', ...more}));
  const middle = (dock: string) => {
    const [, x, y] = docks({dock}).match(/translate\(([^ ]+) ([^)]+)\) rotate\(-90\)/)!;
    return [Number(x), Number(y)];
  };

  it('has its contacts at the front of a mower that drives in', () => {
    const [x, y] = middle('yardforce');
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(-38);
  });

  it("lies behind a Tron, which backs in: its middle just past the mower's point, the tower at the far end", () => {
    const [x, y] = middle('tron');
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(-4.6);
  });

  it('has its hood over the mower, the plate under it: both at the same place and together all of it', () => {
    const shapes = (svg: string) => svg.replace(/<defs>.*?<\/defs>/g, '').match(/<(?:path|rect|circle)[^>]*>/g) ?? [];
    for (const {key, real, draw} of DOCK_ICONS) {
      const [plate, hood] = [docks({dock: key}), docks({dock: key}, {layer: 'hood'})];
      expect([key, shapes(hood).length > 0]).toEqual([key, !!real?.hood]);
      expect(shapes(plate).length + shapes(hood).length).toBe(shapes(svgOf(draw())).length);
      if (real?.hood) expect(hood.match(/transform="translate[^"]+"/)![0]).toBe(plate.match(/transform="translate[^"]+"/)![0]);
    }
    expect(DOCK_ICONS.filter((d) => d.real?.hood).map((d) => d.key)).toEqual(['yardforce', 'punisher', 'tango']);
  });

  it('shows the light on the hood while the mower is awaited', () => {
    expect(docks({dock: 'tango'}, {awaited: true, layer: 'hood'})).toContain('<animate');
    expect(docks({dock: 'tango'}, {awaited: true})).not.toContain('<animate');
  });

  it('is drawn at its real size or at the same size at every zoom, like the mower', () => {
    const half = (icons: Docks['icons'], more?: Partial<Docks>) => Number(docks(icons, more).match(/scale\(([\d.]+)\)/)![1]);
    const far = {at: {...at, scale: 5}};
    // without a choice: a station at its real size, not smaller than the size set, a sign at the size set
    expect([half({dock: 'yardforce'}), half({dock: 'yardforce', dockSize: 2}, far), half({dock: 'dot'}), half({dock: 'dot', dockSize: 2})]).toEqual([31, 16, 8, 16]);
    expect([half({dock: 'yardforce', dockRealSize: false}), half({dock: 'yardforce', dockRealSize: false, dockSize: 2})]).toEqual([8, 16]);
    // at its real size the size set doesn't count, it stays visible
    expect([half({dock: 'yardforce', dockRealSize: true, dockSize: 2}), half({dock: 'yardforce', dockRealSize: true, dockSize: 2}, far)]).toEqual([31, 7]);
    // a sign as long as the mower's own station, else a common one
    expect([half({dock: 'dot', dockRealSize: true}), half({dock: 'dot', dockRealSize: true}, {dockFootprint: [[-0.1, 0.2], [0.7, 0.2], [0.7, -0.2]]})]).toEqual([31, 40]);
  });
});

describe('the speed an icon moves at', () => {
  it('goes in steps and keeps one until the mower is clearly at another speed', () => {
    let step = 0;
    const at = (speed: number) => (step = speedStep(step, speed));
    expect([0.05, 0.051, 0.12, 0.33, 0.36, 0.26, 0.38, 0.05].map(at)).toEqual([0, 0.1, 0.1, 0.3, 0.3, 0.3, 0.4, 0]);
  });

  it('comes to rest: the step it says stays at the same speed', () => {
    for (let speed = 0; speed < 1; speed += 0.003) for (let from = 0; from <= 10; from++) {
      const step = speedStep(from / 10, speed);
      expect([speed, from, speedStep(step, speed)]).toEqual([speed, from, step]);
    }
  });
});
