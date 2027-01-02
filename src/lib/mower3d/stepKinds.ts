// What the setup's page has to know of its stage before that's loaded: nothing of the stage is imported here

// the numbers of the driving behavior that are shown
const DRIVEN = ['deceleration', 'ramp_linear', 'ramp_angular', 'turn_deceleration', 'tilt_limit'] as const;
export type Driven = (typeof DRIVEN)[number];
export const isDriven = (name: string): name is Driven => (DRIVEN as readonly string[]).includes(name);

// what a release shows as checked
export const CHECKED = ['stop', 'lift', 'bumper', 'board', 'wheels', 'blade'] as const;
export type Checked = (typeof CHECKED)[number];

// the parts of how the inputs are held: what's pressed or lifted, and whether that's short, kept up or let go of
export const HELD: Record<string, {part: string; mode: 'short' | 'press' | 'release'}> = {
  stop_short: {part: 'stop', mode: 'short'},
  stop_hold: {part: 'stop', mode: 'press'},
  stop_free: {part: 'stop', mode: 'release'},
  bumper_left: {part: 'bumper_left', mode: 'short'},
  bumper_right: {part: 'bumper_right', mode: 'short'},
  lift_hold: {part: 'lift', mode: 'press'},
  lift_free: {part: 'lift', mode: 'release'},
};
// the kind of input a part is about, null for one nobody knows
export const inputOf = (part: string | null): string | null => (part && Object.hasOwn(HELD, part) ? HELD[part].part.split('_')[0] : null);
