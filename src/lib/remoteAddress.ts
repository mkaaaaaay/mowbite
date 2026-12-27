import {authStatus, startAuthStatus} from './auth/login';
import {AWAY_PORT, awayStore, isTailscale, type AwayAddress} from './away';
import {homeStore} from './homeMower';
import {appMowers, enterAway, isDemo, selectedMower} from './mowers';
import {getMqttClient} from './mqttClient';
import {isApp} from './native';
import {forgetRemote, onRemoteAccess, remoteAccess, type RemoteAccess} from './remoteAccess';

// The mower's address in the owner's network, entered in the app's list by itself as its second address. Only at home,
// from the mower that tells its id on the same connection, and never over one the owner entered or took out

const known = () => appMowers().find((m) => m.id === selectedMower()?.id);

// what the mower told since this connection began
let told: {id?: string; remote?: RemoteAccess | null} = {};
function hear(said: typeof told) {
  if (awayStore.get()) return;
  told = {...told, ...said};
  const {id, remote} = told;
  // (another mower's address isn't this entry's, until the owner says it's this one)
  if (homeStore.get().who !== 'known' || !id || !remote?.address || remote.port !== AWAY_PORT || !isTailscale(remote.address)) return;
  const m = known();
  const now = m?.away;
  if (!m || (now && !now.auto) || m.noAway === remote.address) return;
  if (now?.host === remote.address && now.wsPort === remote.port && now.mowerId === id) return;
  enterAway(m.id, {host: remote.address, wsPort: remote.port, mowerId: id, auto: true});
}

let started = false;
export function startRemoteAddress() {
  if (started || !isApp() || isDemo()) return;
  started = true;
  getMqttClient().on('close', () => (told = {}));
  startAuthStatus();
  authStatus.subscribe(() => hear({id: authStatus.get()?.mower_id}));
  onRemoteAccess(() => hear({remote: remoteAccess()}));
  homeStore.subscribe(() => hear({}));
}

// whether an address is the mower's there, by its number or its name
export const isRemoteAddress = (away: AwayAddress | undefined, r: RemoteAccess) =>
  !!away && (away.host === r.address || away.host === r.name?.toLowerCase());

// signs the mower out, the address the app entered itself leads nowhere then
export async function signOutRemote() {
  await forgetRemote();
  const m = isApp() && !isDemo() ? known() : undefined;
  if (m?.away?.auto) enterAway(m.id, undefined, false);
}
