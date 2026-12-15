import {afterEach, describe, expect, it, vi} from 'vitest';

let until: number | null = null;
let state: object | null = {state: 'set'};
vi.mock('./login', async (orig) => ({...(await orig<typeof import('./login')>()), confirmedUntil: () => until, authStatus: {get: () => state}}));
const {askPassword, askStore, withPassword} = await import('./ask');
const {confirmNeeded, reason} = await import('./login');

// answers the sheet once it asks
const answer = async (ok: boolean) => {
  await vi.waitFor(() => expect(askStore.get()).not.toBeNull());
  if (ok) until = 1e12;
  askStore.get()!.done(ok);
};

describe('asking for the password', () => {
  afterEach(() => {
    until = null;
    askStore.get()?.done(false);
  });

  it('asks only without a confirmation, a new ask answers the one before with no', async () => {
    until = 1e12;
    await expect(askPassword('To change SSH.')).resolves.toBe(true);
    expect(askStore.get()).toBeNull();
    until = null;
    const first = askPassword('To change SSH.');
    const second = askPassword('To change NTRIP.');
    await expect(first).resolves.toBe(false);
    expect(askStore.get()?.purpose).toBe('To change NTRIP.');
    void answer(true);
    await expect(second).resolves.toBe(true);
  });

  it('asks before turning the login off, also while a confirmation runs', async () => {
    until = 1e12;
    const off = askPassword('To turn the login off.', false);
    await answer(true);
    await expect(off).resolves.toBe(true);
  });

  it('runs the call once confirmed and asks once more when the confirmation ran out on the way', async () => {
    const run = vi.fn().mockRejectedValueOnce(confirmNeeded('host.ssh')).mockResolvedValue('ok');
    const done = withPassword('host.ssh', run);
    await answer(true);
    until = null;
    await answer(true);
    await expect(done).resolves.toBe('ok');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('without the state of the login it fails as unanswered, no sheet waited for that never shows', async () => {
    state = null;
    const run = vi.fn();
    await withPassword('ntrip.set', run).then(
      () => expect.unreachable(),
      (e) => expect(e.code).toBe('timeout'),
    );
    expect(askStore.get()).toBeNull();
    expect(run).not.toHaveBeenCalled();
    state = {state: 'set'};
  });

  it('with the status of a newer login it says so, no sheet and nothing sent', async () => {
    state = null;
    const {parseStatus} = await import('./login');
    parseStatus(Buffer.from(JSON.stringify({schema: 2, mower_id: 'm1', state: 'set'})));
    const run = vi.fn();
    await withPassword('host.ssh', run).then(
      () => expect.unreachable(),
      (e) => expect([reason(e), e.message]).toEqual(['NEWER_LOGIN', 'This mower has a newer login. Update the app to sign in.']),
    );
    expect(askStore.get()).toBeNull();
    expect(run).not.toHaveBeenCalled();
    parseStatus(Buffer.alloc(0));
    state = {state: 'set'};
  });

  it('says what for, also for the USB mode and a test to this phone', async () => {
    const {purposeOf} = await import('./ask');
    expect(purposeOf('host.usb_mode')).toBe('To change the USB mode.');
    expect(purposeOf('notify.test')).toBe('To send a test to this phone.');
  });

  it('fails as the mower would when the sheet was closed, the call never sent', async () => {
    const run = vi.fn();
    const done = withPassword('host.wifi_set', run);
    await answer(false);
    await done.then(
      () => expect.unreachable(),
      (e) => expect(reason(e)).toBe('AUTH_CONFIRM_NEEDED'),
    );
    expect(run).not.toHaveBeenCalled();
  });
});
