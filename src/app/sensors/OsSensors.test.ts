import type {SensorInfo} from '@/hooks/useMowerSensors';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {textValue} from '@/lib/correctionSensors';
import OsSensors, {osSensorIds} from './OsSensors';

const infos = (...ids: string[]) => ids.map((id) => ({sensor_id: id, value_type: 'DOUBLE', has_critical_high: id === 'os_correction_age', upper_critical_value: 60}) as SensorInfo);
const html = (values: Record<string, string>, ids = Object.keys(values)) => renderToStaticMarkup(createElement(OsSensors, {infos: infos(...ids), value: (id: string) => values[id], history: {}}));
const rows = (markup: string) => [...markup.matchAll(/data-row="(\w+)"/g)].map((m) => m[1]);
const words = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('the cards of MowBite OS on the sensors page', () => {
  it('are missing on a mower that reports none of it', () => {
    expect(html({om_v_battery: '27.1', rain: 'dry'})).toBe('');
    expect(html({os_ntrip_state: 'connected'})).not.toContain('data-card="cameras"');
    expect(html({vision_state: 'running'})).not.toContain('data-card="corrections"');
  });

  it('have a row for each sensor there is', () => {
    expect(words(html({os_ntrip_state: 'connected', os_correction_age: '0.340000'}))).toBe('Correction data NTRIP Connected Correction data age 0.3 s');
    expect(rows(html({stereo_state: 'ready', vision_right_state: 'running', os_obstacle_sight: 'ok'}))).toEqual(['os_obstacle_sight', 'stereo_state', 'vision_right_state']);
    expect(words(html({os_obstacle_sight: 'NO_POSE'}))).toBe('Cameras Obstacle detection Can&#x27;t see The mower doesn&#x27;t know its position or heading yet');
  });

  it('have a dash without a value and the age red past its limit', () => {
    const none = words(html({}, ['os_ntrip_state', 'os_correction_age', 'os_obstacle_sight', 'stereo_state']));
    expect(none.match(/–/g)).toHaveLength(4);
    expect(html({os_correction_age: '75.000000'})).toMatch(/<strong class="[^"]*out[^"]*">75\.0/);
    expect(html({os_correction_age: '0.340000'})).not.toMatch(/<strong class="[^"]*out/);
  });

  it('leave every sensor they do not know to the others', () => {
    const ids = osSensorIds(infos('stereo_state', 'vision_rear_state', 'vision_last'));
    expect([...ids].sort()).toEqual(['os_correction_age', 'os_ntrip_state', 'os_obstacle_sight', 'stereo_fps', 'stereo_obstacles', 'stereo_state']);
    expect(['connected', 'dry', '', undefined].map(textValue)).toEqual(['connected', 'dry', '–', '–']);
  });
});
