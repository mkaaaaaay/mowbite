'use client';

import {CubeIcon, PulseIcon, SparkIcon, StripesIcon, SunIcon, TreeIcon, WarningIcon} from '@/components/icons';
import RemoteStop from '@/components/RemoteStop';
import {useLayer} from '@/hooks/useLayer';
import {TAP_LOCK_MS} from '@/hooks/useMowerActions';
import {tr, useLang} from '@/lib/i18n';
import {newsPageBeside, newsPageShown, passOnNews, turnOnNews, type NewsPage} from '@/lib/modelNews';
import type {MowerKey} from '@/lib/mower3d/pick';
import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import styles from './News.module.css';
import {NewsGarden} from './NewsGarden';
import {NewsModel} from './NewsModel';

const WORDS: Record<NewsPage, {title: string; text: string; points: {icon: typeof CubeIcon; label: string}[]}> = {
  model: {
    title: 'Your dashboard in 3D',
    text: 'An alternative dashboard with a live model of your mower.',
    points: [
      {icon: PulseIcon, label: 'Moves along live'},
      {icon: CubeIcon, label: 'From every side'},
      {icon: WarningIcon, label: "Shows what's wrong"},
    ],
  },
  realMap: {
    title: 'Your garden from above',
    text: 'A realistic map on your dashboard while your mower is out.',
    points: [
      {icon: StripesIcon, label: 'Mowed stripes'},
      {icon: TreeIcon, label: 'Trees and decorations'},
      {icon: SunIcon, label: 'Light like outside'},
    ],
  },
};
// a finger moved this far sideways turns the page (px)
const SWIPE = 40;

// offers what's new on the dashboard, a page each. open: the ones still to answer, onCant: the device can't draw a page's
// picture
export default function News({mower, pages, open, onCant}: {mower: MowerKey | null; pages: NewsPage[]; open: NewsPage[]; onCant: (page: NewsPage) => void}) {
  useLang();
  const [turned, setTurned] = useState(pages[0]);
  const shown = newsPageShown(open, turned);
  // the map is drawn once the model stands or its page is turned to
  const [modelReady, setModelReady] = useState(false);

  // a tap meant for what was there before doesn't answer it (at: when it was made, a busy device gets to it later)
  const since = useRef(0);
  const settled = (at: number) => at - since.current > TAP_LOCK_MS;
  const passOn = (at: number, of: NewsPage[]) => settled(at) && passOnNews(of);
  const sheet = useRef<HTMLElement>(null);
  const titles = useRef<Partial<Record<NewsPage, HTMLElement | null>>>({});
  useEffect(() => {
    since.current = performance.now();
    if (sheet.current) sheet.current.scrollTop = 0;
    // (not away from STOP beside it. the button that answered lost it with its page)
    const focused = document.activeElement;
    if (focused === document.body || sheet.current?.contains(focused)) titles.current[shown]?.focus({preventScroll: true});
  }, [shown]);
  useLayer(sheet, (at) => passOn(at, open));

  const turn = (by: 1 | -1) => setTurned(newsPageBeside(open, shown, by));
  const finger = useRef<{x: number; y: number} | null>(null);
  const pageProps = (page: NewsPage) => ({
    className: styles.page,
    inert: page !== shown,
    style: {translate: `${(pages.indexOf(page) - pages.indexOf(shown)) * 100}% 0`},
  });

  return createPortal(
    <div className={styles.backdrop} data-no-swipe onClick={(e) => passOn(e.timeStamp, open)}>
      <section
        ref={sheet}
        tabIndex={-1}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={tr(WORDS[shown].title)}
        data-dark
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => (e.key === 'ArrowRight' ? turn(1) : e.key === 'ArrowLeft' && turn(-1))}
        // (a mouse let go over a button would press it as well)
        onPointerDown={(e) => (finger.current = e.isPrimary && e.pointerType !== 'mouse' ? {x: e.clientX, y: e.clientY} : null)}
        onPointerUp={(e) => {
          const from = e.isPrimary && finger.current;
          if (!from) return;
          const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
          if (Math.abs(dx) > SWIPE && Math.abs(dx) > 1.5 * Math.abs(dy)) turn(dx < 0 ? 1 : -1);
        }}
      >
        <div className={styles.picture}>
          {pages.map((page) => (
            <div key={page} {...pageProps(page)}>
              {page === 'model'
                ? mower && <NewsModel mower={mower} onReady={() => setModelReady(true)} onCant={() => onCant(page)} />
                : <NewsGarden start={modelReady || shown === page} model={!!mower} onCant={() => onCant(page)} />}
            </div>
          ))}
          {pages.length > 1 && (
            <span className={styles.dots} aria-hidden>
              {pages.map((page) => (
                <span key={page} data-on={page === shown || undefined} onClick={() => open.includes(page) && setTurned(page)} />
              ))}
            </span>
          )}
        </div>
        <span className={styles.badge}>
          <SparkIcon size={13} />
          {tr('badge: New')}
        </span>
        <div className={styles.text}>
          {pages.map((page) => {
            const {title, text, points} = WORDS[page];
            return (
              <div key={page} {...pageProps(page)}>
                <h2 ref={(el) => void (titles.current[page] = el)} tabIndex={-1}>
                  {tr(title)}
                </h2>
                <p>{tr(text)}</p>
                <ul>
                  {points.map(({icon: Icon, label}) => (
                    <li key={label}>
                      <Icon size={24} />
                      {tr(label)}
                    </li>
                  ))}
                </ul>
                <button type="button" className={styles.on} onClick={(e) => settled(e.timeStamp) && turnOnNews(page)}>
                  {tr('Turn on now')}
                </button>
                <button type="button" className={styles.later} data-flat onClick={(e) => passOn(e.timeStamp, [page])}>
                  {tr('Not now')}
                </button>
              </div>
            );
          })}
        </div>
      </section>
      <RemoteStop />
    </div>,
    document.body,
  );
}
