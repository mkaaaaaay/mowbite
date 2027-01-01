import {describe, expect, it} from 'vitest';
import type {Outline} from './geometry';
import {type BodySize, type Geometry, MOWER_MODELS} from './mowerBody';
import {osLook, outlineLook} from './mowerLook';

const model = (key: string) => MOWER_MODELS.find((m) => m.key === key)!;
const NX = model('yf-nx').outline!;
const ids = (look: ReturnType<typeof osLook>) => look?.parts.map((p) => p.id);

describe('the look with OpenMower', () => {
  it('is the Tron with its wheels, any other mower its measured outline', () => {
    const tron = outlineLook(model('airseekers-tron').outline!)!;
    expect(tron.fits).toBe(true);
    expect(ids(tron)!.slice(0, 3)).toEqual(['wheel_left', 'wheel_right', 'body']);
    expect(outlineLook(NX)).toEqual({parts: [{id: 'outline', kind: 'body', points: NX, closed: true}], fits: true});
  });

  it('is an outline of no model as it is, and none without one', () => {
    const own: Outline = [[0.4, 0], [-0.1, 0.2], [-0.1, -0.2]];
    expect(outlineLook(own)?.parts[0].points).toEqual(own);
    expect(outlineLook(null)).toBeNull();
  });
});

describe('the look on MowBite OS', () => {
  const HOOD = [{id: 'hood', kind: 'body', points: [[0.4, 0.2], [-0.1, 0.2], [-0.1, -0.2]], closed: true}];
  const os = (o: {outline?: unknown; stored?: boolean; platform?: Outline | []; shape?: unknown}, width = 0.42) =>
    ({
      settings: {
        robot_width: {value: width, default: 0.42},
        robot_front: {value: 0.43, default: 0.43},
        robot_rear: {value: 0.16, default: 0.16},
        robot_outline: {value: o.outline ?? o.platform ?? NX, default: o.platform ?? NX, stored: !!o.stored},
        robot_shape: {value: o.shape ?? []},
        track: {value: 0.3},
        wheel_radius: {value: 0.09},
        wheel_width: {value: 0.04},
      },
    }) as unknown as Geometry;
  const typed = (width: number): BodySize => (k) => ({robot_width: width, robot_front: 0.43, robot_rear: 0.16})[k];

  it("is the platform's shape with its sizes, its outline without one", () => {
    expect(ids(osLook(os({shape: HOOD}), typed(0.42), ''))).toEqual(['wheel_left', 'wheel_right', 'hood']);
    expect(osLook(os({}), typed(0.42), '')).toEqual({parts: [{id: 'outline', kind: 'body', points: NX, closed: true}], fits: true});
  });

  it('stays behind the rectangle with other sizes, as the model they are', () => {
    const g = os({shape: HOOD});
    expect(osLook(g, typed(0.47), '')).toMatchObject({fits: false, parts: [{id: 'wheel_left'}, {id: 'wheel_right'}, {id: 'hood'}]});
    expect(ids(osLook(g, typed(0.47), 'airseekers-tron'))).toContain('camera');
    expect(osLook(os({platform: []}), typed(0.42), 'yf-nx')).toMatchObject({fits: false, parts: [{points: NX}]});
  });

  it('is the rectangle alone for a mower that gives neither, and the outline set for it with any size', () => {
    expect(osLook(os({platform: []}), typed(0.42), '')).toBeNull();
    expect(osLook(null, typed(0.42), '')).toBeNull();
    const own = [[0.4, 0], [-0.1, 0.2], [-0.1, -0.2]];
    expect(osLook(os({outline: own, stored: true}), typed(0.47), '')).toMatchObject({fits: true, parts: [{points: own}]});
    expect(osLook(os({outline: [], stored: true}), typed(0.42), '')?.fits).toBe(false);
  });
});
