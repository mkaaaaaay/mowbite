import {demoFlags, demoOn} from './flags';

const VALUES = {
  mem_total: 3976200192,
  mem_available: 2415919104,
  disk_total: 15384707072,
  disk_free: 5261334528,
  data_total: 15384707072,
  data_free: 5261334528,
  load: 0.42,
  cpu_percent: 11.3,
  cpus: 4,
  cpu_temp: 48.7,
  uptime: 6 * 86400 + 4 * 3600,
  wifi_iface: 'wlan0',
  wifi_signal: -58,
  net_iface: 'wlan0',
  net_ip: '192.168.178.42',
};

// what docker/system.sh writes on the demo's mower
export const SYSTEM = ['remote 0', ...Object.entries(VALUES).map(([key, v]) => `${key} ${v}`)].join('\n');

// the interface the demo's MowBite OS speaks: the newest the app knows, or window.mowbiteDemoOsApi
export const osApi = () => (demoFlags().mowbiteDemoOsApi as number | undefined) ?? JSON.parse(process.env.APP_OS_API ?? 'null')?.max;

// the same from MowBite OS's system.stats, how busy the cpu is from api 142 on
export function systemStats() {
  const {cpu_percent, ...older} = VALUES;
  return osApi() >= 142 ? {...older, cpu_percent} : older;
}

// and as a sensor from api 143 on
export const systemSensors = () => demoOn('Os') && osApi() >= 143 && {cpu_percent: VALUES.cpu_percent.toFixed(6)};
