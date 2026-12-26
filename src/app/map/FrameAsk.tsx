import {confirmFrame} from '@/hooks/useMowerMap';
import type {FrameAnswer, OpenPart} from '@/lib/frameOpen';
import {tr} from '@/lib/i18n';
import {rpcErrorText} from '@/lib/rpcText';
import {useState} from 'react';
import styles from './page.module.css';

// asks how an area or the dock came about (MowBite OS from api 121); the map shows the answer picked, Save sends it
export default function FrameAsk({
  part,
  choice,
  idle,
  unsaved,
  onChoice,
  onSelect,
}: {
  part: OpenPart;
  choice: FrameAnswer | null;
  // the mower does nothing, else it turns the answer down
  idle: boolean;
  // edits not on the mower yet are saved first, they were made on the map as it is
  unsaved: boolean;
  onChoice: (as: FrameAnswer | null) => void;
  onSelect: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!choice) return;
    setBusy(true);
    setError(null);
    try {
      await confirmFrame(part.id, choice);
      onChoice(null);
    } catch (e) {
      setError(rpcErrorText(e));
    }
    setBusy(false);
  };
  const option = (as: FrameAnswer, label: string) => (
    <label className={styles.frameChoice}>
      <input type="radio" name="frame" checked={choice === as} disabled={busy} onChange={() => onChoice(as)} />
      {label}
    </label>
  );
  return (
    <section className={styles.warning} data-frame-ask={part.id}>
      <p>
        {part.dock ? tr('Dock') : <a onClick={() => onSelect(part.id)}>{part.name || tr('unnamed')}</a>}
      </p>
      <fieldset className={styles.frameAsk}>
        <legend>{part.dock ? tr('How was the dock position set?') : tr('How was this area created?')}</legend>
        {/* (german has another word for the dock than for an area) */}
        {option('driven', part.dock ? tr('Recorded with {os}', {os: 'MowBite OS'}) : tr('Recorded with MowBite OS'))}
        {option('drawn', part.dock ? tr('From a file or OpenMower') : tr('Drawn or from OpenMower'))}
      </fieldset>
      <p className={styles.dim}>{tr("The mower won't drive on its own again until you've answered this for all areas and the dock.")}</p>
      {unsaved && <p>{tr('Save your map changes first.')}</p>}
      {error && <p className={styles.error}>{error}</p>}
      <div className={styles.inlineRow}>
        <button className={styles.pillButton} disabled={!choice || busy || unsaved || !idle} onClick={() => void save()}>
          {busy ? tr('saving…') : tr('Save')}
        </button>
      </div>
    </section>
  );
}
