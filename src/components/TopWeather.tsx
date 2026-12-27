'use client';

import {datumFromParams, useMowerParams} from '@/hooks/useMowerParams';
import {useWeather, type Weather} from '@/hooks/useWeather';
import {wetText, whole} from '@/lib/forecast';
import {tr} from '@/lib/i18n';
import {holdMessages} from '@/lib/mqttClient';
import {settingsStore} from '@/lib/settings';
import {parentTab} from '@/lib/tabs';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useEffect, useMemo, useState, useSyncExternalStore} from 'react';
import {BackIcon} from './icons';
import StatusBadge from './StatusBadge';
import styles from './TopWeather.module.css';
import WeatherIcon, {weatherWord} from './WeatherIcon';
import WeatherSheet from './WeatherSheet';

// The weather at the top right of every tab: now, today's highest and lowest, and rain or snow now or coming. Only when it's
// switched on in the settings and the mower's place is known. A tap opens the whole forecast. away: faded out while
// something else needs the room. still: only said, nothing opens over the controls while the mower is driven by hand
export default function TopWeather({away, still, className}: {away?: boolean; still?: boolean; className?: string}) {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  const params = useMowerParams();
  const datum = useMemo(() => datumFromParams(params), [params]);
  const weather = useWeather(datum, !!settings.weather);
  // what the open forecast shows: each new answer, the last one while the service doesn't answer
  const [open, setOpen] = useState<Weather | null>(null);
  if (open && still) setOpen(null);
  else if (open && weather && open !== weather) setOpen(weather);
  // the map's page is kept while another one is shown (MapKeeper), its forecast isn't
  useEffect(() => () => setOpen(null), []);
  return (
    <>
      {weather && <Now weather={weather} away={away} still={still} className={className} onOpen={() => setOpen(weather)} />}
      {open && <WeatherSheet weather={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function Now({weather, away, still, className, onOpen}: {weather: Weather; away?: boolean; still?: boolean; className?: string; onOpen: () => void}) {
  const wet = wetText(weather);
  const title = `${weatherWord(weather.code)}, ${tr('max. {max}°, min. {min}°', {max: whole(weather.max), min: whole(weather.min)})}`;
  const shown = (
    <>
      <WeatherIcon code={weather.code} day={weather.day} size={28} />
      <strong>{whole(weather.temp)}°</strong>
      <span>
        ↑{whole(weather.max)}° ↓{whole(weather.min)}°
      </span>
      {/* only with a time it's wider than the line above it */}
      {wet && <small data-time={/\d/.test(wet) || undefined}>{wet}</small>}
    </>
  );
  if (still)
    return (
      <div className={[styles.weather, className].filter(Boolean).join(' ')} title={title}>
        {shown}
      </div>
    );
  return (
    <button
      type="button"
      data-flat
      className={[styles.weather, styles.tap, away ? styles.away : '', className].filter(Boolean).join(' ')}
      title={title}
      aria-haspopup="dialog"
      inert={away}
      onClick={onOpen}
    >
      {shown}
    </button>
  );
}

// the arrow by the title of a page without a tab of its own, to the tab it belongs to (lib/tabs). a link like the tab
// itself: what asks before a page is left asks here too
function BackToTab() {
  const tab = parentTab(usePathname());
  if (!tab) return null;
  return (
    <Link href={tab} className={styles.back} aria-label={tr('Back')} onNavigate={() => holdMessages()}>
      <BackIcon size={22} />
    </Link>
  );
}

// a page's title with the mower's state next to it (StatusBadge) and the weather on its right. back: with the arrow to
// its tab, the weather only where it fits beside the rest. still: the state and the weather are only said, a tap on them
// does nothing. more: what else stands by the title
export function TitleRow({
  className,
  back,
  reason,
  still,
  more,
  children,
}: {
  className?: string;
  back?: boolean;
  reason?: boolean;
  still?: boolean;
  more?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className={[styles.row, back ? styles.sub : '', className].filter(Boolean).join(' ')}>
      {back && <BackToTab />}
      <div className={styles.title}>
        {children}
        <StatusBadge reason={reason} still={still} />
        {more}
      </div>
      {back ? (
        <div className={styles.rest}>
          <div>
            <TopWeather still={still} />
          </div>
        </div>
      ) : (
        <TopWeather still={still} />
      )}
    </div>
  );
}
