import {describe, expect, it} from 'vitest';
import {cameraRow, CAMERAS, readLook, readSeen} from './cameraSensors';

const [front, left] = CAMERAS;
const row = (camera: typeof front, values: Record<string, string>) => cameraRow(camera, (id) => values[id]);
const frontRow = (state: string, seen = 'none (4.9/s, 86 ms)', fps = '0.000000') => row(front, {stereo_state: state, stereo_obstacles: seen, stereo_fps: fps});
const leftRow = (state: string, seen = 'none', rate = '1.990000') => row(left, {vision_state: state, vision_last: seen, vision_rate: rate});
// (spaces that don't break read like the others)
const note = (r: {note?: string}) => r.note?.replaceAll('\u00a0', ' ');

describe('what a camera saw, in the words of the mower', () => {
  it('is nothing, or things with their score and place, the rest counted', () => {
    expect(readSeen('none')).toEqual({things: [], more: 0});
    expect(readSeen('person 0.87, sports ball 1.00, 17 0.51 (+2)')).toEqual({things: [{name: 'person'}, {name: 'sports ball'}, {name: ''}], more: 2});
    expect(readSeen('person 0.87 at 2.3 m, cat 0.61 at 0.8 m or nearer, dog 0.70 without a place')).toEqual({
      things: [{name: 'person', m: 2.3}, {name: 'cat'}, {name: 'dog'}],
      more: 0,
    });
  });

  it('is unknown in any other form', () => {
    for (const text of [undefined, '', 'None', 'none ', 'person', 'person 0.9', 'person 0.87 at 2 m', 'person 0.87;cat 0.61', '(+2)', 'person 0.87 (+x)', 'inference has not ended after 2.0 s'])
      expect(readSeen(text), text).toBeUndefined();
  });

  it('comes with the rate, the time and the shapes for the front camera', () => {
    expect(readLook('none (4.9/s, 86 ms)')).toEqual({seen: {things: [], more: 0}, rate: 4.9, ms: 86});
    expect(readLook('person 0.87 at 2.3 m (+1) (5.0/s, 90 ms)')).toEqual({seen: {things: [{name: 'person', m: 2.3}], more: 1}, rate: 5, ms: 90});
    for (const shapes of ['none, ground to 3.1 m, 12 ms', 'late (4 so far)', 'off: no depth'])
      expect(readLook(`none (4.9/s, 86 ms); shapes ${shapes}`).seen, shapes).toEqual({things: [], more: 0});
    expect(readLook('none (4.9/s, 86 ms); shapes 3, the nearest at 1.2 m, ground to 3.1 m, 12 ms').seen).toEqual({things: [{name: '', m: 1.2}], more: 2});
  });

  it('is only the reason without sight, and nothing in any other form', () => {
    expect(readLook('TOO_DARK: luma 20 below 35')).toEqual({reason: 'TOO_DARK'});
    expect(readLook('COVERED: ')).toEqual({reason: 'COVERED'});
    for (const text of [undefined, '', 'none', 'none (4.9/s)', 'none (inf/s, 86 ms)', 'someone (4.9/s, 86 ms)', 'none (4.9/s, 86 ms), new', 'none (4.9/s, 86 ms); shapes many', 'too dark: 20'])
      expect(readLook(text), text).toEqual({});
  });
});

