import {demoSetup} from '@/lib/demo/setup';
import {RPC} from '@/lib/openmower';
import {EMERGENCY_BITS} from '@/lib/reasonTexts';
import type {Setup, SetupPart, SetupStep} from '@/lib/setup';
import {describe, expect, it} from 'vitest';
import {checkedOf, driveAt, measuredOf, sceneOf, workOf, type Around} from './stepScene';

const STEPS = (demoSetup(() => {}, () => false, () => {}).methods[RPC.setupGet]({}) as Setup).steps;
const stepOf = (id: string, o: Partial<SetupStep> = {}): SetupStep => ({...STEPS.find((s) => s.id === id)!, ...o});
const show = (step: SetupStep, around: Partial<Around> = {}) => sceneOf(step, 'tron', {restarts: false, given: {}, field: null, steps: STEPS, drive: 'docked', emergency: 0, ...around})!;
const withParts = (id: string, states: string[], o: Partial<SetupStep> = {}) =>
  stepOf(id, {state: 'running', parts: stepOf(id).parts.map((p, i) => ({...p, state: (states[i] ?? 'open') as SetupPart['state']})), ...o});
const INPUT_ACTIVE = [{reason: 'INPUT_ACTIVE', message: ''}] as unknown as SetupStep['blocked'];
const said = (id: string, ok: boolean | null, value: unknown = 1) => ({id, texts: {}, value, unit: '', min: null, max: null, ok});

describe('what the stage shows of a step', () => {
  it('is nothing for one without a stage', () => {
    for (const id of ['stop', 'lift']) expect(show(stepOf(id))).toBeNull();
  });
  it.each(['board', 'correction', 'ntrip', 'fix', 'wheels', 'blade', 'ground', 'summary', 'area'])('%s is green only once the mower says it passed', (id) => {
    for (const state of ['locked', 'open', 'running', 'failed', 'skipped', 'stale'] as const) expect(show(stepOf(id, {state})).saved).toBe(false);
    expect(show(stepOf(id, {state: 'ok'})).saved).toBe(true);
  });
});

describe('the step hardware', () => {
  const hardware = (state: SetupStep['state']) => ({...stepOf('board'), id: 'hardware', check: 'hardware', state});
  it('is off until it passed, and under way while MowBite OS restarts for it', () => {
    expect(show(hardware('open')).shown).toEqual({runs: false, on: false});
    expect(show(hardware('open'), {restarts: true}).shown).toEqual({runs: true, on: false});
    expect(show(hardware('ok'), {restarts: true})).toMatchObject({shown: {runs: true, on: false}, saved: false});
    expect(show(hardware('ok'))).toMatchObject({shown: {runs: false, on: true}, saved: true});
  });
});

describe('the step board', () => {
  const good = (state: SetupStep['state'], values: SetupStep['values']) => show(stepOf('board', {state, values})).shown;
  it('has a part right once each of its values is', () => {
    const values = [said('status_rate', true), said('firmware', null), said('battery', true), said('motors', false)];
    expect(good('running', values)).toMatchObject({runs: true, failed: false, good: {board: false, battery: true, motors: false, inputs: false}});
  });
  it('has those without a value right with the step', () => {
    const values = [said('status_rate', true), said('battery', true)];
    expect(good('running', values)).toMatchObject({good: {board: true, battery: true, motors: false, inputs: false}});
    expect(good('ok', values)).toMatchObject({good: {board: true, battery: true, motors: true, inputs: true}});
  });
  it('never has one right the mower says is wrong', () => {
    expect(good('failed', [said('status_rate', false), said('battery', true)])).toMatchObject({failed: true, good: {board: false, battery: true, motors: false, inputs: false}});
  });
});

describe('the steps of the position', () => {
  it('shows the source picked, green while it is the stored one', () => {
    const stored = (value: unknown) => stepOf('correction', {state: 'ok', inputs: stepOf('correction').inputs.map((i) => ({...i, value}))});
    expect(show(stepOf('correction')).shown).toEqual({source: null, flows: false});
    expect(show(stepOf('correction'), {given: {correction: 'radio'}})).toMatchObject({shown: {source: 'radio', flows: true}, saved: false});
    expect(show(stored('ntrip'))).toMatchObject({shown: {source: 'ntrip', flows: true}, saved: true});
    expect(show(stored('ntrip'), {given: {correction: 'radio'}})).toMatchObject({shown: {source: 'radio'}, saved: false});
  });
  it('has corrections arrive only once the mower says so', () => {
    expect(show(stepOf('ntrip')).shown).toEqual({source: 'ntrip', flows: false});
    expect(show(stepOf('ntrip', {state: 'ok'})).shown).toEqual({source: 'ntrip', flows: true});
  });
  it('has the accuracy the mower reports, none while it reports none', () => {
    expect(show(stepOf('fix')).shown).toEqual({runs: false, accuracy: null});
    expect(show(stepOf('fix', {state: 'running', values: [said('accuracy', null, 0.353)]})).shown).toEqual({runs: true, accuracy: 0.353});
  });
});

