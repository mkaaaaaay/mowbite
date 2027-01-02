import {weatherKind} from '../weatherCodes';
import {clamp, lerp, mixed, type Vec3} from './matrix';

// The light the mower is drawn in, by where the sun is and by the weather. The lawn stays the same: no sky, no landscape

export interface Surroundings {
  // the light of the sky and of the sun, the way to the sun (x east, y north, z up)
  sky: Vec3;
  sunColor: Vec3;
  sun: Vec3;
  exposure: number;
  // all 0..1: how dark the sun's shadow is, how much falls and how much of it is on the mower and the lawn
  shadow: number;
  rain: number;
  flakes: number;
  snow: number;
  fog: number;
  wet: number;
  // how much the wind moves (1: a light one) and where it blows to, degrees from east going north
  wind: number;
  windTo: number;
  night: number;
}

// neither the sun nor the weather: a lamp that turns along with the mower
export const STUDIO: Surroundings = {
  sky: [1, 1, 1],
  sunColor: [1, 0.945, 0.85],
  sun: [0.3037, 0.4773, 0.8244],
  exposure: 1.18,
  shadow: 0,
  rain: 0,
  flakes: 0,
  snow: 0,
  fog: 0,
  wet: 0,
  wind: 1,
  windTo: 0,
  night: 0,
};

// where the sun stands with only the weather on
export const DAYLIGHT = {elevation: 44, azimuth: 112};

export interface Weather3d {
  clouds: number;
  rain: number;
  snow: number;
  fog: number;
  thunder: boolean;
}
const CLEAR: Weather3d = {clouds: 0, rain: 0, snow: 0, fog: 0, thunder: false};

// how hard it rains or snows by the wmo code, the rest goes by its kind
const RAIN: Record<number, number> = {51: 0.25, 53: 0.35, 55: 0.45, 56: 0.3, 57: 0.45, 61: 0.5, 63: 0.75, 65: 1, 66: 0.5, 67: 1, 80: 0.55, 81: 0.8, 82: 1, 95: 0.9};
const SNOW: Record<number, number> = {71: 0.5, 73: 0.75, 75: 1, 77: 0.45, 85: 0.6, 86: 1};

export function weatherLook(code: number): Weather3d {
  const kind = weatherKind(code);
  switch (kind) {
    case 'clear':
      return CLEAR;
    case 'partly':
      return {...CLEAR, clouds: 0.45};
    case 'fog':
      return {...CLEAR, clouds: 0.6, fog: 1};
    case 'drizzle':
    case 'rain':
      return {...CLEAR, clouds: 1, rain: RAIN[code] ?? 0.5};
    case 'snow':
      return {...CLEAR, clouds: 1, snow: SNOW[code] ?? 0.5};
    case 'thunder':
      return {...CLEAR, clouds: 1, rain: RAIN[code] ?? 1, thunder: true};
    default:
      return {...CLEAR, clouds: 1};
  }
}

// the mower's own rain sensor says rain while the weather service doesn't
export const withRain = (w: Weather3d): Weather3d => (w.rain || w.snow ? w : {...w, rain: 0.4, clouds: Math.max(w.clouds, 0.85)});

// how high the sun is (degrees), the light of the sky, the light of the sun and the exposure
const TIMES: [number, Vec3, Vec3, number][] = [
  [-14, [0.21, 0.29, 0.5], [0.15, 0.21, 0.38], 1.42],
  [-7, [0.32, 0.37, 0.6], [0.18, 0.19, 0.3], 1.36],
  [-2, [0.56, 0.5, 0.66], [0.56, 0.36, 0.3], 1.3],
  [3, [0.76, 0.68, 0.76], [1.34, 0.84, 0.52], 1.22],
  [11, [0.9, 0.89, 0.97], [1.28, 1, 0.72], 1.18],
  [32, [1, 1, 1], [1.06, 0.99, 0.87], 1.18],
  [90, [1, 1, 1], [1.06, 1, 0.9], 1.18],
];
const CLOUD_TONE = [0.04, 0.08, 0.12];

const each = (v: Vec3, f: (x: number, i: number) => number): Vec3 => [f(v[0], 0), f(v[1], 1), f(v[2], 2)];

// wind: km/h, windFrom: degrees from north going east, as weather services give it
export function surroundings(sun: {elevation: number; azimuth: number}, w: Weather3d = CLEAR, wind = 8, windFrom = 240): Surroundings {
  const h = clamp(sun.elevation, -14, 90);
  const i = Math.max(1, TIMES.findIndex(([at]) => h <= at));
  const [a, b] = [TIMES[i - 1], TIMES[i]];
  const f = (h - a[0]) / (b[0] - a[0]);
  const dull = clamp(w.clouds + w.fog * 0.5);
  const dim = 1 - 0.16 * w.rain - (w.thunder ? 0.16 : 0);
  // just over the horizon the light stays at 8 degrees or the shadow had no end, at night it comes from high up
  const up = h > -3 ? Math.max(h, 8) : 8 + clamp((-3 - h) / 4) * 45;
  const [e, z] = [(up * Math.PI) / 180, (sun.azimuth * Math.PI) / 180];
  return {
    sky: each(a[1], (x, k) => lerp(x, b[1][k], f) * dim * (1 + dull * CLOUD_TONE[k])),
    sunColor: each(a[2], (x, k) => lerp(x, b[2][k], f) * dim * (1 - 0.72 * dull)),
    sun: [Math.sin(z) * Math.cos(e), Math.cos(z) * Math.cos(e), Math.sin(e)],
    exposure: lerp(a[3], b[3], f),
    shadow: 0.88 * clamp((h + 1.5) / 5) * (1 - dull) ** 1.2,
    rain: w.rain,
    flakes: w.snow,
    snow: w.snow * 0.62,
    fog: w.fog,
    wet: Math.min(1, w.rain * 1.6),
    wind: 0.6 + Math.min(1.8, wind / 18),
    windTo: 270 - windFrom,
    night: clamp((-h - 1) / 9),
  };
}

// from one light to the next a little at a time
export function easedLight(from: Surroundings, to: Surroundings, f: number): Surroundings {
  const n = (k: 'exposure' | 'shadow' | 'rain' | 'flakes' | 'snow' | 'fog' | 'wet' | 'wind' | 'night') => lerp(from[k], to[k], f);
  const v = (k: 'sky' | 'sunColor' | 'sun') => mixed(from[k], to[k], f);
  return {
    sky: v('sky'),
    sunColor: v('sunColor'),
    sun: v('sun'),
    exposure: n('exposure'),
    shadow: n('shadow'),
    rain: n('rain'),
    flakes: n('flakes'),
    snow: n('snow'),
    fog: n('fog'),
    wet: n('wet'),
    wind: n('wind'),
    windTo: to.windTo,
    night: n('night'),
  };
}

// clouds passing by a sun that comes through, and now and then a soft flash in a thunderstorm. time: s
export function passing(light: Surroundings, w: Weather3d, time: number): Surroundings {
  const shade = w.clouds > 0 && w.clouds < 0.6 ? 1 - 0.28 * (0.5 + 0.5 * Math.sin(time / 2.6)) : 1;
  const since = time % 12;
  const flash = w.thunder && since < 1 ? Math.exp(-since * 5) * 0.45 : 0;
  if (shade === 1 && !flash) return light;
  return {...light, sunColor: each(light.sunColor, (x) => x * shade), shadow: light.shadow * shade, sky: each(light.sky, (x) => x + flash)};
}
