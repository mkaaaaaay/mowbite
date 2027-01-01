import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {demoSetup} from '@/lib/demo/setup';
import {RPC} from '@/lib/openmower';
import type {Geometry} from '@/lib/mowerBody';
import type {Setup, SetupStep as Step} from '@/lib/setup';
import {SetupStep} from './SetupStep';
import {StepParts} from './StepParts';

vi.mock('next/navigation', () => ({useRouter: () => ({push: () => {}, replace: () => {}})}));

const act = {start: () => {}, answer: () => {}, skip: () => {}, abort: () => {}};
const render = (setup: Setup, step: Step, o: {busy?: boolean; sizes?: Geometry | null} = {}) =>
  renderToStaticMarkup(createElement(SetupStep, {setup, step, lang: 'en', sizes: null, onSizes: () => {}, busy: false, error: null, act, ...o}));

describe('a running step', () => {
  it('can be cancelled while another call of the page is still out', () => {
    const demo = demoSetup(() => {}, () => false, () => {});
    const get = () => demo.methods[RPC.setupGet]({}) as Setup;
    demo.methods[RPC.setupStart]({step: 'board', version: get().version});
    const setup = get();
    const step = setup.steps.find((s) => s.id === 'board')!;
    expect(step.state).toBe('running');
    const html = render(setup, step, {busy: true});
    const cancel = html.match(/<button[^>]*>Cancel<\/button>/)?.[0];
    expect(cancel).toBeDefined();
    expect(cancel).not.toContain('disabled');
  });

  it("doesn't show how the attempt before it ended", () => {
    const demo = demoSetup(() => {}, () => false, () => {});
    const setup = demo.methods[RPC.setupGet]({}) as Setup;
    const board = setup.steps.find((s) => s.id === 'board')!;
    const result = {ok: false, reason: 'STOPPED', message: '', part: null, skip: null, note: null, t: 1, attempt: 1, firmware: ''};
    const html = (state: Step['state']) => render(setup, {...board, state, result});
    expect(html('failed')).toContain('Not passed');
    expect(html('running')).not.toContain('Not passed');
  });
});

describe('an input still held after its emergency came', () => {
  const draw = (o: Partial<Step>, value: number | null = 0.1) => {
    const demo = demoSetup(() => {}, () => false, () => {});
    const setup = demo.methods[RPC.setupGet]({}) as Setup;
    const lift = setup.steps.find((s) => s.id === 'lift')!;
    const step: Step = {...lift, state: 'running', blocked: [{reason: 'INPUT_ACTIVE', message: ''}], ...o};
    const parts = step.parts.map((p, i) => ({...p, state: i ? ('open' as const) : ('waiting' as const)}));
    const values = step.check === 'input' ? step.parts.map((p) => ({id: p.id, texts: p.texts, value, unit: 's', min: null, max: 1.5, ok: null})) : [];
    return render(setup, {...step, parts, values});
  };
  const PUT_DOWN = 'Emergency stop triggered, now put it down';
  const LET_GO = 'Emergency stop triggered, now let go';

  it('says what to do now at the part, once', () => {
    const html = draw({});
    expect(html).toContain(PUT_DOWN);
    expect(html).not.toContain('data-blocked="INPUT_ACTIVE"');
    expect(draw({symbol: 'bumper'})).toContain(LET_GO);
    expect(draw({check: 'stop_moving', symbol: 'stop'})).toContain(LET_GO);
  });

  it("says a part's help only where the step doesn't say it already", () => {
    const help = 'Lift until it stops.';
    const texts = (name: string, h: string) => ({en: {name, help: h, fix: ''}, de: {name, help: h, fix: ''}});
    const draw = (said: string) => renderToStaticMarkup(createElement(StepParts, {parts: [{id: 'left', texts: texts('Left', help), state: 'waiting'}], said, lang: 'en'}));
    expect(draw('Wheels turn.')).toContain(help);
    expect(draw(`${help} Then put it down.`)).not.toContain(help);
  });

  it('says at the motion sensor that the mower has to stand level, not that an input is held', () => {
    const html = draw({check: 'imu', symbol: 'imu'});
    expect(html).toContain('t level yet. Put it down and leave it still for a moment.');
    expect(html).not.toContain('data-blocked="INPUT_ACTIVE"');
    expect(draw({check: 'imu', symbol: 'imu', blocked: []})).not.toContain('level yet');
  });

  it('keeps the reason before the emergency came and where nobody holds the input', () => {
    for (const html of [draw({}, null), draw({check: 'ground', symbol: 'ground'})]) {
      expect(html).toContain('data-blocked="INPUT_ACTIVE"');
      expect(html).not.toContain('Emergency stop triggered');
    }
  });
});

describe('a step with a choice', () => {
  const texts = {en: {name: 'Wiring', help: 'Connected as the guide says?', fix: ''}};
  const draw = (o: Partial<Step>, sizes: Geometry | null = null) => {
    const demo = demoSetup(() => {}, () => false, () => {});
    const setup = demo.methods[RPC.setupGet]({}) as Setup;
    const step: Step = {...setup.steps.find((s) => s.id === 'correction')!, symbol: null, texts, ...o};
    return render(setup, step, {sizes});
  };
  const input = (help: string, name = 'Wiring') => {
    const values = [{id: 'standard', texts: {en: {name: 'Wired as standard', help: '', fix: ''}}}];
    return {name: 'variant', type: 'choice' as const, ask: false, advanced: false, value: null, texts: {en: {name, help, fix: ''}}, values};
  };
  const count = (html: string, text: string) => html.split(text).length - 1;

  it("says the step's words once, the choice named by its heading", () => {
    const html = draw({inputs: [input('Connected as the guide says?')]});
    expect([count(html, 'Wiring'), count(html, 'Connected as the guide says?')]).toEqual([1, 1]);
    expect(html).toMatch(/<fieldset[^>]* aria-labelledby="step-correction"/);
  });

  it('keeps what an input says of its own', () => {
    const html = draw({inputs: [input('Which side?', 'Cable')]});
    expect(html).toContain('<legend>Cable</legend>');
    expect(html).toContain('Which side?');
  });

  it('shows no empty box for a mower that only gives its size, but its outline at the dimensions', () => {
    const setting = (value: number) => ({value, unit: 'm', settable: true});
    const sizes = {settings: {robot_front: setting(0.4), robot_rear: setting(0.2), robot_width: setting(0.4)}} as unknown as Geometry;
    expect(draw({}, sizes)).not.toContain('data-part="outline"');
    expect(draw({check: 'geometry'}, sizes)).toContain('data-part="outline"');
  });
});