describe('the steps with the mower propped up', () => {
  it.each(['stop_moving', 'no_command', 'silence', 'driver_end'])('has the check %s on the stage', (check) => {
    expect(show({...stepOf('board'), id: `fw_${check}`, check, state: 'running'})).toMatchObject({kind: check, shown: {up: true, runs: true}});
  });
  it('stands on the floor until it starts', () => {
    for (const state of ['locked', 'open', 'skipped', 'stale'] as const) expect(workOf(stepOf('wheels', {state}))).toMatchObject({up: false, runs: false, part: null});
    for (const state of ['running', 'ok', 'failed'] as const) expect(workOf(stepOf('wheels', {state})).up).toBe(true);
  });
  it('has the part that runs and how many passed', () => {
    expect(workOf(withParts('wheels', ['ok', 'ok', 'waiting']))).toMatchObject({part: 'left', done: 2, input: false, asks: false});
    expect(workOf(withParts('wheels', ['ok', 'failed', 'open'], {state: 'failed'}))).toMatchObject({part: null, done: 1, failed: true});
  });
  it('has an input on only while the mower says so, of the part that runs', () => {
    const at = (i: number, o: Partial<SetupStep> = {}) => workOf(withParts('blade', [...Array(i).fill('ok'), 'waiting'], o)).input;
    for (const i of [3, 4, 5]) expect([at(i), at(i, {blocked: INPUT_ACTIVE})]).toEqual([false, true]);
    // one that stops by itself has none, neither has a step that doesn't run
    expect(at(0, {blocked: INPUT_ACTIVE})).toBe(false);
    for (const state of ['open', 'failed', 'ok'] as const) expect(at(3, {state, blocked: INPUT_ACTIVE})).toBe(false);
    // any other reason isn't one
    expect(at(3, {blocked: [{reason: 'EMERGENCY', message: ''}] as unknown as SetupStep['blocked']})).toBe(false);
  });
  it('says nothing of the wheel that turns while it is asked which one', () => {
    const asks = withParts('wheels', ['ok', 'ok', 'ok', 'ok', 'waiting'], {inputs: stepOf('wheels').inputs.map((i) => ({...i, ask: true}))});
    const sides = ['left', 'right'].map((value) => show({...asks, values: [said('wheel', null, value)]}));
    expect(sides[0]).toEqual(sides[1]);
    expect(sides[0].shown).toEqual({up: true, runs: true, part: 'one_wheel', asks: true, input: false, failed: false, done: 4});
  });
});

describe('the release', () => {
  const passed = (...ids: string[]) => STEPS.map((s) => ({...s, state: ids.includes(s.id) ? ('ok' as const) : ('open' as const)}));
  it('lights up what passed and nothing else', () => {
    expect(checkedOf(passed())).toEqual([]);
    expect(checkedOf(passed('blade', 'stop', 'fix'))).toEqual(['stop', 'blade']);
    for (const state of ['failed', 'skipped', 'stale', 'running'] as const) expect(checkedOf([stepOf('wheels', {state})])).toEqual([]);
  });
  it('has nothing from the measurement of the firmware', () => {
    expect(checkedOf([{...stepOf('wheels', {state: 'ok'}), firmware: true}])).toEqual([]);
  });
  it('is under way while MowBite OS restarts, and green only after it', () => {
    expect(show(stepOf('summary'), {steps: []})).toMatchObject({kind: 'release', shown: {passed: [], restarts: false}, saved: false});
    expect(show(stepOf('summary', {state: 'ok'}), {restarts: true})).toMatchObject({shown: {restarts: true}, saved: false});
    expect(show(stepOf('summary', {state: 'ok'}))).toMatchObject({shown: {restarts: false}, saved: true});
  });
});

