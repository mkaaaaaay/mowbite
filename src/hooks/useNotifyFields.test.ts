import {beforeEach, describe, expect, it, vi} from 'vitest';
import {defaultNotify, type NotifyConfig} from '@/lib/notify';
import {effects, newPage, rendered} from '@/test/hooks';
import {useNotifyFields, type NotifyPlace, type Run, type Said} from './useNotifyFields';

vi.mock('react', async (orig) => ({...(await orig<typeof import('react')>()), ...(await import('@/test/hooks')).react}));

// the mower: what it has, what it was sent, and whether it takes it
let there: NotifyConfig;
let sent: Partial<NotifyConfig>[];
let asked: boolean | undefined;
let takes: boolean;
let said: Partial<Record<NotifyPlace, Said>>;
const run: Run = async (at, change, _atOnce, ask) => {
  asked = ask;
  const before = there;
  const patch = change(there);
  sent.push(patch);
  if (!takes) {
    said[at] = {error: 'no'};
    return null;
  }
  // like the mower: a token stays for its server only
  const hasToken = patch.token ? patch.token !== '-' : before.hasToken && (patch.server ?? before.server) === before.server;
  there = {...before, ...patch, token: '', hasToken};
  return {there: before, now: there};
};
const fields = () => rendered(useNotifyFields, there, run, (at, s) => void (said[at] = s));
const settled = () => new Promise((done) => setTimeout(done));
const leave = async (what: 'name' | 'topic' | 'access') => {
  fields().leave[what]();
  await settled();
};

beforeEach(() => {
  newPage();
  there = {...defaultNotify('en', 'http://mower', 'Steve'), topic: 'mine', stored: true};
  sent = [];
  takes = true;
  said = {};
});

describe('what is typed about the push messages', () => {
  it('saves a field once it is left, only that one, and nothing when it says the same', async () => {
    fields().type('name', 'Bob');
    expect(sent).toEqual([]);
    await leave('name');
    expect(sent).toEqual([{name: 'Bob'}]);
    expect(fields().typed).toEqual({});
    expect(said.name).toEqual({done: 'Saved.'});
    await leave('name');
    fields().type('name', ' Bob ');
    await leave('name');
    expect(sent).toHaveLength(1);
    expect(fields().typed).toEqual({});
  });

  it('keeps what was typed when it does not fit or the mower does not take it', async () => {
    fields().type('topic', 'not a topic');
    await leave('topic');
    expect(sent).toEqual([]);
    expect(said.topic?.error).toMatch(/^The topic can only contain/);
    expect(fields().typed.topic).toBe('not a topic');
    takes = false;
    fields().type('topic', 'garden');
    expect(said.topic).toBeUndefined();
    await leave('topic');
    expect(said.topic?.error).toBe('no');
    expect(fields().typed.topic).toBe('garden');
    takes = true;
    await leave('topic');
    expect(there.topic).toBe('garden');
    expect(fields().typed).toEqual({});
  });

  it('sends a new server and its token in one go, neither while one is wrong', async () => {
    fields().type('server', 'push.example');
    fields().type('token', 'tk_new');
    await leave('access');
    expect(sent).toEqual([]);
    expect(said.server?.error).toMatch(/^The server needs to be an address/);
    expect(fields().typed).toEqual({server: 'push.example', token: 'tk_new'});
    fields().type('server', 'https://push.example');
    await leave('access');
    expect(sent).toEqual([{server: 'https://push.example', token: 'tk_new'}]);
    expect(fields().typed).toEqual({});
    expect(fields().dropped).toBe(false);
  });

  it('says that a new server took the saved token along until one is entered', async () => {
    there.hasToken = true;
    fields().type('server', 'https://push.example');
    await leave('access');
    expect(there.hasToken).toBe(false);
    expect(fields().dropped).toBe(true);
    // another change, and the next server, leave it there
    fields().type('name', 'Bob');
    await leave('name');
    fields().type('server', 'https://other.example');
    await leave('access');
    expect(fields().dropped).toBe(true);
    fields().type('token', 'tk_new');
    expect(fields().dropped).toBe(true);
    await leave('access');
    expect(fields().dropped).toBe(false);
    // taken off by hand later, that's no new server
    there = {...there, hasToken: false};
    expect(fields().dropped).toBe(false);
  });

  // the page gone, back or to another one, with the focus still in a field
  const leavePage = async () => {
    fields();
    effects.at(-1)!()!();
    await settled();
  };

  it('saves what is typed when the page goes, server and token in one go, without asking for the password', async () => {
    fields().type('name', 'Bob');
    await leavePage();
    expect(sent).toEqual([{name: 'Bob'}]);
    expect(asked).toBe(false);
    fields().type('topic', 'garden');
    fields().type('server', 'https://push.example');
    fields().type('token', 'tk_new');
    await leavePage();
    expect(sent.slice(1)).toEqual([{topic: 'garden'}, {server: 'https://push.example', token: 'tk_new'}]);
  });

  it('saves nothing with the page that was left before, does not fit or empties the topic', async () => {
    takes = false;
    fields().type('name', 'Bob');
    await leave('name');
    expect(sent).toHaveLength(1);
    fields().type('server', 'push.example');
    fields().type('token', 'tk_new');
    fields().type('topic', '');
    await leavePage();
    fields().type('topic', 'not a topic');
    await leavePage();
    expect(sent).toHaveLength(1);
  });

  it('says where the messages go without a topic: nowhere', async () => {
    fields().type('topic', '');
    await leave('topic');
    expect(sent).toEqual([{topic: ''}]);
    expect(said.switch).toEqual({done: 'Saved. No topic, no messages.'});
  });

  it('only says that it is saved without a topic while SMS still go out', async () => {
    there.sms = [{number: '+4915123456789', name: 'Anna', events: ['emergency'], quiet: null, owner: false}];
    fields().type('topic', '');
    await leave('topic');
    expect(there.topic).toBe('');
    expect(said).toEqual({topic: {done: 'Saved.'}});
  });
});
