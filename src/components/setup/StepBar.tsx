import {BackIcon} from '@/components/icons';
import {tr} from '@/lib/i18n';
import {nameOf, type Setup, type SetupStep} from '@/lib/setup';
import Link from 'next/link';
import styles from './StepBar.module.css';

// over a step: the way back to the overview, its stage and which one of how many it is
export function StepBar({setup, step, lang}: {setup: Setup; step: SetupStep; lang: string}) {
  const stage = setup.stages.find((s) => s.id === step.stage);
  return (
    <div className={styles.bar}>
      <Link href="/setup" className={styles.back} aria-label={tr('Overview')}>
        <BackIcon size={22} />
      </Link>
      <p className={styles.where}>
        <b>{stage ? nameOf(stage, lang) : step.stage}</b>
        <span>{tr('Step {n} of {of}', {n: setup.steps.indexOf(step) + 1, of: setup.steps.length})}</span>
      </p>
    </div>
  );
}
