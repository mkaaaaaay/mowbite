import {beforeEach, describe, expect, it, vi} from 'vitest';

describe('the calls kept for a support package', () => {
  let m: typeof import('./callLog');
  beforeEach(async () => {
    vi.resetModules();
    m = await import('./callLog');
  });

  it('keeps the newest ones only', () => {
    for (let i = 0; i < 400; i++) m.noteCall(`m${i}`).end('ok');
    const log = m.callLog();
    expect(log).toHaveLength(300);
    expect(log.at(-1)).toMatchObject({method: 'm399', end: 'ok'});
  });

  it('keeps the others while one is asked all the time', () => {
    m.noteLink(true);
    m.noteCall('planner.plan').end('timeout');
    for (let i = 0; i < 1000; i++) m.noteCall('manual.alive').end('ok');
    const log = m.callLog();
    expect(log).toHaveLength(42);
    expect(log.slice(0, 2)).toMatchObject([{up: true}, {method: 'planner.plan', end: 'timeout'}]);
  });

  it('notes the connection when it comes or goes, not every failed try', () => {
    m.noteLink(false);
    m.noteLink(true);
    m.noteLink(false);
    m.noteLink(false);
    m.noteLink(true);
    expect(m.callLog()).toMatchObject([{up: true}, {up: false}, {up: true}]);
  });

  it('says of a call without an answer that it has none, and what it was as asked for', () => {
    m.noteCall('planner.plan');
    const log = m.callLog();
    expect(log).toMatchObject([{method: 'planner.plan', sent: 0, took: null, end: ''}]);
    m.noteCall('planner.settings');
    expect(log).toHaveLength(1);
  });
});
