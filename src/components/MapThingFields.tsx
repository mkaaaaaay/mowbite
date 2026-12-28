'use client';

import {asHex, colorDistance, mixOver} from '@/lib/color';
import {tr} from '@/lib/i18n';
import {DASHES, leastOpacity, PELLETS, PLAN_STYLES, seenAt, SIZES, thingOf, type PlanStyle, type ThingKey, type ThingLook} from '@/lib/mapThings';
import {useMowerBody} from '@/lib/mowerBody';
import {colorOf, saveSettings, settingsStore} from '@/lib/settings';
import {useSyncExternalStore, type ReactNode} from 'react';
import styles from './MapThingFields.module.css';
import RadioBar from './RadioBar';
import {changeMapPrefs, useMapPrefs} from './useMapPrefs';

// to pick from, any other one with the field after them
const SWATCHES = ['#f6ffe6', '#fdd835', '#ff9800', '#ef5350', '#ff1fa3', '#29b6f6', '#67e087'];
// a warning closer than this to the lawn is hard to see on it (CIE76)
const HARD_TO_SEE = 40;
// the lawn of the garden style, about
const GARDEN_LAWN = '#45923b';
// the two that have their size with the icons
const ICON_SIZE: Partial<Record<ThingKey, 'mowerSize' | 'dockSize'>> = {mower: 'mowerSize', dock: 'dockSize'};

type Settings = ReturnType<typeof settingsStore.snapshot>;
const without = <T extends object>(o: T | undefined, key: keyof T): T => {
  const next = {...o} as T;
  delete next[key];
  return next;
};
// always from the latest saved state, two quick changes shouldn't overwrite each other
const change = (next: (s: Settings) => Partial<Settings>) => {
  const s = settingsStore.snapshot();
  saveSettings({...s, ...next(s)});
};

// drawn at their real size on the map: a size set doesn't count. (the mower's only with its sizes known)
export function useRealSize(): {mower: boolean; dock: boolean} {
  const {icons} = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  const body = useMowerBody();
  return {mower: !!icons?.mowerRealSize && !!body, dock: !!icons?.dockRealSize};
}

// what's set for a thing of the map
function useMapThing(key: ThingKey) {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  const {planStyle} = useMapPrefs().ticked;
  const icon = ICON_SIZE[key];
  const look: ThingLook = settings.mapThings?.[key] ?? {};
  const iconSize = (icon && settings.icons?.[icon]) ?? 1;
  // (none of them: another one set at the icons)
  const size: 'small' | 'normal' | 'large' | undefined = !icon ? (look.size ?? 'normal') : iconSize === 1 ? 'normal' : (['small', 'large'] as const).find((s) => SIZES[s] === iconSize);
  const ownColor = settings.colors?.[key] !== undefined;
  return {
    settings,
    look,
    ownColor,
    size,
    planStyle,
    own: ownColor || !!settings.mapThings?.[key] || iconSize !== 1 || (key === 'planTodo' && planStyle !== PLAN_STYLES[0].key),
  };
}

const setLook = (key: ThingKey, part: ThingLook) =>
  change(({mapThings}) => {
    const look = Object.fromEntries(Object.entries({...mapThings?.[key], ...part}).filter(([, v]) => v !== undefined));
    return {mapThings: Object.keys(look).length ? {...mapThings, [key]: look} : without(mapThings, key)};
  });

function reset(key: ThingKey) {
  const icon = ICON_SIZE[key];
  change((s) => ({colors: without(s.colors, key), mapThings: without(s.mapThings, key), ...(icon && {icons: without(s.icons, icon)})}));
  if (key === 'planTodo') changeMapPrefs.setPlanStyle(PLAN_STYLES[0].key);
}

// all of them but the icons' sizes
export const anyOwn = ({colors, mapThings}: Settings, planStyle: PlanStyle) => Object.keys({...colors, ...mapThings}).length > 0 || planStyle !== PLAN_STYLES[0].key;
export function resetAll() {
  change(() => ({colors: {}, mapThings: undefined}));
  changeMapPrefs.setPlanStyle(PLAN_STYLES[0].key);
}

// back to how it's drawn without a choice
export function ThingReset({thing}: {thing: ThingKey}) {
  const {own} = useMapThing(thing);
  return (
    <button className={styles.reset} disabled={!own} onClick={() => reset(thing)}>
      {tr('default')}
    </button>
  );
}

const line = (pattern: string, cap: 'butt' | 'round' = 'butt', width = 2.4) => (
  <svg width={38} height={10} viewBox="0 0 38 10" aria-hidden="true">
    <path d="M3 5H35" fill="none" stroke="currentColor" style={{strokeWidth: width, strokeDasharray: pattern.replaceAll('W', '2px'), strokeLinecap: cap}} />
  </svg>
);
const LINES = {
  solid: line(DASHES.solid.pattern),
  dashed: line(DASHES.dashed.pattern),
  dotted: line(DASHES.dotted.pattern, 'round'),
  dots: line(PELLETS, 'round', 4.6),
};

