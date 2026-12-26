import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

// the container's scripts as they run there, with their files in a folder of the test's own and a broker made of files:
// what's appended to feed comes to params.sh, a call is answered with answer.<method>, what's sent is in sent
let dir = '';
let running: ChildProcess[] = [];
const at = (...p: string[]) => join(dir, ...p);

const TOOLS: Record<string, string> = {
  nc: 'exit 0',
  ip: 'exit 0',
  mosquitto_sub: `case "$*" in
*rpc/response*) exec tail -n 0 -f DIR/responses ;;
*params/json*version/json*) exec tail -n +1 -f DIR/feed ;;
*-C*) exit 0 ;;
*) exec sleep 60 ;;
esac`,
  mosquitto_pub: `while [ $# -gt 0 ]; do case $1 in -t) t=$2; shift ;; -m) m=$2; shift ;; esac; shift; done
printf '%s %s\\n' "$t" "$m" >> DIR/sent
[ "$t" = rpc/request ] || exit 0
id=$(printf '%s' "$m" | sed 's/.*"id":"\\([^"]*\\)".*/\\1/')
f=DIR/answer.$(printf '%s' "$m" | sed 's/.*"method":"\\([^"]*\\)".*/\\1/')
[ ! -f "$f" ] || printf '{"jsonrpc":"2.0","id":"%s","result":%s}\\n' "$id" "$(cat "$f")" >> DIR/responses`,
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'container-'));
  for (const d of ['data', 'tmp', 'bin']) mkdirSync(at(d));
  for (const f of ['feed', 'responses', 'sent']) writeFileSync(at(f), '');
  for (const [name, body] of Object.entries(TOOLS)) writeFileSync(at('bin', name), `#!/bin/sh\n${body.replaceAll('DIR', dir)}\n`, {mode: 0o755});
  for (const f of readdirSync('docker').filter((n) => /\.(sh|awk|list)$/.test(n)))
    writeFileSync(
      at(f),
      readFileSync(join('docker', f), 'utf8')
        .replace(/\/(data|tmp)\//g, `${dir}/$1/`)
        .replace(/(^|[ (])\/([a-z]+\.(?:sh|awk|list))\b/gm, `$1${dir}/$2`),
      {mode: 0o755},
    );
});
afterEach(() => {
  for (const p of running) if (p.pid) process.kill(-p.pid, 'SIGKILL');
  running = [];
  rmSync(dir, {recursive: true, force: true});
});

const env = () => ({...process.env, LC_ALL: 'C', PATH: `${at('bin')}:${process.env.PATH}`, MOWER_MQTT_HOST: 'broker', MOWER_MQTT_PREFIX: '', TZ: 'UTC'});
const start = (script: string) => running.push(spawn('sh', [at(script)], {env: env(), stdio: 'ignore', detached: true}));
const sh = (code: string) => spawnSync('sh', ['-c', `. ${at('broker.sh')}\n. ${at('openmower.sh')}\n${code}`], {env: env(), encoding: 'utf8'}).stdout;
const sent = (word: string) => readFileSync(at('sent'), 'utf8').split('\n').filter((l) => l.includes(word));
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
// known as OpenMower, not asked again meanwhile
const onOpenMower = () => {
  writeFileSync(at('tmp', 'os'), '');
  writeFileSync(at('tmp', 'os.next'), '9999999999');
};

describe('what the app keeps for OpenMower', () => {
  const mode = (n: number, kept = false) => `${kept ? 1 : 0} params/json {"/mower_logic/automatic_mode":${n}}\n`;
  const STARTS = '0 version/json {"version":"1.6.0"}\n';
  const run = (keep: number) => {
    onOpenMower();
    writeFileSync(at('data', 'params.txt'), `enabled 1\n/mower_logic/automatic_mode ${keep}\n`);
    writeFileSync(at('answer.params.set'), '{}');
    start('params.sh');
  };

  it('is set again at once when OpenMower starts with something else', async () => {
    run(0);
    appendFileSync(at('feed'), STARTS + mode(2));
    await vi.waitFor(() => expect(sent('params.set')).toHaveLength(1), {timeout: 6000});
    expect(sent('params.set')[0]).toContain('"/mower_logic/automatic_mode":0');
  }, 15000);

  it('leaves a value alone that was changed after the start, the app keeps it a moment later', async () => {
    run(2);
    appendFileSync(at('feed'), STARTS + mode(2));
    await pause(700);
    appendFileSync(at('feed'), mode(0));
    await pause(2500);
    expect(sent('params.set')).toEqual([]);
  }, 15000);

  it('is set again too when it only comes with the second message after the start', async () => {
    run(0);
    appendFileSync(at('feed'), `${STARTS}0 params/json {"/mower_logic/outline_count":2}\n`);
    await pause(700);
    appendFileSync(at('feed'), mode(2));
    await vi.waitFor(() => expect(sent('params.set')).toHaveLength(1), {timeout: 6000});
  }, 15000);

  it('waits only a little for what the mower never tells', async () => {
    run(2);
    appendFileSync(at('data', 'params.txt'), '/mower_logic/outline_count 2\n');
    appendFileSync(at('feed'), STARTS + mode(2));
    const until = () => Number(readFileSync(at('tmp', 'params.started'), 'utf8')) - Date.now() / 1000;
    await vi.waitFor(() => expect(until()).toBeLessThan(21), {timeout: 6000});
    expect(until()).toBeGreaterThan(10);
    writeFileSync(at('tmp', 'params.started'), '1');
    appendFileSync(at('feed'), mode(0));
    await pause(1500);
    expect(sent('params.set')).toEqual([]);
  }, 15000);

  it("doesn't take what the broker kept from before the start for the start's", async () => {
    run(0);
    appendFileSync(at('feed'), STARTS + mode(0, true));
    await pause(700);
    appendFileSync(at('feed'), mode(2));
    await vi.waitFor(() => expect(sent('params.set')).toHaveLength(1), {timeout: 6000});
  }, 15000);
});