describe('the steps in the garden', () => {
  const opens = (open: string, state: SetupStep['state'] = 'open') => ({...stepOf('area'), id: open, open, state}) as SetupStep;
  it('has the dock and the lawn only once the mower has them', () => {
    const at = (...steps: SetupStep[]) => show(opens('mow'), {steps}).shown;
    expect(at()).toMatchObject({step: 'mow', dock: false, area: false});
    expect(at(opens('dock', 'skipped'), opens('recording', 'stale'))).toMatchObject({dock: false, area: false});
    expect(at(opens('dock', 'ok'), opens('recording', 'ok'))).toMatchObject({dock: true, area: true});
  });
  it.each(['dock', 'recording', 'calibration', 'dock_test', 'mow'])('%s is green only once it passed', (open) => {
    for (const state of ['locked', 'open', 'running', 'failed', 'skipped', 'stale'] as const) expect(show(opens(open, state))).toMatchObject({kind: 'garden', saved: false});
    expect(show(opens(open, 'ok')).saved).toBe(true);
  });
  it('has the mower where its state says', () => {
    expect(['UNDOCKING', 'MOWING', 'PAUSED', 'DOCKING'].map((s) => driveAt(s, false))).toEqual(['leaves', 'mows', 'paused', 'returns']);
    expect([driveAt('IDLE', true), driveAt('IDLE', false), driveAt(undefined, false)]).toEqual(['docked', 'stands', 'stands']);
  });
});

describe('the steps of the firmware\'s measurement', () => {
  const MEASURE = ['fw_link', 'fw_stop', 'fw_lift', 'fw_bumper', 'fw_latch', 'fw_wheels', 'fw_stop_moving', 'fw_no_command', 'fw_silence', 'fw_setpoint', 'fw_driver_end', 'fw_blade'];
  const fw = (id: string, o: Partial<SetupStep> = {}): SetupStep => ({...stepOf('board'), firmware: true, parts: [], id, ...CHECKS[id], ...o});
  const CHECKS: Record<string, Partial<SetupStep>> = Object.fromEntries(
    MEASURE.map((id) => {
      const name = id.slice(3);
      if (['stop', 'lift', 'bumper'].includes(name)) return [id, {check: 'input', symbol: name}];
      return [id, {check: name === 'setpoint' ? 'silence' : name}];
    }),
  );
  const [STOP, LIFT, COLLISION, LATCH] = ['STOP', 'LIFT', 'COLLISION', 'LATCH'].map((f) => 2 ** EMERGENCY_BITS.indexOf(f));
  const latch = (part: string, emergency: number, blocked: SetupStep['blocked'] = []) =>
    show(fw('fw_latch', {state: 'running', blocked, parts: [{id: part, state: 'waiting', texts: {}}]}), {emergency}).shown;

  it('has a picture of its own for the last command', () => {
    expect(show(fw('fw_setpoint')).kind).toBe('setpoint');
    expect(show(fw('fw_silence')).kind).toBe('silence');
    expect(show(fw('fw_link', {state: 'running'}))).toMatchObject({kind: 'link', shown: {up: true, runs: true}, saved: false});
  });
  it('has an input on only while the emergency stop names it', () => {
    expect(latch('stop_hold', 0)).toMatchObject({part: 'stop_hold', input: false});
    expect(latch('stop_hold', LATCH)).toMatchObject({input: false});
    expect(latch('stop_hold', LATCH | LIFT)).toMatchObject({input: false});
    expect(latch('stop_hold', LATCH | STOP)).toMatchObject({input: true});
    expect(latch('stop_free', LATCH | STOP)).toMatchObject({input: true});
    expect(latch('lift_hold', LIFT)).toMatchObject({input: true});
    expect(latch('bumper_right', COLLISION)).toMatchObject({input: true});
    expect(latch('unknown', STOP)).toMatchObject({input: false});
  });
  it('has none on that is left from the part before', () => {
    for (const reason of ['EMERGENCY', 'INPUT_ACTIVE']) expect(latch('bumper_right', COLLISION, [{reason, message: ''}] as unknown as SetupStep['blocked'])).toMatchObject({input: false});
  });
  it('releases only what every measurement of it passed for', () => {
    const all = MEASURE.map((id) => fw(id, {state: 'ok'}));
    expect(measuredOf(all)).toEqual(['stop', 'lift', 'bumper', 'board', 'wheels', 'blade']);
    expect(measuredOf(all.map((s) => (s.id === 'fw_setpoint' ? {...s, state: 'failed'} : s)))).not.toContain('wheels');
    expect(measuredOf(all.map((s) => (s.id === 'fw_latch' ? {...s, state: 'stale'} : s)))).toEqual(['board', 'wheels', 'blade']);
    expect(measuredOf([])).toEqual([]);
    const release = {...fw('fw_release'), check: 'firmware'};
    expect(show({...release, state: 'ok'}, {steps: all})).toMatchObject({kind: 'measured', saved: true, shown: {restarts: false}});
    expect(show({...release, state: 'ok'}, {steps: all, restarts: true})).toMatchObject({saved: false, shown: {restarts: true}});
  });
});
