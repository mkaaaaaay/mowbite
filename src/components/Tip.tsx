import InfoTip from './InfoTip';
import styles from './InfoTip.module.css';

// an (i) with room for a finger, each text a paragraph of its own
export default function Tip({texts}: {texts: (string | false)[]}) {
  return (
    <InfoTip big>
      {texts
        .filter((t) => t !== false)
        .map((t) => (
          <span key={t} className={styles.tipText}>
            {t}
          </span>
        ))}
    </InfoTip>
  );
}
