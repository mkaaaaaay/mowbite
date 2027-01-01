import {afterEach, describe, expect, it, vi} from 'vitest';
import {RPC} from '../openmower';
import api from '../os-api.schema.json';
import {sha256Js} from '../sha256';
import {fromBase64} from '../base64';
import {demoAlarm} from './alarm';

type Def = {required?: string[]; properties: Record<string, Def>; items?: Def};
const defs = (api as unknown as {$defs: Record<string, Def>}).$defs;
const events: string[] = [];
const mower = (flags: Record<string, unknown> = {}) => {
  events.length = 0;
  vi.stubGlobal('window', {mowbiteDemoOsApi: 158, mowbiteDemoCameras: true, ...flags});
  const methods = demoAlarm((_, text) => events.push(text), () => 'dock');
  return {methods, call: <T = Record<string, unknown>>(m: string, p: object = {}) => methods[m](p) as T};
};
afterEach(() => vi.unstubAllGlobals());

describe("the demo mower's alarm", () => {
  it('answers with every field of the contract, and no more methods than an older MowBite OS has', () => {
    const {call, methods} = mower();
    expect(Object.keys(call(RPC.alarmSettingsGet)).sort()).toEqual([...defs['alarm.settings.get.result'].required!].sort());
    const list = defs['alarm.photos.list.result'];
    const got = call<{photos: object[]; alarms: object[]}>(RPC.alarmPhotosList);
    expect(Object.keys(got).sort()).toEqual([...list.required!].sort());
    expect(Object.keys(got.photos[0]).sort()).toEqual([...list.properties.photos.items!.required!].sort());
    expect(Object.keys(got.alarms[0]).sort()).toEqual([...list.properties.alarms.items!.required!].sort());
    expect(Object.keys(methods)).toEqual(expect.arrayContaining([RPC.alarmRaise, RPC.alarmCodeSet, RPC.alarmPhotosDelete]));
    const old = mower({mowbiteDemoOsApi: 155});
    expect(Object.keys(old.methods).sort()).toEqual([RPC.alarmClear, RPC.alarmGet, RPC.alarmPause, RPC.alarmSettingsGet, RPC.alarmSettingsSet].sort());
    expect(old.call(RPC.alarmSettingsGet)).not.toHaveProperty('code_set');
    expect(mower({mowbiteDemoCameras: false}).methods).not.toHaveProperty(RPC.alarmPhotosList);
  });

  it('is set off by hand once, until cleared', () => {
    const {call} = mower();
    expect(call(RPC.alarmRaise)).toEqual({raised: true});
    expect(call(RPC.alarmRaise)).toEqual({raised: false});
    expect(call(RPC.alarmGet)).toMatchObject({state: 'taken', reason: 'RAISED'});
    expect(call(RPC.alarmClear)).toEqual({cleared: true});
  });

  it('tells only that there is a code', () => {
    const {call} = mower();
    expect(() => call(RPC.alarmCodeSet, {code: ['home', 'start', 'home']})).toThrow('code');
    expect(call(RPC.alarmCodeSet, {code: ['home', 'start', 'home', 'power']})).toEqual({code_set: true});
    expect(call(RPC.alarmSettingsGet)).toMatchObject({code_set: true});
    expect(call(RPC.alarmCodeSet, {code: []})).toEqual({code_set: false});
  });

  it('gives the photos page by page, each whole, and none once deleted', () => {
    const {call} = mower();
    type List = {alarms: {alarm: number; photos: number}[]; photos: {name: string}[]; more: boolean};
    const first = call<List>(RPC.alarmPhotosList, {limit: 12});
    const next = call<List>(RPC.alarmPhotosList, {before: first.photos.at(-1)!.name, limit: 12});
    expect([first.more, next.more]).toEqual([true, false]);
    expect(new Set([...first.photos, ...next.photos].map((p) => p.name)).size).toBe(first.alarms[0].photos);
    const {name} = first.photos[0];
    const image = call<{data: string; sha256: string; type: string}>(RPC.alarmPhotosImage, {name});
    expect([sha256Js(fromBase64(image.data)), image.type]).toEqual([image.sha256, 'image/jpeg']);
    expect(call(RPC.alarmPhotosDelete, {alarm: first.alarms[0].alarm})).toEqual({removed: first.alarms[0].photos});
    expect(() => call(RPC.alarmPhotosImage, {name})).toThrow('photo gone');
    expect(JSON.parse(events[0])).toMatchObject({type: 'ALARM_PHOTOS', what: 'deleted'});
    call(RPC.alarmPhotosDelete);
    expect(call(RPC.alarmPhotosList)).toMatchObject({alarms: [], photos: [], more: false});
  });
});
