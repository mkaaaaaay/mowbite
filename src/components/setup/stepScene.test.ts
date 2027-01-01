import {demoSetup} from '@/lib/demo/setup';
import {RPC} from '@/lib/openmower';
import type {Setup, SetupStep} from '@/lib/setup';
import {describe, expect, it} from 'vitest';
import {sceneOf} from './stepScene';

const STEPS = (demoSetup(() => {}, () => false, () => {}).methods[RPC.setupGet]({}) as Setup).steps;
const stepOf = (id: string, o: Partial<SetupStep> = {}): SetupStep => ({...STEPS.find((s) => s.id === id)!, ...o});
const show = (step: SetupStep, {restarts = false, given = {}} = {}) => sceneOf(step, 'tron', restarts, given)!;
const said = (id: string, ok: boolean | null, value: unknown = 1) => ({id, texts: {}, value, unit: '', min: null, max: null, ok});

describe('what the stage shows of a step', () => {
  it('is nothing for one without a stage', () => {
    expect(show(stepOf('wheels'))).toBeNull();
  });
  it.each(['board', 'correction', 'ntrip', 'fix'])('%s is green only once the mower says it passed', (id) => {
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
