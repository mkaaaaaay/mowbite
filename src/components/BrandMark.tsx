'use client';

import LogoMark from './Logo';
import styles from './BrandMark.module.css';
import {WitchHat} from './Costumes';

// the eater in the dashboard's title, with a witch's hat on halloween: drawn in the eater's 64 box, it sticks out over
// the top
export function BrandMark({hat}: {hat?: boolean}) {
  return (
    <span className={styles.mark}>
      <LogoMark size={40} className={hat ? styles.dressed : undefined}>
        {hat && <WitchHat />}
      </LogoMark>
    </span>
  );
}
