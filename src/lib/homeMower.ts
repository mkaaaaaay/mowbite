import {awayStore, MOWER_PROOF, methodOf, SIGN_IN} from './away';
import {RPC, TOPIC} from './openmower';

// Which mower answers at the address at home, for one of the list whose id is known (mowbite/auth/status). unsure: not
// said yet on this connection. other: another one, or one without an id. only the stop, reading and signing in go out
// then, until the owner says it's this one (mowers.confirmMower). known also where there's no id to compare
type AtHome = 'known' | 'unsure' | 'other';
// said: the id it told on this connection, null for none, undefined while it can still come
interface Home {
  who: AtHome;
  said: string | null | undefined;
}
let home: Home = {who: 'known', said: undefined};
const listeners = new Set<() => void>();
function set(next: Home) {
  if (next.who === home.who && next.said === home.said) return;
  home = next;
  listeners.forEach((l) => l());
}
export const homeStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  get: () => home,
};

// the mower looked at (mowers.expectedMower): its id, null for none to compare, plain: it's also the one without an id
export interface Expected {
  id: string | null;
  plain: boolean;
}
// open: connected at home, it can still say its id
let open = false;
const anew = ({id}: Expected) => set({who: id === null ? 'known' : home.who === 'other' ? 'other' : 'unsure', said: undefined});
// told anew on every connection, open already from the end of the last one: mqtt.js takes messages for the next before it says
// it's connected. another one stays that until it says otherwise
export function homeGone(e: Expected) {
  open = false;
  anew(e);
}
export function homeConnected(e: Expected) {
  open = true;
  anew(e);
}
export const homeSaid = (e: Expected, id: string | null) => set({who: e.id === null || id === e.id || (id === null && e.plain) ? 'known' : 'other', said: id});
export const homeConfirmed = () => set({...home, who: 'known'});
// a mower that sends its state but no id for that long has none (its host may take a while after the broker), one that sends
// nothing at all after the longer time. where the owner said it's also the one without an id, soon
export const NO_ID_MS = 8000;
export const SILENT_MS = 30000;
export const PLAIN_MS = 1000;
// once it's told which one it is, at once where nothing can tell it now
export const homeTold = () =>
  !open || home.who === 'known' || home.said !== undefined
    ? Promise.resolve()
    : new Promise<void>((go) => {
        const done = () => {
          clearTimeout(timer);
          off();
          go();
        };
        const timer = setTimeout(done, SILENT_MS);
        const off = homeStore.subscribe(done);
      });

// what changes nothing on the mower. one not named here is held back
const READS = new Set<string>([
  RPC.methods,
  RPC.appMethods,
  RPC.systemInfo,
  RPC.systemStats,
  RPC.sensorsHistory,
  RPC.sensorsList,
  RPC.lightGet,
  RPC.soundList,
  RPC.ntripGet,
  RPC.cameraList,
  RPC.obstaclesList,
  RPC.obstaclesImage,
  RPC.emergencyImage,
  RPC.geometry,
  RPC.setupGet,
  RPC.setupImage,
  RPC.setupPlatforms,
  RPC.setupPorts,
  RPC.updateStatus,
  RPC.updateNews,
  RPC.hostHotspotGet,
  RPC.hostCellularGet,
  RPC.scheduleGet,
  RPC.scheduleLog,
  RPC.notifyGet,
  RPC.notifyLog,
  RPC.countGet,
  RPC.alarmGet,
  RPC.alarmSettingsGet,
  RPC.dockingHistory,
  RPC.dockingLearned,
  RPC.openmowerStatus,
  RPC.statsGet,
  RPC.statsStops,
  RPC.mapBackupList,
  RPC.mapBackupGet,
  RPC.eventDays,
  RPC.events,
  RPC.jobs,
  RPC.jobTrack,
  RPC.areaPlan,
  RPC.areaProperties,
  RPC.logs,
  RPC.journalStatus,
  RPC.incidentsList,
  RPC.incidentsGet,
  RPC.incidentsDownload,
  RPC.plannerSettings,
  RPC.plannerPlan,
  RPC.plannerDrive,
  RPC.plannerLog,
  RPC.plannerSimulateStatus,
  RPC.plannerCalibCheck,
  RPC.plannerCalibResult,
  RPC.calibrationCheck,
  RPC.calibrationResult,
  RPC.hostEsimList,
  RPC.setupExport,
]);

function mayGoHome(topic: string, body: string): boolean {
  if (topic === TOPIC.stop) return true;
  const method = topic === TOPIC.authRequest || topic === TOPIC.rpcRequest ? methodOf(body) : null;
  if (method === null) return false;
  return topic === TOPIC.rpcRequest ? READS.has(method) : method === MOWER_PROOF || SIGN_IN.has(method);
}

// why a message doesn't go out at home now (topic without the mower's prefix), null when it may or the app is away. unsure
// too for one that was another one before and hasn't said yet who it is now
export const homeHolds = (topic: string, body: string): 'other' | 'unsure' | null =>
  awayStore.get() || home.who === 'known' || mayGoHome(topic, body) ? null : home.said === undefined ? 'unsure' : home.who;

// what doesn't go out to another mower (lib/rpcText has the words)
export const OTHER_MOWER = 'another mower';
export class OtherMowerError extends Error {
  constructor() {
    super(OTHER_MOWER);
  }
}
