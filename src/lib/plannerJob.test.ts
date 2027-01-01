import {EventEmitter} from 'node:events';
import {describe, expect, it, vi} from 'vitest';

// the planner's answer to the next call: a value, failed or none at all
let answer: Record<string, unknown> | 'fails' | 'never' = {};
let asked: string[] = [];
const client = Object.assign(new EventEmitter(), {connected: true});
// the handlers of events/json
const events = vi.hoisted(() => [] as ((payload: string) => void)[]);
vi.mock('./mqttClient', async (orig) => ({
  ...(await orig<typeof import('./mqttClient')>()),
  getMqttClient: () => client,
  onTopic: (_: string, f: (payload: string) => void) => {
    events.push(f);
    return () => {};
  },
}));
vi.mock('./rpc', async (orig) => ({
  ...(await orig<typeof import('./rpc')>()),
  callRpc: (method: string) => {
    asked.push(method);
    return answer === 'never' ? new Promise(() => {}) : answer === 'fails' ? Promise.reject(new Error('no answer')) : Promise.resolve(answer);
  },
  rpcMethods: () => Promise.resolve(new Set<string>()),
  knownMethods: () => undefined,
  onMethodsChanged: () => () => {},
}));

const {jobOpen, jobOpenNow, resetPlannerAngle, savePlannerSettings} = await import('./mowerBody');

describe("a mow's plans held by the planner", () => {
  it('ask before a save only while the last answer says job_open', async () => {
    expect(jobOpen()).toBe(false);
    answer = {settings: {}, job_open: true};
    await savePlannerSettings({body_fit: true});
    expect(jobOpen()).toBe(true);
    answer = {settings: {}, job_open: false};
    await resetPlannerAngle();
    expect(jobOpen()).toBe(false);
  });

  it("aren't asked about with an older planner that doesn't say", async () => {
    answer = {settings: {}, job_open: true};
    await savePlannerSettings({body_fit: true});
    answer = {settings: {}};
    await savePlannerSettings({body_fit: false});
    expect(jobOpen()).toBe(false);
  });

  it('are read anew before asking', async () => {
    answer = {settings: {}, job_open: false};
    await savePlannerSettings({body_fit: true});
    answer = {settings: {}, job_open: true};
    expect(await jobOpenNow()).toBe(true);
    answer = {settings: {}, job_open: false};
    expect(await jobOpenNow()).toBe(false);
  });

  it("doesn't ask with an older planner whose read fails", async () => {
    answer = {settings: {}};
    await savePlannerSettings({body_fit: true});
    answer = 'fails';
    expect(await jobOpenNow()).toBe(false);
  });

  it('asks when the read fails or takes too long and the planner says job_open at all', async () => {
    answer = {settings: {}, job_open: false};
    await savePlannerSettings({body_fit: true});
    answer = 'fails';
    expect(await jobOpenNow()).toBe(true);
    vi.useFakeTimers();
    try {
      answer = 'never';
      const open = jobOpenNow();
      await vi.advanceTimersByTimeAsync(5000);
      expect(await open).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the planner's settings after a mow", () => {
  const say = (type: string) => events.forEach((f) => f(JSON.stringify({id: type, t: 1, type})));
  const settled = () => new Promise((r) => setTimeout(r));

  it('are read anew when a job is over and on a new connection, not in between', async () => {
    vi.resetModules();
    const {loadPlannerSettings, plannerSettings} = await import('./mowerBody');
    answer = {settings: {}, angle_steps: 1};
    await loadPlannerSettings();
    asked = [];
    say('STATE');
    say('AREA');
    await settled();
    expect(asked).toEqual([]);
    answer = {settings: {}, angle_steps: 2};
    say('JOB_COMPLETE');
    await settled();
    expect(asked).toEqual(['planner.settings']);
    expect(plannerSettings()?.angle_steps).toBe(2);
    say('JOB_RESET');
    await settled();
    expect(asked).toHaveLength(2);
    // a mow can have ended while there was none
    answer = {settings: {}, angle_steps: 3};
    client.emit('connect');
    await settled();
    expect(asked).toHaveLength(3);
    expect(plannerSettings()?.angle_steps).toBe(3);
  });
});
