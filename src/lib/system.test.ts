import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {loadSystem, parseSystemStats, parseSystem} from './system';

const mower = vi.hoisted(() => ({methods: new Set<string>(), asked: [] as string[]}));
vi.mock('./rpc', () => ({
  rpcMethods: async () => mower.methods,
  callRpc: async (method: string) => {
    mower.asked.push(method);
    return {mem_total: 8e9, cpus: 8};
  },
}));
vi.mock('./mowers', () => ({apiBase: () => 'http://m:8082'}));
vi.mock('./updates', () => ({
  containerFetch: async (url: string) => {
    mower.asked.push(url);
    return new Response('remote 0\nmem_total 4000000000\n', {headers: {'content-type': 'text/plain'}});
  },
}));

describe('parseSystem', () => {
  it('reads what system.cgi writes', () => {
    const s = parseSystem('remote 0\nmem_total 4000000000\nmem_available 1000000000\ndisk_total 14000000000\ndisk_free 2500000000\nload 0.52 0.40 0.31\ncpus 4\ncpu_percent 17.4\ncpu_temp 51.3\nuptime 90061\n');
    expect(s).toMatchObject({remote: false, memTotal: 4e9, memAvailable: 1e9, diskFree: 2.5e9, cpus: 4, cpuPercent: 17.4, cpuTemp: 51.3, uptime: 90061});
    expect(s.dataTotal).toBeUndefined();
  });
  it("reads the mower's network", () => {
    const s = parseSystem('remote 0\nwifi_iface wlan0\nwifi_signal -61\nnet_iface wlan0\nnet_ip 192.168.2.40\n');
    expect(s).toMatchObject({wifiIface: 'wlan0', wifiSignal: -61, netIface: 'wlan0', netIp: '192.168.2.40'});
    expect(parseSystem('remote 0\n').wifiSignal).toBeUndefined();
  });
  it("doesn't make up how busy the cpu is from the load", () => {
    expect(parseSystem('remote 0\nload 4.65 5.10 5.32\ncpus 8\n').cpuPercent).toBeUndefined();
    expect(parseSystemStats({load: 4.65, cpus: 8})?.cpuPercent).toBeUndefined();
  });
  it('says when it runs elsewhere', () => {
    expect(parseSystem('remote 1\n').remote).toBe(true);
  });
});

describe('parseSystemStats', () => {
  it("reads MowBite OS's system.stats, the same keys as system.cgi", () => {
    const s = parseSystemStats({
      mem_total: 8e9,
      mem_available: 6.5e9,
      disk_total: 2.9e10,
      disk_free: 1.5e10,
      data_total: 3.1e10,
      data_free: 2.9e10,
      load: 0.31,
      cpus: 8,
      cpu_percent: 0,
      cpu_temp: 47.2,
      uptime: 3600,
      wifi_iface: 'wlan0',
      wifi_signal: -58,
      net_iface: 'wlan0',
      net_ip: '192.168.2.61',
      wifi_ssid: 'garden',
    });
    expect(s).toEqual({
      remote: false,
      memTotal: 8e9,
      memAvailable: 6.5e9,
      diskTotal: 2.9e10,
      diskFree: 1.5e10,
      dataTotal: 3.1e10,
      dataFree: 2.9e10,
      cpus: 8,
      cpuPercent: 0,
      cpuTemp: 47.2,
      uptime: 3600,
      wifiIface: 'wlan0',
      wifiSignal: -58,
      netIface: 'wlan0',
      netIp: '192.168.2.61',
    });
  });
  it('leaves out what it lacks or gives wrong', () => {
    const s = parseSystemStats({mem_total: 8e9, cpu_temp: null, wifi_signal: '', net_ip: 7});
    expect(s).toMatchObject({remote: false, memTotal: 8e9});
    expect([s?.cpuTemp, s?.wifiSignal, s?.netIp]).toEqual([undefined, undefined, undefined]);
    expect(parseSystemStats(null)).toBeNull();
    expect(parseSystemStats([1])).toBeNull();
  });
});

