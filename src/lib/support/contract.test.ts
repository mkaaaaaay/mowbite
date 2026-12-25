import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {isObj} from '../mergeChanges';
import {FIELDS, NEVER_READ, OS, type Spec} from './fields';

// The field lists against MowBite OS's pinned contract (os-api.schema.json): every source of a package is a method of
// it, every field of its answer is decided in fields.ts, and none of the methods a package must never read is one.

type Def = {$ref?: string; type?: string | string[]; properties?: Record<string, Def>; items?: Def; anyOf?: Def[]; oneOf?: Def[]; allOf?: Def[]};
const api = JSON.parse(readFileSync(new URL('../os-api.schema.json', import.meta.url), 'utf8')) as {
  'x-methods': Record<string, {result: string}>;
  'x-geometry': Record<string, {type: string}>;
  $defs: Record<string, Def>;
};
const defs = api.$defs;
const resolve = (d: Def): Def => (d.$ref ? resolve(defs[d.$ref.split('/').pop()!]) : d);
const types = (d: Def) => [d.type ?? []].flat();

// what the contract has and no list decides, as paths: a field not named (also not by '*'), an object or a list given
// as a plain value (pick would always leave it out)
function undecided(def: Def, spec: Spec, path: string): string[] {
  if (spec === false) return [];
  const d = resolve(def);
  // each variant decided by the same spec
  const variants = [...(d.anyOf ?? []), ...(d.oneOf ?? []), ...(d.allOf ?? [])];
  if (variants.length) return [...new Set(variants.flatMap((v) => undecided(v, spec, path)))];
  if (d.properties) {
    if (!isObj(spec)) return [`${path}: an object, without a list of its fields`];
    return Object.entries(d.properties).flatMap(([k, sub]) => (Object.hasOwn(spec, k) ? undecided(sub, spec[k], `${path}.${k}`) : [`${path}.${k}`]));
  }
  const t = types(d);
  if (t.includes('array') && d.items) {
    if (!Array.isArray(spec)) return [`${path}: a list, without a spec of its items`];
    return undecided(d.items, spec[0], `${path}[]`);
  }
  const nested = t.some((x) => x === 'object' || x === 'array');
  if (typeof spec !== 'object' && nested && t.every((x) => x === 'object' || x === 'array' || x === 'null')) return [`${path}: ${t.join('|')}, given as a plain value`];
  return [];
}

describe('the support package against MowBite OS contract', () => {
  const methods = Object.keys(OS);

  it('reads only methods of the contract', () => {
    expect(methods.filter((m) => !(m in api['x-methods']))).toEqual([]);
  });

  it('never one it must not read', () => {
    expect(methods.filter((m) => NEVER_READ.some((n) => n.test(m)))).toEqual([]);
    expect(NEVER_READ.some((n) => n.test('sensors.list'))).toBe(true);
  });

  it.each(methods)('decides every field of %s', (m) => {
    const result = defs[api['x-methods'][m].result.split('/').pop()!];
    expect(undecided(result, OS[m as keyof typeof OS], m)).toEqual([]);
  });

  it('decides every field of every event', () => {
    const events = Object.keys(defs).filter((k) => k === 'event' || k.startsWith('event.'));
    expect(events.length).toBeGreaterThan(20);
    expect(events.flatMap((k) => undecided(defs[k], FIELDS.events[0], k))).toEqual([]);
  });

  it('decides every field of robot_state', () => {
    expect(undecided(defs.robot_state, FIELDS.state, 'robot_state')).toEqual([]);
  });

  it('names every size of the mower that is no number, its value is a list', () => {
    const settings = OS['robot.geometry.get'].settings;
    expect(Object.entries(api['x-geometry']).filter(([k, g]) => g.type !== 'number' && !Object.hasOwn(settings, k))).toEqual([]);
  });

  it('turns red for a field it does not know', () => {
    const def: Def = {type: 'object', properties: {a: {type: 'string'}, b: {type: ['object', 'null'], properties: {c: {type: 'integer'}}}, d: {type: 'array', items: {type: 'object'}}}};
    expect(undecided(def, {a: true, b: {}, d: true}, 'x')).toEqual(['x.b.c', 'x.d: a list, without a spec of its items']);
    expect(undecided(def, {a: true, b: false, d: [{'*': true}]}, 'x')).toEqual([]);
    const either: Def = {type: 'object', properties: {e: {anyOf: [{type: 'null'}, {type: 'object', properties: {f: {type: 'string'}}}]}}};
    expect(undecided(either, {e: {}}, 'x')).toEqual(['x.e.f']);
    expect(undecided(either, {e: true}, 'x')).toEqual(['x.e: an object, without a list of its fields']);
  });
});
