import {describe, expect, it} from 'vitest';
import {RpcError} from '@/lib/rpc';
import {geometryError} from './MowerBodySettings';

const refused = (data: Record<string, unknown>) => new RpcError('robot.geometry.set', -32600, 'refused', {reason: 'OUTSIDE_BODY', ...data});

describe('geometryError', () => {
  it('gives the range a size has to stay in on the body', () => {
    expect(geometryError(refused({key: 'blade_offset', min: -0.1, max: 0.1}))).toBe('Blade to the left of the middle has to be inside the body, between -10 and 10 cm.');
    expect(geometryError(refused({key: 'mower_width', min: 0, max: 0.18}))).toBe('Blade diameter has to be inside the body, between 0 and 18 cm.');
  });

  it('says the blade has to move first when no cut fits on the body where it sits', () => {
    const text = 'The blade sits outside the body. Move it inside first with "Blade ahead of the rear axle" and "Blade to the left of the middle".';
    expect(geometryError(refused({key: 'mower_width', min: 0, max: 0}))).toBe(text);
    expect(geometryError(refused({key: 'mower_width', max: 0}))).toBe(text);
  });
});