describe('the schedule', () => {
  it("drops a start that waits when it's switched off", async () => {
    onOpenMower();
    writeFileSync(at('data', 'schedule.txt'), 'enabled 0\ntz UTC\nplan 1,2,3,4,5,6,7 10:00\n');
    writeFileSync(at('data', 'run.wait'), `${Math.floor(Date.now() / 1000) + 7000} 1 10:00 2026-12-21 -\n`);
    start('scheduler.sh');
    await vi.waitFor(() => expect(existsSync(at('data', 'run.wait'))).toBe(false), {timeout: 10000});
  }, 20000);

  // the script's own functions by name, the mower's side from the test
  const functions = (...names: string[]) => {
    const text = readFileSync(at('scheduler.sh'), 'utf8');
    return names.map((n) => text.match(new RegExp(`^${n}\\(\\) \\{(?:.*\\}|[\\s\\S]*?\\n\\})$`, 'm'))![0]).join('\n');
  };
  const again = (plan: string, mowed = 'front') => {
    writeFileSync(at('data', 'schedule.txt'), `enabled 1\nminbattery 50\n${plan}\n`);
    return sh(`F=${at('data', 'schedule.txt')} RUN=/dev/null tz=UTC dday=1 dtime=10:00 areas=front planned='front - - - - -'
      ${functions('conf', 'paused_on', 'paused_today', 'plan_at', 'area_why', 'no_retry')}
      run_is() { return 0; }; robot_state() { echo state; }; docked() { return 0; }; held() { return 1; }; clock_ok() { return 0; }
      is_dark() { return 1; }; minutes() { echo 600; }; battery() { echo 90; }; weather_skip() { :; }
      field() { case $2 in emergency | rain_detected) echo 0 ;; *) echo IDLE ;; esac; }
      area_left() { [ "$1" = '${mowed}' ] && [ "$2" != "$1" ]; }
      no_retry 1 "" || echo goes`).trim();
  };
  it('starts again after a failed undocking only while the plan still has that start and an area for it', () => {
    expect(again('plan 1 10:00 front')).toBe('goes');
    expect(again('plan 1 10:30 front')).toBe('gone');
    expect(again('plan 2 10:00 front')).toBe('gone');
    expect(again('plan 1 10:00 back')).toBe('changed');
    expect(again('plan 1 10:00 front dark=1')).toBe('changed');
    expect(again('plan 1 10:00 front', 'back')).toBe('no_area');
    expect(again('plan 1 10:00 front\npause 2999-01-01 front')).toBe('paused');
    expect(again('plan 1 10:00 front\npause 2999-01-01 all')).toBe('paused');
  });
});

describe('what the mower runs', () => {
  it('is asked anew at once, and what was known stays without an answer', () => {
    writeFileSync(at('data', 'os'), 'schedule\nparams\n');
    writeFileSync(at('tmp', 'os.next'), '9999999999');
    writeFileSync(at('answer.rpc.methods'), '["rpc.methods","params.set"]');
    expect(sh('os_ask broker; os_does broker params && echo os || echo openmower').trim()).toBe('openmower');
    expect(readFileSync(at('data', 'os'), 'utf8')).toBe('');
    writeFileSync(at('data', 'os'), 'params\n');
    rmSync(at('tmp', 'os'));
    rmSync(at('answer.rpc.methods'));
    expect(sh('os_ask broker; os_does broker params && echo os || echo openmower').trim()).toBe('os');
  }, 30000);
});