// How a thing of the map is drawn: its color, and by its kind the line, how thick or big it is and how see-through. Every
// change shows on the map at once
export function ThingFields({thing}: {thing: ThingKey}) {
  const {settings, look, ownColor, size, planStyle} = useMapThing(thing);
  const real = useRealSize();
  const t = thingOf(thing, settings.palette);
  const color = asHex(colorOf(t, settings.colors));
  const inherited = !!t.from && !ownColor;
  const setColor = (value: string) =>
    change(({colors}) => ({colors: !t.from && value === asHex(t.value) ? without(colors, thing) : {...colors, [thing]: value}}));
  const lawn = () => {
    if (settings.mapStyle === 'garden') return GARDEN_LAWN;
    const mow = thingOf('mow', settings.palette);
    return mixOver(asHex(colorOf(mow, settings.colors)), settings.mapThings?.mow?.opacity ?? mow.opacity!, asHex('var(--map-ground)'));
  };
  const opacity = Math.round(100 * seenAt(t, look.opacity ?? t.opacity ?? 1));
  const row = (label: string, field: ReactNode) => (
    <div className={styles.row}>
      <span>{tr(label)}</span>
      {field}
    </div>
  );
  const usual = t.dash ? 'dashed' : 'solid';
  return (
    <div className={styles.fields}>
      {inherited && t.from === 'stripes' && <p className={styles.dim}>{tr('Uses the mowing plan color until you pick your own.')}</p>}
      {t.kind === 'warning' && colorDistance(color, lawn()) < HARD_TO_SEE && (
        <p className={styles.warn}>{tr('This color is hard to see on the mowing area.')}</p>
      )}
      {row(
        'Color',
        <div className={styles.swatches} role="radiogroup" aria-label={tr('Color')}>
          {SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              data-flat
              aria-checked={!inherited && c === color}
              aria-label={c}
              style={{background: c}}
              onClick={() => setColor(c)}
            />
          ))}
          <input
            type="color"
            data-picked={(!inherited && !SWATCHES.includes(color)) || undefined}
            value={color}
            onChange={(e) => setColor(e.target.value)}
            aria-label={tr('Custom color')}
            title={tr('Custom color')}
          />
        </div>,
      )}
      {thing === 'planTodo'
        ? row(
            'Line',
            <RadioBar
              label={tr('Line')}
              options={PLAN_STYLES.map((s) => ({key: s.key, label: LINES[s.key], title: tr(s.label)}))}
              value={planStyle}
              onChange={(s: PlanStyle) => changeMapPrefs.setPlanStyle(s)}
            />,
          )
        : t.kind === 'line' &&
          row(
            'Line',
            <RadioBar
              label={tr('Line')}
              options={(['solid', 'dashed', 'dotted'] as const).map((d) => ({key: d, label: LINES[d], title: tr(d)}))}
              value={look.dash ?? usual}
              onChange={(d) => setLook(thing, {dash: d === usual ? undefined : d})}
            />,
          )}
      {t.kind === 'line' &&
        row(
          'Thickness',
          <RadioBar
            label={tr('Thickness')}
            options={(['thin', 'normal', 'thick'] as const).map((w) => ({key: w, label: tr(w)}))}
            value={look.width ?? 'normal'}
            onChange={(w) => setLook(thing, {width: w === 'normal' ? undefined : w})}
          />,
        )}
      {(t.kind === 'point' || t.kind === 'warning') &&
        row(
          'Size',
          <RadioBar
            label={tr('Size')}
            options={(['small', 'normal', 'large'] as const).map((s) => ({key: s, label: tr(s), disabled: (thing === 'mower' || thing === 'dock') && real[thing]}))}
            value={size}
            onChange={(s) => {
              const icon = ICON_SIZE[thing];
              if (icon) change(({icons}) => ({icons: s === 'normal' ? without(icons, icon) : {...icons, [icon]: SIZES[s]}}));
              else setLook(thing, {size: s === 'normal' ? undefined : s});
            }}
          />,
        )}
      {t.kind !== 'point' &&
        row(
          'Opacity',
          <div className={styles.opacity}>
            <input
              type="range"
              min={leastOpacity(t) * 100}
              max={100}
              value={opacity}
              onChange={(e) => setLook(thing, {opacity: +e.target.value / 100})}
              aria-label={tr('Opacity')}
            />
            <span>{`${opacity}\u202f%`}</span>
          </div>,
        )}
    </div>
  );
}
