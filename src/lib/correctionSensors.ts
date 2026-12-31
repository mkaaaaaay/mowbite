import {tr} from './i18n';

// the sensors MowBite OS has about its correction data
export const NTRIP = 'os_ntrip_state';
export const CORRECTION_AGE = 'os_correction_age';

const NTRIP_STATES = ['off', 'waiting', 'connecting', 'connected', 'rejected'] as const;
export type NtripState = (typeof NTRIP_STATES)[number];
// undefined: no state the app knows
export const ntripState = (v: string | undefined): NtripState | undefined => NTRIP_STATES.find((s) => s === v);
// what a text sensor says: the states of NTRIP translated, any other text as it comes
export const textValue = (v: string | undefined) => (ntripState(v) ? tr(v!) : v || '–');
