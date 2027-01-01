import {TurnIcon} from '@/components/icons';
import {tr} from '@/lib/i18n';
import styles from './RestartWait.module.css';

// a step waits for MowBite OS to start again, which the program asks for itself. again: the step's own start comes after it
export function RestartWait({again = false}: {again?: boolean}) {
  return (
    <div className={styles.wait} role="status">
      <span className={styles.sign}>
        <TurnIcon size={28} />
      </span>
      <h3>{tr('MowBite OS is restarting')}</h3>
      <p>{tr(again ? 'Then tap Start again.' : 'The setup continues by itself afterward, you can leave this page open.')}</p>
    </div>
  );
}
