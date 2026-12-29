import {describe, expect, it} from 'vitest';
import {readLive} from './liveChannel';

describe('a message of the live channel', () => {
  it('has the tilt with the nose down and the left side up, the wheels and the jolt', () => {
    const s = readLive('{"t":1,"nose_up_deg":10,"left_up_deg":-5,"wheel_left":0.3,"wheel_right":-0.1,"accel":1.2}')!;
    expect(s.tilt).toEqual({pitch: expect.closeTo(-0.1745, 4), roll: expect.closeTo(-0.0873, 4)});
    expect(s.wheels).toEqual({left: 0.3, right: -0.1});
    expect(s.accel).toBe(1.2);
  });

  it('leaves out what it does not say, never 0', () => {
    expect(readLive('{"t":1,"x":2,"nose_up_deg":3}')).toEqual({tilt: null, wheels: null, accel: null});
    expect(readLive('{"wheel_left":0,"wheel_right":0}')!.wheels).toEqual({left: 0, right: 0});
    for (const text of ['', 'null', '3', '{']) expect(readLive(text)?.tilt ?? null).toBeNull();
  });
});
