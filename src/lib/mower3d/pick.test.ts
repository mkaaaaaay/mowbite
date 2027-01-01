import {MOWER_ICONS} from '@/components/mapIcons';
import {describe, expect, it} from 'vitest';
import {TRON_PLATFORM} from '../openmower';
import {MOWERS} from './mowers';
import {pickMower, type MowerKey} from './pick';

describe('which mower the 3D view shows', () => {
  it('a Tron with MowBite OS before anything set', () => {
    expect(pickMower(TRON_PLATFORM, 'yf-nx-series', 'punisher')).toBe('tron');
    expect(pickMower(TRON_PLATFORM, null, undefined)).toBe('tron');
  });

  it('a Tron with its new wheels once the user said so, no other mower', () => {
    expect([null, 'old', 'new'].map((wheels) => pickMower(TRON_PLATFORM, null, undefined, wheels as 'old' | 'new' | null))).toEqual(['tron', 'tron', 'tron2']);
    expect(pickMower('yardforce_nx60i', 'yf-nx-series', undefined, 'new')).toBe('nx');
  });

  it('the mower whose sizes are set before the icon, which says only how it looks', () => {
    for (const platform of [null, 'yardforce_nx60i']) {
      expect(pickMower(platform, 'yf-nx-series', undefined)).toBe('nx');
      expect(pickMower(platform, 'yf-nx-series', 'nx100')).toBe('nx');
      expect(pickMower(platform, 'yf-nx-series', 'punisher')).toBe('punisher');
      expect(pickMower(platform, 'yf-nx-series', 'tron')).toBe('nx');
      expect(pickMower(platform, 'airseekers-tron', 'nx100')).toBe('tron');
    }
  });

  it('a Classic 500B by its sizes, whatever the icon', () => {
    for (const icon of [undefined, 'yf500', 'nx100', 'punisher']) expect(pickMower(null, 'yf-classic500', icon)).toBe('classic');
  });

  it('an SA650 by its sizes, whatever the icon', () => {
    for (const icon of [undefined, 'sa650', 'nx100']) expect(pickMower(null, 'yf-sa650', icon)).toBe('sa650');
  });

  it('a Tango E5 by its sizes, a MOWiT 500F by the icon too, also with their former sizes', () => {
    for (const model of ['jd-tango-e5-series', 'jd-tango-e5']) {
      for (const icon of [undefined, 'jd-tango', 'nx100']) expect(pickMower(null, model, icon)).toBe('tango');
      expect(pickMower(null, model, 'sabo-mowit')).toBe('mowit');
      expect(pickMower(null, model, 'sabo-mowit-2')).toBe('mowit2');
    }
  });

  it('the former sizes of an NX like the ones now', () => {
    expect(pickMower(null, 'yf-nx', undefined)).toBe('nx');
    expect(pickMower(null, 'yf-nx', 'punisher')).toBe('punisher');
  });

  it("the icon while the sizes are nobody's", () => {
    expect(pickMower(null, null, 'nx100')).toBe('nx');
    expect(pickMower(null, null, 'punisher')).toBe('punisher');
    expect(pickMower(null, null, 'tron')).toBe('tron');
    expect(pickMower(null, null, 'yf500')).toBe('classic');
    expect(pickMower(null, null, 'sa650')).toBe('sa650');
    expect(pickMower(null, null, 'jd-tango')).toBe('tango');
    expect(pickMower(null, null, 'sabo-mowit')).toBe('mowit');
    expect(pickMower(null, null, 'sabo-mowit-2')).toBe('mowit2');
  });

  it('none without either, nor for a mower that is none of these', () => {
    expect(pickMower(null, null, undefined)).toBeNull();
    expect(pickMower(null, null, 'triangle')).toBeNull();
    expect(pickMower('yardforce_sa650', 'one-without', 'nx100')).toBeNull();
  });

  it('one with the sizes it is drawn with', () => {
    for (const [key, icon] of [['tron', 'tron'], ['nx', 'nx100'], ['punisher', 'punisher'], ['classic', 'yf500'], ['sa650', 'sa650'], ['tango', 'jd-tango'], ['mowit', 'sabo-mowit'], ['mowit2', 'sabo-mowit-2']] as [MowerKey, string][]) expect(pickMower(null, MOWERS[key].model, icon)).toBe(key);
  });

  it('goes by icons there are', () => {
    const found = MOWER_ICONS.filter(({key}) => pickMower(null, null, key)).map(({key}) => key);
    expect(found).toEqual(['yf500', 'sa650', 'nx100', 'jd-tango', 'sabo-mowit', 'sabo-mowit-2', 'tron', 'punisher']);
  });
});
