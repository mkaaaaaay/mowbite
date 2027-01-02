import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {effects, newPage, rendered} from '@/test/hooks';

vi.mock('react', async () => (await import('@/test/hooks')).react);
const heard = vi.hoisted(() => new Set<(payload: string) => void>());
vi.mock('@/lib/mqttClient', () => ({onTopic: (_: string, l: (payload: string) => void) => (heard.add(l), () => void heard.delete(l))}));
const page = {visibilityState: 'visible', seen: new Set<() => void>()};
vi.stubGlobal('document', {
  get visibilityState() {
    return page.visibilityState;
  },
  addEventListener: (_: string, l: () => void) => page.seen.add(l),
  removeEventListener: (_: string, l: () => void) => page.seen.delete(l),
});

const {usePoll} = await import('./usePoll');
const ask = vi.fn(async () => {});
let over: (void | (() => void))[] = [];
const render = (o?: {on?: boolean; event?: string}) => {
  rendered(() => usePoll(ask, 1000, o));
  over = effects.splice(0).map((run) => run());
};
const said = (type: string) => heard.forEach((l) => l(JSON.stringify({type})));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  over.forEach((end) => end?.());
  newPage();
  vi.useRealTimers();
  ask.mockReset().mockImplementation(async () => {});
  page.visibilityState = 'visible';
});

describe('asking every so often', () => {
  it('asks at once, again after a while, and when the page is back', async () => {
    render();
    await vi.advanceTimersByTimeAsync(0);
    expect(ask).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(ask).toHaveBeenCalledTimes(2);
    page.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(5000);
    expect(ask).toHaveBeenCalledTimes(2);
    page.visibilityState = 'visible';
    page.seen.forEach((l) => l());
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it('asks nothing while it is off', async () => {
    render({on: false, event: 'ALARM'});
    await vi.advanceTimersByTimeAsync(5000);
    expect([ask.mock.calls.length, heard.size]).toEqual([0, 0]);
  });

  it('asks at once on its event, and once more where that came before the answer', async () => {
    let answer = () => {};
    render({event: 'ALARM'});
    await vi.advanceTimersByTimeAsync(0);
    said('ALARM_PHOTOS');
    expect(ask).toHaveBeenCalledTimes(1);
    ask.mockImplementationOnce(() => new Promise<void>((done) => (answer = done)));
    said('ALARM');
    said('ALARM');
    expect(ask).toHaveBeenCalledTimes(2);
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(ask).toHaveBeenCalledTimes(3);
  });
});
