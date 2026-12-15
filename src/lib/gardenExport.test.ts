import {describe, expect, it} from 'vitest';
import {exportParams, gardenExport} from './gardenExport';

describe('the garden file', () => {
  it('keeps what planning and driving need, nothing that says who or where', () => {
    const kept = exportParams({
      '/mower_logic/tool_width': 0.14,
      '/xbot_positioning/antenna_offset_x': -0.1,
      '/move_base_flex/FTCPlanner/speed_fast': 0.5,
      '/ll/services/diff_drive/wheel_distance_m': 0.325,
      '/ll/services/gps/datum_lat': 52.1,
      '/ll/services/gps/datum_long': 9.7,
      '/ll/services/gps/ntrip_password': 'x',
      '/ll/bind_ip': '10.0.0.2',
      '/xbot_monitoring/external_mqtt_enable': true,
    });
    expect(Object.keys(kept)).toEqual([
      '/ll/services/diff_drive/wheel_distance_m',
      '/move_base_flex/FTCPlanner/speed_fast',
      '/mower_logic/tool_width',
      '/xbot_positioning/antenna_offset_x',
    ]);
  });

  it('has the map closed as map.json has it and the run only with one', () => {
    const map = {areas: [{id: 'a', outline: [{x: 0, y: 0}, {x: 1, y: 0}, {x: 1, y: 1}], properties: {type: 'mow'}}], docking_stations: []};
    const g = gardenExport({created: 0, appVersion: '1', methods: null, map: map as never, planner: null, params: {}});
    expect(g.format).toBe('mowbite-garden-export');
    expect(g.map?.areas[0].outline).toHaveLength(4);
    expect('run' in g).toBe(false);
    expect('run' in gardenExport({created: 0, appVersion: '1', methods: null, map: null, planner: null, params: {}, startMap: null})).toBe(true);
  });
});
