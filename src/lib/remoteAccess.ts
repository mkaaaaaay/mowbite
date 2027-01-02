import {useSyncExternalStore} from 'react';
import {awayStore} from './away';
import {getMqttClient, passMessages, topicStore} from './mqttClient';
import {RPC, TOPIC} from './openmower';
import {parseRemote, type RemoteAccess} from './remoteRules';
import {callCommand, RpcError} from './rpc';

export * from './remoteRules';

// A mower with MowBite OS from away (host.remote_*, api 120): its tunnel into the network of the owner's account at Tailscale,
// off until the owner switches it on and signs the mower in. mowbite/host/remote keeps what host.remote_get answers

const remote = topicStore<RemoteAccess | null>(TOPIC.hostRemote, null, (payload) => seen(parseRemote(JSON.parse(payload.toString()))));
export const useRemoteAccess = () => useSyncExternalStore(remote.subscribe, remote.get, remote.initial);
export const remoteAccess = remote.get;
export const onRemoteAccess = remote.subscribe;

// The page to sign the mower in. Whoever opens it can take the mower into their own network: it's in memory only and goes to
// nothing but the browser. Gone once the mower goes on, after a cancel and after the time the mower waits for it
const PAGE = /^https:\/\/login\.tailscale\.com\//;
const PAGE_MS = 10 * 60_000;
interface Page {
  url: string;
  opened: boolean;
  // the sign-in there was before it, whose end tells a renewal
  before: RemoteAccess | null;
  // the mower said that it waits for the owner
  waited: boolean;
  timer: ReturnType<typeof setTimeout>;
}
let page: Page | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const signIn = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  get: () => (page ? (page.opened ? 'opened' : 'ready') : null),
};
// whether there's a page, and whether it was opened already
export const useSignInPage = () => useSyncExternalStore(signIn.subscribe, signIn.get, () => null);
export const signInPage = signIn.get;

// the call for the page while it runs: on switches it on with it, again it was on
let asking: 'on' | 'again' | null = null;
export const asked = () => asking;
export const useAskingSignIn = () => useSyncExternalStore(signIn.subscribe, asked, () => null);

function dropPage() {
  if (!page) return;
  clearTimeout(page.timer);
  page = null;
  tell();
}

// only from a press: a browser takes it for an ad otherwise
export function openSignIn() {
  if (!page) return;
  window.open(page.url, '_blank', 'noopener,noreferrer');
  page.opened = true;
  tell();
}

function seen(now: RemoteAccess | null): RemoteAccess | null {
  if (page) {
    if (now?.state === 'needs_login' || now?.state === 'connecting') page.waited = true;
    // (a renewal is on until the account asks for the owner)
    else if (page.waited || now?.state !== 'on' || now.expires !== page.before?.expires) dropPage();
  }
  return now;
}
function keep(said: unknown): RemoteAccess | null {
  const now = seen(parseRemote(said));
  if (now) remote.set(now);
  return now;
}

// signed in the mower tells its address, also while a renewal waits for the owner (needs_login): the sign-in from before
// counts until then and comes back by itself
const signedIn = () => (remote.get()?.address ? remote.get() : null);

// the mower waits up to 20 s for the page
const LOGIN_MS = 35_000;
const SET_MS = 35_000;
// switches it on and asks for the page: to sign in the first time, again after it wasn't used, or to renew. without a page
// afterwards there's nothing to do
export async function askSignIn() {
  dropPage();
  const before = signedIn();
  asking = remote.get()?.enabled ? 'again' : 'on';
  tell();
  try {
    const said = await callCommand<{url?: unknown}>(RPC.hostRemoteLogin, {}, LOGIN_MS);
    const url = said?.url;
    if (typeof url === 'string' && PAGE.test(url)) page = {url, opened: false, before, waited: false, timer: setTimeout(dropPage, PAGE_MS)};
    keep(said);
    // (switched off it doesn't tell the sign-in it still has)
    if (page) page.before ??= signedIn();
  } catch (e) {
    // (its state may still wait for a page being drawn, the answer doesn't)
    passMessages();
    // signed in it needs no page to get on, it only can't get out and goes on trying
    if (remote.get()?.state !== 'connecting' || !(e instanceof RpcError) || e.data?.reason !== 'NO_INTERNET') throw e;
  } finally {
    asking = null;
    tell();
  }
}
// both end the way from away. over it the answer can't come: with that connection gone it's done
const overAway = () => getMqttClient().connected && !!awayStore.get();
async function end(method: string, params: object) {
  const away = overAway();
  try {
    keep(await callCommand(method, params, SET_MS));
  } catch (e) {
    if (!away || overAway() || !(e instanceof RpcError && e.code === 'timeout')) throw e;
    dropPage();
  }
}
// the sign-in stays while it's off
export const switchOffRemote = () => end(RPC.hostRemoteSet, {enabled: false});
// signs the mower out and switches it off
export const forgetRemote = () => end(RPC.hostRemoteForget, {});
// The first sign-in given up switches it off again. Never a mower that is signed in: whoever is away would lose it until
// they're home
export async function cancelSignIn() {
  const first = page && !page.before && !signedIn();
  dropPage();
  if (first) await switchOffRemote();
}
