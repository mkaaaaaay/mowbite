import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

const defer = <T>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return {promise, resolve, reject};
};
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('talking through the mower', () => {
  const log: string[] = [];
  let tracks: {stop: ReturnType<typeof vi.fn>}[];
  let mic = defer<MediaStream>();
  let start = defer<{url: string; seconds: number}>();
  let whip = defer<() => Promise<void>>();
  let closed: ReturnType<typeof vi.fn>;
  let lost: () => void;
  let events: (p: Buffer) => void;
  let refusal: unknown;

  const load = async () => {
    vi.resetModules();
    const real = await vi.importActual<typeof import('./rpc')>('./rpc');
    vi.doMock('./rpc', () => ({
      ...real,
      callApp: (method: string) => {
        log.push(method);
        if (method === 'talk.start') return refusal ? Promise.reject(refusal) : start.promise;
        return Promise.resolve({});
      },
    }));
    vi.doMock('./mqttClient', () => ({
      brokerHost: () => 'mower',
      onTopic: (_t: string, h: (p: Buffer) => void) => {
        events = h;
        return () => {};
      },
    }));
    vi.doMock('./talkWhip', () => ({
      playWhip: (url: string, _mic: MediaStream, ended: () => void) => {
        log.push(`whip ${url}`);
        lost = ended;
        return whip.promise;
      },
    }));
    return import('./talk');
  };

  beforeEach(() => {
    log.length = 0;
    tracks = [{stop: vi.fn()}];
    mic = defer();
    start = defer();
    whip = defer();
    closed = vi.fn(async () => void log.push('closed'));
    refusal = null;
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k)});
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: (c: unknown) => {
          log.push('mic');
          expect(c).toEqual({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1}});
          return mic.promise;
        },
      },
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.doUnmock('./rpc');
    vi.doUnmock('./mqttClient');
    vi.doUnmock('./talkWhip');
  });

  const stream = () => ({getTracks: () => tracks, getAudioTracks: () => tracks}) as unknown as MediaStream;
  const OFFER = {url: 'http://mower:8890/talk?t=1', seconds: 600};
  // up to the sound going out
  async function talking() {
    const t = await load();
    t.press();
    mic.resolve(stream());
    await settle();
    start.resolve(OFFER);
    await settle();
    whip.resolve(closed as unknown as () => Promise<void>);
    await settle();
    return t;
  }
  const ended = (reason: string, seconds?: number) => events(Buffer.from(JSON.stringify({id: '1', t: 1, type: 'TALK_ENDED', reason, seconds})));

  it('takes the microphone first, then asks for a place, then connects', async () => {
    const t = await talking();
    expect(log).toEqual(['mic', 'talk.start', 'whip http://mower:8890/talk?t=1']);
    expect(t.talkStore.get()).toMatchObject({phase: 'talking', seconds: 600});
  });

  it('gives everything back when the button is let go', async () => {
    const t = await talking();
    t.release();
    await settle();
    expect(log.slice(3)).toEqual(['closed', 'talk.stop']);
    expect(tracks[0].stop).toHaveBeenCalled();
    expect(t.talkStore.get()).toMatchObject({phase: 'idle', notice: 'Ended'});
  });

  it('asks for no place when it is let go while the microphone is asked for, and stops the microphone when it comes', async () => {
    const t = await load();
    t.press();
    t.release();
    expect(t.talkStore.get().phase).toBe('idle');
    mic.resolve(stream());
    await settle();
    expect(log).toEqual(['mic']);
    expect(tracks[0].stop).toHaveBeenCalled();
  });

  it('gives the place back when it is let go while the mower is asked, and never connects', async () => {
    const t = await load();
    t.press();
    mic.resolve(stream());
    await settle();
    t.release();
    start.resolve(OFFER);
    await settle();
    expect(log).toEqual(['mic', 'talk.start', 'talk.stop']);
    expect(tracks[0].stop).toHaveBeenCalled();
  });

  it('closes the connection when it is let go while connecting', async () => {
    const t = await load();
    t.press();
    mic.resolve(stream());
    await settle();
    start.resolve(OFFER);
    await settle();
    t.release();
    whip.resolve(closed as unknown as () => Promise<void>);
    await settle();
    expect(log).toEqual(['mic', 'talk.start', 'whip http://mower:8890/talk?t=1', 'closed', 'talk.stop']);
    expect(t.talkStore.get().phase).toBe('idle');
  });

  it('ends when the mower ends it, with its reason in words, and does not stop again', async () => {
    const t = await talking();
    ended('WARNING');
    await settle();
    expect(log.slice(3)).toEqual(['closed']);
    expect(tracks[0].stop).toHaveBeenCalled();
    expect(t.talkStore.get()).toMatchObject({phase: 'idle', notice: 'Ended: the mower played a warning sound, it comes first.'});
  });

  it('closes the connection that comes after the mower ended it while connecting', async () => {
    const t = await load();
    t.press();
    mic.resolve(stream());
    await settle();
    start.resolve(OFFER);
    await settle();
    ended('WARNING');
    await settle();
    whip.resolve(closed as unknown as () => Promise<void>);
    await settle();
    expect(log).toEqual(['mic', 'talk.start', 'whip http://mower:8890/talk?t=1', 'closed']);
    expect(t.talkStore.get().phase).toBe('idle');
  });

  it("leaves another one's end alone before the mower gave it its place", async () => {
    const t = await load();
    t.press();
    mic.resolve(stream());
    await settle();
    ended('STOPPED');
    await settle();
    expect(t.talkStore.get().phase).toBe('connecting');
  });

  it('leaves the late end of a talk that began before this press asked alone', async () => {
    const t = await talking();
    ended('STOPPED', 30);
    await settle();
    expect(t.talkStore.get().phase).toBe('talking');
    // the last press was a short one: its end counts no more seconds than this one
    ended('STOPPED', 0.1);
    ended('CLOSED', 0.1);
    await settle();
    expect(t.talkStore.get().phase).toBe('talking');
    ended('WARNING', 0.4);
    await settle();
    expect(t.talkStore.get().phase).toBe('idle');
  });

  it('ends when the connection ends', async () => {
    const t = await talking();
    lost();
    await settle();
    expect(t.talkStore.get()).toMatchObject({phase: 'idle', notice: 'The connection to the mower broke off.'});
    expect(log.slice(3)).toEqual(['closed', 'talk.stop']);
  });

  it('ends after the time the mower gave', async () => {
    vi.useFakeTimers();
    const t = await load();
    t.press();
    mic.resolve(stream());
    await vi.advanceTimersByTimeAsync(0);
    start.resolve({url: OFFER.url, seconds: 30});
    await vi.advanceTimersByTimeAsync(0);
    whip.resolve(closed as unknown as () => Promise<void>);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.talkStore.get().phase).toBe('talking');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.talkStore.get()).toMatchObject({phase: 'idle', notice: 'Ended after 10 minutes. Tap the button again to continue.'});
  });

  it('says why the mower turned it down and gives the microphone back, with no place to give back', async () => {
    const t = await load();
    const {RpcError} = await import('./rpc');
    refusal = new RpcError('talk.start', -32600, 'refused', {event: 'TALK_REFUSED', reason: 'BUSY'});
    t.press();
    mic.resolve(stream());
    await settle();
    expect(log).toEqual(['mic', 'talk.start']);
    expect(tracks[0].stop).toHaveBeenCalled();
    expect(t.talkStore.get()).toMatchObject({phase: 'idle', notice: 'Someone else is talking through the mower right now.'});
  });

  it('says so when the microphone is not allowed, and asks for no place', async () => {
    const t = await load();
    t.press();
    mic.reject(new DOMException('no', 'NotAllowedError'));
    await settle();
    expect(log).toEqual(['mic']);
    expect(t.talkStore.get().notice).toBe("MowBite isn't allowed to use the microphone. Allow it in Android's settings for MowBite.");
  });

  it('says it did not work for any other failure and gives the place back', async () => {
    const t = await load();
    t.press();
    mic.resolve(stream());
    await settle();
    start.resolve(OFFER);
    await settle();
    whip.reject(new Error('HTTP 401'));
    await settle();
    expect(log).toEqual(['mic', 'talk.start', 'whip http://mower:8890/talk?t=1', 'talk.stop']);
    expect(t.talkStore.get().notice).toBe("Talking didn't work. Try again.");
    expect(tracks[0].stop).toHaveBeenCalled();
  });

  it('waits for the place of the last press before it asks for another', async () => {
    const t = await talking();
    t.release();
    mic = defer();
    t.press();
    mic.resolve(stream());
    await settle();
    await settle();
    expect(log.filter((l) => l === 'talk.start')).toHaveLength(2);
    expect(log.indexOf('talk.stop')).toBeLessThan(log.lastIndexOf('talk.start'));
  });
});
