'use client';

import {useMowerStateValue} from '@/hooks/useMowerState';
import {useSetup} from '@/hooks/useSetup';
import {tr, useLang} from '@/lib/i18n';
import {currentStep, nameOf, SETUP_STEP, stepHref, type Setup, type SetupStep} from '@/lib/setup';
import {plainIdle} from '@/lib/status';
import Link from 'next/link';
import {useRouter, useSearchParams} from 'next/navigation';
import {Suspense, useEffect} from 'react';
import styles from './SetupBar.module.css';
import {PASSED_MS, StateMark, usePassed} from './StateMark';

// over a page a step of the setup opened (?setup): which one, the way back, and back by itself once the step passed
export function SetupBar({className}: {className?: string}) {
  return (
    <Suspense>
      <FromAddress className={className} />
    </Suspense>
  );
}

function FromAddress({className}: {className?: string}) {
  const id = useSearchParams().get(SETUP_STEP);
  return id && <FromSetup id={id} className={className} />;
}

function FromSetup({id, className}: {id: string; className?: string}) {
  const setup = useSetup();
  const step = setup?.steps.find((s) => s.id === id);
  return setup && step && <Bar key={id} setup={setup} step={step} className={className} />;
}

function Bar({setup, step, className}: {setup: Setup; step: SetupStep; className?: string}) {
  const lang = useLang();
  const router = useRouter();
  const passed = usePassed(step.state);
  // an area ticks its step while the recording mode still runs
  const idle = useMowerStateValue((l) => !!l.state && plainIdle(l.state));
  const back = stepHref((passed ? (currentStep(setup) ?? step) : step).id);
  const goes = passed && idle;
  useEffect(() => {
    if (!goes) return;
    const timer = setTimeout(() => router.replace(back), PASSED_MS);
    return () => clearTimeout(timer);
  }, [goes, back, router]);
  const n = setup.steps.indexOf(step) + 1;
  const of = setup.steps.length;
  return (
    <div className={[styles.bar, className].filter(Boolean).join(' ')} data-setup-bar={step.id}>
      {passed ? (
        <StateMark state="ok" />
      ) : (
        <svg className={styles.ring} viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="15" />
          <circle cx="18" cy="18" r="15" pathLength={of} strokeDasharray={`${n} ${of}`} />
        </svg>
      )}
      <p>
        <b>{nameOf(step, lang)}</b>
        <span>{tr('Setup, step {n} of {of}', {n, of})}</span>
      </p>
      <Link href={back} className={styles.back}>
        {tr('Back')}
      </Link>
    </div>
  );
}
