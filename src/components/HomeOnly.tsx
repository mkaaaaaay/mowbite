'use client';

import {TitleRow} from '@/components/TopWeather';
import {useAway} from '@/hooks/useAway';
import {tr, useLang} from '@/lib/i18n';
import {ONLY_AT_HOME} from '@/lib/rpcText';
import styles from './HomeOnly.module.css';

// why something doesn't go from away. buttons: the names of those locked next to ones that work, as they stand on them
export function HomeOnlyNote({buttons}: {buttons?: string[]}) {
  return (
    <p className={styles.note} data-home-only>
      {buttons ? tr('Only at home: {buttons}', {buttons: buttons.join(', ')}) : tr(ONLY_AT_HOME)}
    </p>
  );
}

// settings that only go at home: from away they're shown, nothing in them can be changed
export function HomeOnly({children}: {children: React.ReactNode}) {
  useLang();
  const away = useAway();
  return (
    <>
      {away && <HomeOnlyNote />}
      <fieldset className={styles.area} disabled={!!away}>
        {children}
      </fieldset>
    </>
  );
}

// a page that only goes at home (driving by hand, the calibration): from away only that it does
export function HomeOnlyPage({title, styles: page, children}: {title: string; styles: Record<string, string>; children: React.ReactNode}) {
  useLang();
  if (!useAway()) return children;
  return (
    <div className={page.page}>
      <main className={page.main}>
        <TitleRow back>
          <h1>{tr(title)}</h1>
        </TitleRow>
        <section className={page.card}>
          <HomeOnlyNote />
        </section>
      </main>
    </div>
  );
}
