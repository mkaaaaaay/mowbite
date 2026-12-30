import type {LightEffect, Lights} from '../light';
import type {MowerState} from '@/hooks/useMowerState';
import {rgbOf} from '../color';
import {mixed} from './matrix';
import type {Rgb} from './renderer';

// The mower's lights in the 3D view: the effect set for what it does, worked out the way the mower does. The beat isn't
// the mower's own, only as fast

const DARK: Rgb = [0, 0, 0];
const parsed = (hex: string): Rgb => rgbOf(hex).map((v) => v / 255) as unknown as Rgb;

function rainbow(turn: number): Rgb {
  const x = (turn - Math.floor(turn)) * 6;
  const part = (m: number) => {
    const d = Math.abs(x - m);
    return Math.min(1, Math.max(0, 2 - Math.min(d, 6 - d)));
  };
  return [part(0), part(2), part(4)];
}

// which LEDs sparkle in a step: a fifth of them, always the same ones for a step
function sparkles(led: number, step: number): boolean {
  let h = (Math.imul(led, 0x9e3779b1) + Math.imul(step, 0x632be5ab)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x9e3779b1) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) % 5 === 0;
}

// a strip of n LEDs showing an effect at a time (s). charge: 0..1, for the effect that shows it
export function ledColors({effect, colors = [], period = 1, brightness = 1}: LightEffect, n: number, time: number, charge = 1): Rgb[] {
  const all = colors.map(parsed);
  const a = all[0] ?? DARK;
  const b = all[1] ?? DARK;
  const phase = period > 0 ? (time / period) % 1 : 0;
  const swell = 0.5 * (1 - Math.cos(2 * Math.PI * phase));
  const breath = 0.05 + 0.95 * swell;
  const head = Math.floor(phase * n);
  const at = (i: number): Rgb => {
    switch (effect) {
      case 'off':
        return DARK;
      case 'blink':
        return phase < 0.5 ? a : b;
      case 'pulse':
        return mixed(DARK, a, breath);
      case 'chase':
        return (i + n - head) % n < Math.max(1, Math.floor(n / 5)) ? a : b;
      case 'gradient': {
        if (!all.length) return DARK;
        const x = ((i / n + phase) % 1) * all.length;
        const k = Math.floor(x) % all.length;
        return mixed(all[k], all[(k + 1) % all.length], x % 1);
      }
      case 'fade':
        return mixed(a, b, swell);
      case 'comet': {
        const tail = Math.max(2, Math.floor(n / 3));
        const behind = (head + n - i) % n;
        return behind <= tail ? mixed(a, b, behind / (tail + 1)) : b;
      }
      case 'scanner':
        return mixed(b, a, Math.max(0, 1 - Math.abs(i - (1 - Math.abs(2 * phase - 1)) * (n - 1))));
      case 'rainbow':
        return rainbow(i / n - phase);
      case 'sparkle':
        return sparkles(i, period > 0 ? Math.floor(time / period) : 0) ? mixed(b, a, swell) : b;
      case 'flash':
        return phase < 0.08 || (phase >= 0.16 && phase < 0.24) ? a : b;
      case 'level': {
        const lit = charge > 0 ? Math.max(1, Math.round(charge * n)) : 0;
        if (i >= lit) return b;
        return i === lit - 1 && period > 0 ? mixed(b, a, breath) : a;
      }
      default:
        return a;
    }
  };
  return Array.from({length: n}, (_, i) => mixed(DARK, at(i), brightness));
}

// the state of the lights by what the mower does, as MowBite OS picks it. full: charged, on the contacts
function lightState(state: MowerState, dock: 'charging' | 'full' | null): string {
  if (state.current_state === 'IDLE' && dock) return dock === 'full' ? 'CHARGED' : 'CHARGING';
  return state.current_state;
}

// what the lights show now, null where the mower doesn't say. dimmed or out in the quiet time, only an emergency and an
// announced drive show as ever
export function lightNow(lights: Lights, state: MowerState, dock: 'charging' | 'full' | null): LightEffect | null {
  if (state.emergency) return lights.emergency;
  // (a drive told from away is always announced with the mower's own signal)
  if (state.announced) return (state.announced.by === 'remote' ? lights.defaults : lights.profile).SCHEDULE_START ?? null;
  const effect = lights.profile[lightState(state, dock)] ?? lights.profile.IDLE;
  if (!effect) return null;
  const {quiet, quiet_now} = lights;
  const stands = (state.current_state === 'IDLE' && !state.current_sub_state) || state.current_state === 'PAUSED';
  if (!quiet || !quiet_now || (quiet.scope === 'standing' && !stands)) return effect;
  return quiet.effect === 'off' ? {effect: 'off'} : {...effect, brightness: ((effect.brightness ?? 1) * quiet.brightness) / 100};
}