describe('the row of a camera', () => {
  it('has a word for the states of tron_vision, with the reason the mower gives for the camera', () => {
    const words = (names: string[]) => names.map((s) => [s, leftRow(`${s}: detail`).state, leftRow(`${s}: detail`).note ?? '']);
    expect(words(['starting', 'off', 'selftest', 'waiting_idle', 'paused_blade', 'paused_driver', 'paused_hot'])).toEqual([
      ['starting', 'Starting', ''],
      ['off', 'Off', ''],
      ['selftest', 'Self-test', 'The camera is still testing itself after the start, for that the mower has to stand with the blade off'],
      ['waiting_idle', 'Self-test', 'The camera is still testing itself after the start, for that the mower has to stand with the blade off'],
      ['paused_blade', 'Paused', 'Not while the blade is running'],
      ['paused_driver', 'Paused', 'The hardware driver is not reporting, the camera waits for it'],
      ['paused_hot', 'Too hot', "The mower's computer is too hot, the camera pauses"],
    ]);
    const noPicture = 'The camera gives no picture right now';
    const notSetUp = 'The camera is not set up on the mower';
    expect(words(['no_frames', 'stalled', 'camera_error', 'locked', 'waiting_setup', 'not_configured', 'model_missing', 'model_mismatch', 'model_error', 'failed'])).toEqual([
      ['no_frames', 'No picture', noPicture],
      ['stalled', 'No picture', noPicture],
      ['camera_error', 'No picture', noPicture],
      ['locked', 'Locked', "The mower's system crashed while this camera ran, it stays off until it's unlocked"],
      ['waiting_setup', 'Not set up', notSetUp],
      ['not_configured', 'Not set up', notSetUp],
      ['model_missing', 'Not set up', notSetUp],
      ['model_mismatch', 'Not set up', notSetUp],
      ['model_error', 'Fault', notSetUp],
      ['failed', 'Fault', noPicture],
    ]);
  });

  it('shows a state it does not know as it came, and claims nothing about what it sees', () => {
    expect(frontRow('constructor')).toEqual({state: 'constructor', note: undefined, facts: []});
    expect(leftRow('Something new, in words')).toEqual({state: 'Something new, in words', note: undefined, facts: []});
  });

  it('goes on with what the front camera sees while only its live picture fails', () => {
    const seen = 'none (4.9/s, 86 ms)';
    const facts = [['Images analyzed', '4.9/s'], ['Processing time per image', '86 ms']];
    const note = 'Nothing detected · 4.9\u00a0images/s';
    for (const state of ['encoder_missing', 'encoder_error: out of memory']) {
      expect(row(front, {stereo_state: state, stereo_obstacles: seen}), state).toEqual({state: 'Running', note, facts: [...facts, ['Live view', 'not working']]});
      expect(row(front, {stereo_state: state}), state).toEqual({state: 'Live view not working', note: undefined, facts: []});
    }
  });

  it('is no fault while the live picture is only being prepared', () => {
    const stereo_state = 'encoder_error: stream not prepared yet';
    expect(row(front, {stereo_state}).state).toBe('Starting');
    expect(row(front, {stereo_state, stereo_obstacles: 'none (4.9/s, 86 ms)'})).toMatchObject({state: 'Running', facts: [['Images analyzed', '4.9/s'], ['Processing time per image', '86 ms']]});
  });

  it('is a dash without a value, whatever else came', () => {
    expect(row(front, {stereo_obstacles: 'none (4.9/s, 86 ms)'})).toEqual({state: '–', facts: []});
    expect(leftRow('')).toEqual({state: '–', facts: []});
  });

  it('says what it sees and how many pictures it goes through', () => {
    expect([frontRow('ready').state, note(frontRow('ready'))]).toEqual(['Ready', 'Nothing detected · 4.9 images/s']);
    expect([leftRow('running').state, note(leftRow('running'))]).toEqual(['Running', 'Nothing detected · 2.0 images/s']);
    expect(note(frontRow('streaming', 'person 0.87 at 2.3 m, hedgehog 0.80 at 0.8 m, 17 0.60 at 3.0 m (+1) (4.9/s, 86 ms)'))).toBe(
      'Detected: Person (2.3 m), Hedgehog (0.8 m) and 2 more · 4.9 images/s',
    );
    expect(note(leftRow('running', 'bench 0.87, 17 0.60, cat 0.55'))).toBe('Detected: bench, Object, Cat · 2.0 images/s');
  });

  it('says why the front camera sees nothing', () => {
    expect(frontRow('ready', 'TOO_DARK: luma 20 below 35')).toMatchObject({state: 'Ready', note: 'Too dark to see'});
  });

  it('claims nothing detected neither from another form, nor before the first picture, nor while it does not look', () => {
    expect(frontRow('ready', 'nothing').note).toBeUndefined();
    expect(note(leftRow('running', 'none', '0.000000'))).toBe('0.0 images/s');
    expect(note(leftRow('running', '', '1.990000'))).toBe('2.0 images/s');
    for (const state of ['starting', 'off', 'paused_hot', 'failed', 'brand_new']) {
      expect(leftRow(state).note ?? '', state).not.toMatch(/Nothing|images/);
      expect(leftRow(state).facts, state).toEqual([]);
    }
  });

  it('opens with what it reports, the live picture off only while ready without a problem', () => {
    const facts = (r: {facts: [string, string][]}) => r.facts.map((f) => f.join(': ').replaceAll('\u00a0', ' '));
    expect(facts(frontRow('ready'))).toEqual(['Images analyzed: 4.9/s', 'Processing time per image: 86 ms', 'Live view: off, nobody watching']);
    expect(facts(frontRow('streaming', undefined, '24.310000'))).toEqual(['Images analyzed: 4.9/s', 'Processing time per image: 86 ms', 'Live view: 24.3 images/s']);
    expect(facts(frontRow('ready: encoder: no buffer'))).toEqual(['Images analyzed: 4.9/s', 'Processing time per image: 86 ms']);
    expect(facts(frontRow('ready', 'nothing'))).toEqual(['Live view: off, nobody watching']);
    expect(facts(leftRow('running'))).toEqual(['Images analyzed: 2.0/s']);
  });
});