describe('loadSystem', () => {
  it('asks MowBite OS itself where it has system.stats, only for the system tab', async () => {
    mower.methods = new Set(['system.stats']);
    mower.asked = [];
    expect(await loadSystem(true)).toMatchObject({memTotal: 8e9, cpus: 8});
    expect(await loadSystem()).toMatchObject({memTotal: 4e9});
    expect(mower.asked).toEqual(['system.stats', 'http://m:8082/cgi-bin/system']);
  });
  it('goes to the container without it', async () => {
    mower.methods = new Set();
    mower.asked = [];
    expect(await loadSystem(true)).toMatchObject({memTotal: 4e9});
    expect(mower.asked).toEqual(['http://m:8082/cgi-bin/system']);
  });
});

// docker/cpu.awk with the awk on the path (the container's busybox one in the checks)
describe('how busy the cpu is, from the container', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cpu-'));
  afterAll(() => rmSync(dir, {recursive: true, force: true}));
  const [stat, keep] = [join(dir, 'stat'), join(dir, 'keep')];
  // four cores for s seconds, busy ones of them all the time, the rest free or waiting for the disk
  const reading = (s: number, busy: number, waiting = 0) => {
    const free = 400 * s - busy;
    writeFileSync(stat, `cpu  ${busy - 30} 10 10 ${free - waiting} ${waiting} 4 3 3 900 0\n${[0, 1, 2, 3].map((n) => `cpu${n} 1 1 1 1 1 1 1 1 0 0\n`).join('')}intr 5 1 2\n`);
    const r = spawnSync('awk', ['-v', `keep=${keep}`, '-f', 'docker/cpu.awk', stat], {encoding: 'utf8'});
    expect(r.stderr).toBe('');
    return r.stdout;
  };
  const anew = () => rmSync(keep, {force: true});

  it('says nothing before the second reading, then the share since the one before', () => {
    anew();
    expect(reading(1000, 100000)).toBe('');
    expect(reading(1060, 100000 + 0.17 * 24000)).toBe('cpu_percent 17.0\n');
    expect(reading(1090, 100000 + 0.17 * 24000 + 12000)).toBe('cpu_percent 100.0\n');
    expect(reading(1120, 100000 + 0.17 * 24000 + 12000)).toBe('cpu_percent 0.0\n');
  });
  it('counts waiting for the disk as free', () => {
    anew();
    reading(1000, 100000);
    expect(reading(1060, 100000 + 2400, 20000)).toBe('cpu_percent 10.0\n');
  });
  it('keeps the value within 5 s, whoever asks, and goes on from the reading it is from', () => {
    anew();
    reading(1000, 100000);
    reading(1060, 102400);
    const kept = readFileSync(keep, 'utf8');
    expect(reading(1062, 103200)).toBe('cpu_percent 10.0\n');
    expect(readFileSync(keep, 'utf8')).toBe(kept);
    expect(reading(1070, 104400)).toBe('cpu_percent 50.0\n');
  });
  it('starts anew after a restart of the machine and after a long time without a reading', () => {
    anew();
    reading(1000, 100000);
    expect(reading(20, 500)).toBe('');
    expect(reading(80, 2900)).toBe('cpu_percent 10.0\n');
    expect(reading(4000, 90000)).toBe('');
  });
  it('counts on past 32 bits', () => {
    anew();
    reading(9e6, 1e9);
    expect(reading(9e6 + 60, 1e9 + 6000)).toBe('cpu_percent 25.0\n');
  });
  it('says nothing without the numbers of the cores', () => {
    anew();
    writeFileSync(stat, 'intr 5 1 2\n');
    expect(spawnSync('awk', ['-v', `keep=${keep}`, '-f', 'docker/cpu.awk', stat], {encoding: 'utf8'}).stdout).toBe('');
  });
});
