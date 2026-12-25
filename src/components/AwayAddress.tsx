'use client';

import {authStatus} from '@/lib/auth/login';
import {awayStore, isAwayAddress, type AwayAddress} from '@/lib/away';
import {testAway, type Heard, type Tested} from '@/lib/awayTest';
import {tr} from '@/lib/i18n';
import {isDemo, selectedMower} from '@/lib/mowers';
import {ONLY_AT_HOME} from '@/lib/rpcText';
import type {OtherMower} from '@/lib/settings';
import {headline, isDocked, onCharger} from '@/lib/status';
import {useState} from 'react';
import {AwaySheet} from './AwaySheet';
import styles from './AwayAddress.module.css';

const FAILED: Record<Exclude<Tested['is'], 'mine' | 'ask'>, string> = {
  none: 'No mower is responding at this address. Is the VPN active on this device?',
  other: 'A different mower is responding at this address.',
  public: 'This is a public address. Enter the address from your VPN.',
  bad: "That's not an address. Enter an IP or the mower's name in your network.",
  home: ONLY_AT_HOME,
};

// the id of a mower as this device knows it: the one looked at while it's connected at home, else the one its second address
// was entered for
function idOf(m: OtherMower): string | null {
  const now = !isDemo() && selectedMower()?.id === m.id && !awayStore.get() ? authStatus.get()?.mower_id : undefined;
  return now ?? m.away?.mowerId ?? null;
}

// what an OpenMower says at the address, to tell whether it's the own one
function saying({state, areas}: Heard): string {
  if (!state) return '';
  const head = headline(state, isDocked(state), onCharger(state), 'charging', undefined).title;
  return [
    head,
    tr('battery {percent}', {percent: `${Math.round(state.battery_percentage * 100)}\u202f%`}),
    areas !== null && (areas === 1 ? tr('1 area') : tr('{n} areas', {n: areas})),
  ]
    .filter(Boolean)
    .join(', ');
}

// the second address of a mower in the app's list, for away from home: entered, tried and kept once the mower answers there
export function AwayAddressField({mower, onChange}: {mower: OtherMower; onChange: (a: AwayAddress | undefined) => void}) {
  const kept = isAwayAddress(mower.away) ? mower.away : null;
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<{address: AwayAddress; heard: Heard} | null>(null);
  const close = () => {
    setTyped(null);
    setError(null);
  };
  const remove = () => {
    onChange(undefined);
    close();
  };
  const save = async () => {
    // emptied: none any more
    if (!typed?.trim()) return remove();
    setBusy(true);
    setError(null);
    const t = await testAway(typed, mower, idOf(mower));
    setBusy(false);
    if (t.is === 'mine' || t.is === 'ask') {
      // (an OpenMower not confirmed yet is only shown)
      onChange(t.address);
      close();
      if (t.is === 'ask') setAsking(t);
    } else setError(tr(FAILED[t.is]));
  };
  const name = mower.name || mower.host;
  return (
    <>
      {typed === null ? (
        <div className={styles.line}>
          {kept && <span>{tr('Remote: {address}', {address: kept.host})}</span>}
          <button type="button" className={styles.link} data-flat="tall" onClick={() => setTyped(kept?.host ?? '')}>
            {tr(kept ? 'Change' : 'Add address for remote access')}
          </button>
        </div>
      ) : (
        <form
          className={styles.form}
          data-changes={!!kept}
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label>
            {tr('Address for remote access')}
            <input
              value={typed}
              autoFocus
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={!!error}
              onChange={(e) => {
                setTyped(e.target.value);
                setError(null);
              }}
            />
          </label>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <p>{tr("The app uses this address when it can't reach the mower at home. You need a VPN such as Tailscale for this. Never expose the mower directly to the internet.")}</p>
          <div className={styles.buttons}>
            <button type="submit" data-primary disabled={busy || (!typed.trim() && !kept)}>
              {tr('Test and save')}
            </button>
            <button type="button" disabled={busy} onClick={close}>
              {tr('Cancel')}
            </button>
            {kept && (
              <button type="button" className={styles.remove} data-flat="tall" disabled={busy} onClick={remove}>
                {tr('Remove')}
              </button>
            )}
          </div>
        </form>
      )}
      {asking && (
        <AwaySheet
          title={tr('Is this your mower "{name}"?', {name})}
          onClose={() => setAsking(null)}
          buttons={
            <>
              <button
                type="button"
                data-primary
                onClick={() => {
                  onChange({...asking.address, mine: true});
                  setAsking(null);
                }}
              >
                {tr('Yes, this is my mower')}
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange(undefined);
                  setAsking(null);
                }}
              >
                {tr('No')}
              </button>
            </>
          }
        >
          <p>{tr("OpenMower doesn't report which mower is responding at this address. Check if this matches your mower:")}</p>
          <p className={styles.says} data-says>
            {saying(asking.heard)}
          </p>
          <p>{tr("Until you confirm this, the app will only show its status when you're away.")}</p>
        </AwaySheet>
      )}
    </>
  );
}
