import {CLASSIC} from './classic/mower';
import type {Mower3d} from './mower';
import {NX, PUNISHER} from './nx/mower';
import type {MowerKey} from './pick';
import {SA650} from './sa650/mower';
import {MOWIT, MOWIT2, TANGO} from './tango/mower';
import {TRON, TRON_NEW} from './tron/mower';

export const MOWERS: Record<MowerKey, Mower3d> = {tron: TRON, tron2: TRON_NEW, nx: NX, punisher: PUNISHER, classic: CLASSIC, sa650: SA650, tango: TANGO, mowit: MOWIT, mowit2: MOWIT2};
