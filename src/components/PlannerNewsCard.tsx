'use client';

import {tr} from '@/lib/i18n';
import {plannerNewsRead, usePlannerNews} from '@/lib/plannerNews';
import Link from 'next/link';
import {PlannerIcon} from './icons';
import inside from './DataRollbackCard.module.css';
import styles from './PlannerNewsCard.module.css';

// the planner picks the passes and the lane spacing since its update: said once, with the way to the setting
export function PlannerNewsCard() {
  if (!usePlannerNews()) return null;
  return (
    <section className={styles.card} data-card="planner-news">
      <div className={inside.head}>
        <span className={inside.sign}>
          <PlannerIcon size={22} />
        </span>
        <h2>{tr('The planner now picks passes and lane spacing')}</h2>
      </div>
      <p>{tr('Since the update, it sets the outline passes, passes around obstacles, and lane spacing where it can. Your values stay saved.')}</p>
      <div className={inside.row}>
        <Link href="/map?planner=layout" className={inside.linkButton} onClick={plannerNewsRead}>
          {tr('Open setting')}
        </Link>
        <button className={inside.pillButton} data-primary onClick={plannerNewsRead}>
          {tr('Got it')}
        </button>
      </div>
    </section>
  );
}
