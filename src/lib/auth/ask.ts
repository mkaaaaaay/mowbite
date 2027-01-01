import {tr} from '../i18n';
import {RPC} from '../openmower';
import {RpcError} from '../rpc';
import {authStatus, confirmedUntil, confirmNeeded, newerLogin, reason, statusUnclear} from './login';

// what a call that needs the password is for, said in the sheet that asks for it
const PURPOSE: Record<string, string> = {
  [RPC.hostSsh]: 'To change SSH.',
  [RPC.hostWifiSet]: 'To change the Wi-Fi.',
  [RPC.hostHotspotSet]: 'To switch the Wi-Fi extender on or off.',
  [RPC.hostRemoteSet]: 'To change remote access.',
  [RPC.hostRemoteLogin]: 'To change remote access.',
  [RPC.hostRemoteForget]: 'To change remote access.',
  [RPC.hostEsimAdd]: 'To add an eSIM profile.',
  [RPC.ntripSet]: 'To change NTRIP.',
  [RPC.notifySet]: 'To change push messages.',
  [RPC.notifyGet]: 'To see the topic.',
  [RPC.notifyPushAdd]: 'To register or remove this phone.',
  [RPC.notifyPushRemove]: 'To register or remove this phone.',
  [RPC.notifyTelegramBegin]: 'To set up or remove Telegram.',
  [RPC.notifyTelegramRemove]: 'To set up or remove Telegram.',
  [RPC.alarmCodeSet]: 'To change the button code.',
  [RPC.notifyTest]: 'To send a test to this phone.',
  [RPC.notifySmsAdd]: 'To change the SMS numbers.',
  [RPC.notifySmsRemove]: 'To change the SMS numbers.',
  [RPC.hostUsbMode]: 'To change the USB mode.',
  'auth.change_password': 'To change the password.',
  'auth.grant_ha': 'To create an access for Home Assistant.',
  'auth.disarm': 'To turn the login off.',
};
export const purposeOf = (method: string) => (PURPOSE[method] ? tr(PURPOSE[method]) : null);

// the sheet asking for the password (ConfirmSheet): one at a time, a new one answers the one before with no
export interface Ask {
  // tells one asking from the next
  id: number;
  purpose: string | null;
  // the line that the app won't ask again for 5 minutes; without it (turning the login off) it always asks
  again: boolean;
  done: (ok: boolean) => void;
}
let asking: Ask | null = null;
let asked = 0;
const askListeners = new Set<() => void>();
const setAsking = (a: Ask | null) => {
  asking = a;
  askListeners.forEach((l) => l());
};
export const askStore = {
  subscribe(l: () => void) {
    askListeners.add(l);
    return () => void askListeners.delete(l);
  },
  get: () => asking,
};
// true once confirmed with the password (at once while a confirmation still runs, unless asked without again), false
// when the sheet was closed
export function askPassword(purpose: string | null, again = true): Promise<boolean> {
  if (again && confirmedUntil()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const ask: Ask = {
      id: ++asked,
      purpose,
      again,
      done(ok) {
        if (asking === ask) setAsking(null);
        resolve(ok);
      },
    };
    asking?.done(false);
    setAsking(ask);
  });
}

// a call in the box of a confirmation: the password asked for first when there's none, and once more when it ran out
// on the way. closed without it, the call fails as the mower would
export async function withPassword<T>(method: string, run: () => Promise<T>, purpose = purposeOf(method), again = true): Promise<T> {
  // the sheet shows only with the mower's state of the login (LoginLayer), without it nothing would answer
  if (!(again && confirmedUntil()) && !authStatus.get()) throw statusUnclear() ? newerLogin(method) : new RpcError(method, 'timeout', 'no state of the login');
  if (!(await askPassword(purpose, again))) throw confirmNeeded(method);
  try {
    return await run();
  } catch (e) {
    if (reason(e) !== 'AUTH_CONFIRM_NEEDED' || !(await askPassword(purpose, again))) throw e;
    return run();
  }
}
