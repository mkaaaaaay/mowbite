'use client';

import {DOCK_ICONS, dockAtReal, dockIcon, drawDock, drawMower, MOWER_ICONS, mowerIcon} from '@/components/mapIcons';
import {calm} from '@/lib/eggs';
import {tr} from '@/lib/i18n';
import {isTileUrl} from '@/lib/imagery';
import {GROUPS, isPicture, PALETTES, PICTURES, thingOf, THINGS, type GroupKey, type Palette, type ThingKey} from '@/lib/mapThings';
import {drawsPictures, saveSettings, settingsStore, type Settings} from '@/lib/settings';
import {lifeOf, type GardenLife} from './gardenLife';
import {LookSwatch} from './gardenLook';
import {useEffect, useState, useSyncExternalStore, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ChevronIcon} from './icons';
import {MapSample} from './MapSample';
import {anyOwn, resetAll, ThingFields, ThingReset, useRealSize} from './MapThingFields';
import map from './MapView.module.css';
import RemoteStop from './RemoteStop';
import RadioBar from './RadioBar';
import styles from './MapLookSettings.module.css';
import {useMapPrefs} from './useMapPrefs';

// How the maps look, opened from the layers of the map: the style, the mower's and the docking station's icon, the colors
// and an aerial imagery source of your own. Saved like the other settings (on the mower when it keeps them, else here).

// what can come alive in the garden style, each off unless switched on
const LIFE: [keyof GardenLife, string][] = [
  ['sun', "Light and shadows by the sun's position"],
  ['growth', 'Lawn growing back, freshly cut where the mower drives'],
  ['edge', 'A mowing edge of stones'],
];

type Icon = {key: string; label: string; upright?: boolean; fit?: number; real?: object; draw: () => ReactNode};

const IconSwatch = ({icon, rotate}: {icon: Icon; rotate?: boolean}) => (
  <svg ref={calm} viewBox="-1.5 -1.5 3 3" className={styles.preview}>
    <g transform={rotate && !icon.upright ? 'rotate(-30)' : undefined}>
      {icon.fit ? (
        <g transform={`scale(1 ${icon.fit})`}>{icon.draw()}</g>
      ) : icon.real ? (
        <g transform="rotate(-90)">{icon.draw()}</g>
      ) : (
        icon.draw()
      )}
    </g>
  </svg>
);

function IconChoice({
  icons,
  value,
  onChange,
  rotate,
}: {
  icons: Icon[];
  value: string;
  onChange: (key: string) => void;
  rotate?: boolean;
}) {
  return (
    <div className={styles.icons}>
      {icons.map((icon) => (
        <button
          key={icon.key}
          className={[styles.icon, icon.key === value ? styles.iconOn : ''].join(' ')}
          onClick={() => onChange(icon.key)}
          title={tr(icon.label)}
        >
          <IconSwatch icon={icon} rotate={rotate} />
          <span>{tr(icon.label)}</span>
        </button>
      ))}
    </div>
  );
}

function SizeSlider({value, disabled, onChange}: {value: number; disabled?: boolean; onChange: (v: number) => void}) {
  return (
    <label className={styles.size}>
      {tr('Size')}
      <input type="range" min={0.5} max={3} step={0.1} value={value} disabled={disabled} onChange={(e) => onChange(+e.target.value)} />
      <span>{`${Math.round(value * 100)}\u202f%`}</span>
      {value !== 1 && (
        <button className={styles.linkButton} data-flat onClick={() => onChange(1)}>
          {tr('default')}
        </button>
      )}
    </label>
  );
}

// a bit of the map with both icons, as it's drawn with what's set
function Preview({icons, garden}: {icons: NonNullable<Settings['icons']>; garden: boolean}) {
  const real = useRealSize();
  return (
    // (on a low screen only its middle shows)
    <svg ref={calm} viewBox="0 0 330 96" preserveAspectRatio="xMidYMid slice" className={[styles.lawn, garden ? map.garden : ''].join(' ')}>
      {garden ? (
        [0, 1, 2, 3, 4, 5].map((i) => <rect key={i} y={i * 16} width={330} height={16} fill={i % 2 ? '#4a9a3f' : '#3f8a36'} />)
      ) : (
        <>
          <rect width={330} height={96} fill="var(--map-ground)" />
          <rect width={330} height={96} fill="var(--c-mow)" style={{opacity: 'var(--o-mow, var(--lawn-opacity))'}} />
        </>
      )}
      {[0, 1, 2, 3, 4].map((i) => (
        <path key={i} className={map.stripes} d={`M${i > 1 && i < 4 ? 118 : 14} ${14 + i * 17}H316`} />
      ))}
      <g transform={`translate(58 57) scale(${10 * (icons.dockSize ?? 1)})`}>{drawDock(dockIcon(icons.dock))}</g>
      <g transform={`translate(236 48) scale(${10 * (real.mower ? 1 : (icons.mowerSize ?? 1))})`}>{drawMower(mowerIcon(icons.mower))}</g>
    </svg>
  );
}

// a bit of the map in the colors of each world
function PaletteChoice({value, onChange}: {value: Palette; onChange: (palette: Palette) => void}) {
  return (
    <div className={styles.palettes} role="radiogroup" aria-label={tr('Colors and lines')}>
      {PALETTES.map(({key, label}) => {
        const [mow, nav, obstacle, plan, dock, mower] = (['mow', 'nav', 'obstacle', 'stripes', 'dock', 'mower'] as const).map((k) => thingOf(k, key));
        return (
          <button key={label} type="button" role="radio" aria-checked={value === key} onClick={() => onChange(key)}>
            <svg viewBox="0 0 104 62" aria-hidden="true">
              <rect x={4} y={38} width={24} height={12} fill={nav.value} fillOpacity={nav.opacity} stroke={nav.value} strokeWidth={1.5} />
              <path d="M24 6H88L99 22V56H24Z" fill={mow.value} fillOpacity={mow.opacity} stroke={mow.value} strokeWidth={1.6} />
              <path d="M29 14H86M29 22H92M29 30H52M29 38H52M29 46H94" stroke={plan.value} strokeWidth={1.5} strokeOpacity={0.85} />
              <rect x={58} y={27} width={22} height={13} rx={2} fill={obstacle.value} fillOpacity={obstacle.opacity} stroke={obstacle.value} strokeWidth={1.4} />
              <circle cx={11} cy={44} r={3.4} fill={dock.value} stroke="#fff" />
              <path d="M84 46L93 50L84 54L86 50Z" fill={mower.value} stroke="#fff" strokeWidth={0.7} />
            </svg>
            {tr(label)}
          </button>
        );
      })}
    </div>
  );
}

function RealSize({on, onChange}: {on: boolean; onChange: (on: boolean) => void}) {
  return (
    <div className={styles.segment}>
      <span>{tr('On the map')}</span>
      {[false, true].map((real) => (
        <button key={String(real)} className={on === real ? styles.segmentOn : undefined} aria-pressed={on === real} onClick={() => onChange(real)}>
          {tr(real ? 'Real size' : 'Same size at every zoom')}
        </button>
      ))}
    </div>
  );
}

// a line that opens what belongs to it
function Fold({icon, title, sub, open, onToggle, children}: {
  icon?: ReactNode;
  title: string;
  sub: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className={styles.fold}>
      <button className={styles.foldHead} data-flat="row" aria-expanded={open} onClick={onToggle}>
        {icon}
        <span>
          <b>{title}</b>
          <small>{sub}</small>
        </span>
        <ChevronIcon size={18} />
      </button>
      {open && <div className={styles.foldBody}>{children}</div>}
    </div>
  );
}

// onDecorate: the map editor's decorating, offered in the garden style
export function MapLookSettings({onDecorate}: {onDecorate?: () => void}) {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  // one line open in each part
  const [icon, setIconOpen] = useState<'mower' | 'dock' | null>(null);
  const [group, setGroup] = useState<GroupKey | null>(null);
  const [thing, setThing] = useState<ThingKey | null>(null);
  const {planStyle} = useMapPrefs().ticked;
  const [imagery, setImageryOpen] = useState<'own' | 'esri' | null>(null);
  const icons = settings.icons ?? {};
  const real = useRealSize();
  const imageryUrl = settings.imagery?.url;
  const garden = settings.mapStyle === 'garden';

  // always start from the latest saved state, two quick changes shouldn't overwrite each other
  const setImagery = (field: 'url' | 'attribution' | 'esriKey', value: string) => {
    const cur = settingsStore.snapshot();
    saveSettings({...cur, imagery: {...cur.imagery, [field]: value.trim() || undefined}});
  };
  const life = lifeOf(settings.garden);
  const setLife = (part: keyof GardenLife, on: boolean) => {
    const cur = settingsStore.snapshot();
    saveSettings({...cur, garden: {...cur.garden, [part]: on}});
  };
  const setIcon = (field: 'mower' | 'dock' | 'mowerSize' | 'dockSize' | 'mowerRealSize' | 'dockRealSize', value: string | number | boolean) => {
    const cur = settingsStore.snapshot();
    saveSettings({...cur, icons: {...cur.icons, [field]: value}});
  };
  const [mower, dock] = [mowerIcon(icons.mower), dockIcon(icons.dock)];

  return (
    <>
      <section className={styles.section}>
        <h3>{tr('Style')}</h3>
        <StyleChoice garden={garden} onChange={(on) => saveSettings({...settingsStore.snapshot(), mapStyle: on ? 'garden' : undefined})} />
        <p className={styles.dim}>
          {tr(garden ? 'Lawn with mowing stripes, paths as gravel, and obstacles as images.' : '"Garden" draws the map as a top-down image.')}
        </p>
        {garden && <LifeChecks life={life} onChange={setLife} />}
        {drawsPictures(settings) && onDecorate && (
          <button className={[styles.pillButton, styles.decorate].join(' ')} onClick={onDecorate}>
            <LookSwatch look="gnome" size={18} />
            {tr('Decorate')}
          </button>
        )}
      </section>

      <section className={styles.section}>
        <h3>{tr('Icons')}</h3>
        <div>
          <Fold
            icon={<IconSwatch icon={mower} rotate />}
            title={tr('Mower')}
            sub={tr(mower.label)}
            open={icon === 'mower'}
            onToggle={() => setIconOpen(icon === 'mower' ? null : 'mower')}
          >
            <IconChoice icons={MOWER_ICONS} value={mower.key} onChange={(k) => setIcon('mower', k)} rotate />
            {!real.mower && (
              <>
                <RealSize on={!!icons.mowerRealSize} onChange={(on) => setIcon('mowerRealSize', on)} />
                <SizeSlider value={icons.mowerSize ?? 1} onChange={(v) => setIcon('mowerSize', v)} />
              </>
            )}
          </Fold>
          <Fold
            icon={<IconSwatch icon={dock} />}
            title={tr('Dock')}
            sub={tr(dock.label)}
            open={icon === 'dock'}
            onToggle={() => setIconOpen(icon === 'dock' ? null : 'dock')}
          >
            <IconChoice icons={DOCK_ICONS} value={dock.key} onChange={(k) => setIcon('dock', k)} />
            <RealSize on={dockAtReal(icons)} onChange={(on) => setIcon('dockRealSize', on)} />
            <SizeSlider value={icons.dockSize ?? 1} disabled={real.dock} onChange={(v) => setIcon('dockSize', v)} />
          </Fold>
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h3>{tr('Colors and lines')}</h3>
          <button
            className={styles.pillButton}
            onClick={resetAll}
            disabled={!anyOwn(settings, planStyle)}
          >
            {tr('Reset all')}
          </button>
        </div>
        <PaletteChoice
          value={PALETTES.find((p) => p.key === settings.palette)?.key}
          onChange={(palette) => saveSettings({...settingsStore.snapshot(), palette})}
        />
        <div>
          {GROUPS.map((g) => {
            const things = THINGS.filter((t) => t.group === g.key);
            const open = group === g.key;
            return (
              <div key={g.key} className={styles.group}>
                <button className={styles.groupHead} data-flat="row" aria-expanded={open} onClick={() => setGroup(open ? null : g.key)}>
                  <span>{tr('colors' in g ? g.colors : g.label)}</span>
                  {!open && things.slice(0, 4).map((t) => <MapSample key={t.key} thing={t.key} small />)}
                  <ChevronIcon size={18} />
                </button>
                {open && garden && things.some(isPicture) && (
                  <p className={styles.dim}>
                    {tr(PICTURES)}
                  </p>
                )}
                {open &&
                  things.map((t) => (
                    <div key={t.key}>
                      <button
                        className={[styles.thing, garden && isPicture(t) ? styles.faint : ''].join(' ')}
                        data-flat="row"
                        aria-expanded={thing === t.key}
                        onClick={() => setThing(thing === t.key ? null : t.key)}
                      >
                        <span>{tr(t.label)}</span>
                        <MapSample thing={t.key} />
                        <ChevronIcon size={18} />
                      </button>
                      {thing === t.key && (
                        <div className={styles.thingBody}>
                          <ThingFields thing={t.key} />
                          <ThingReset thing={t.key} />
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            );
          })}
        </div>
      </section>

      <section className={styles.section}>
        <h3>{tr('Aerial imagery')}</h3>
        <p className={styles.dim}>{tr('Official aerial imagery is already built in for many countries.')}</p>
        <div>
          <Fold
            title={tr('Custom source')}
            sub={imageryUrl ? settings.imagery?.attribution || imageryUrl : tr('source: not set')}
            open={imagery === 'own'}
            onToggle={() => setImageryOpen(imagery === 'own' ? null : 'own')}
          >
            <p className={styles.dim}>
              {tr(
                'Official open orthophotos are built in where a country offers them for free: Germany (all states except Saarland), Austria, Switzerland, the Netherlands, Belgium, Luxembourg, France, Spain, Czechia, Finland and the USA. Anywhere else you can add a tile source you are allowed to use: an XYZ URL with {z}, {x} and {y}, or a WMS URL in EPSG:3857 with {bbox}. It shows up as an extra choice on the map, and you are responsible for its terms of use.',
                {z: '{z}', x: '{x}', y: '{y}', bbox: '{bbox}'},
              )}
            </p>
            {/* saved when leaving the field, not on every key */}
            <label className={styles.field}>
              {tr('Tile URL')}
              <input
                key={'url' + (imageryUrl ?? '')}
                defaultValue={imageryUrl ?? ''}
                placeholder="https://example.org/tiles/{z}/{x}/{y}.jpg"
                onBlur={(e) => setImagery('url', e.target.value)}
              />
            </label>
            {imageryUrl && !isTileUrl(imageryUrl) && (
              <span className={styles.error}>
                {tr('The URL must start with http(s) and contain {z}, {x} and {y}, or {bbox} for a WMS.', {z: '{z}', x: '{x}', y: '{y}', bbox: '{bbox}'})}
              </span>
            )}
            <label className={styles.field}>
              {tr('Attribution')}
              <input
                key={'attr' + (settings.imagery?.attribution ?? '')}
                defaultValue={settings.imagery?.attribution ?? ''}
                placeholder={tr('shown on the map, as the source requires')}
                onBlur={(e) => setImagery('attribution', e.target.value)}
              />
            </label>
          </Fold>
          <Fold
            title="Esri World Imagery"
            sub={tr(settings.imagery?.esriKey ? 'set' : 'no key set')}
            open={imagery === 'esri'}
            onToggle={() => setImageryOpen(imagery === 'esri' ? null : 'esri')}
          >
            <p className={styles.dim}>
              {tr(
                "Esri World Imagery covers the whole world, but only with an API key of your own from the ArcGIS Location Platform (free up to a monthly number of map tiles). It then shows up as a choice on the map, after the official orthophotos where there are any. The key is kept with the other settings on the mower, where every device in your home network and any web page opened on one of them can read it. So in the ArcGIS dashboard give it only the privilege Basemaps and limit it to the addresses you open this app at (HTTP referrer), for the Android app that's http://localhost.",
              )}
            </p>
            <label className={styles.field}>
              {tr('Esri API key')}
              <input
                key={'esri' + (settings.imagery?.esriKey ?? '')}
                type="password"
                autoComplete="off"
                spellCheck={false}
                defaultValue={settings.imagery?.esriKey ?? ''}
                placeholder="AAPT…"
                onBlur={(e) => setImagery('esriKey', e.target.value)}
              />
            </label>
          </Fold>
        </div>
      </section>
    </>
  );
}

export function StyleChoice({garden, onChange}: {garden: boolean; onChange: (garden: boolean) => void}) {
  return (
    <RadioBar
      label={tr('Style')}
      options={[
        {key: 'plain', label: tr('Plain')},
        {key: 'garden', label: tr('Garden')},
      ]}
      value={garden ? 'garden' : 'plain'}
      onChange={(k) => onChange(k === 'garden')}
    />
  );
}

export function LifeChecks({life, onChange}: {life: GardenLife; onChange: (part: keyof GardenLife, on: boolean) => void}) {
  return (
    <div className={styles.lifeChecks}>
      {LIFE.map(([part, label]) => (
        <label key={part}>
          <input type="checkbox" checked={life[part]} onChange={(e) => onChange(part, e.target.checked)} />
          {tr(label)}
        </label>
      ))}
    </div>
  );
}

// the map settings over the page: from the side on a wide screen, from the bottom on a phone. Escape, the cross or a
// tap next to it closes them
export function MapLookPanel({onClose, onDecorate}: {onClose: () => void; onDecorate?: () => void}) {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // a field typed into saves when it's left: left before the panel goes, its value would be lost with it
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // (events still bubble up to the map through react: it mustn't pan or zoom under the panel)
  const keep = (e: React.SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <div className={styles.backdrop} onClick={onClose} onPointerDown={keep} onWheel={keep} onTouchStart={keep}>
      <div className={styles.panel} role="dialog" aria-modal="true" aria-label={tr('Map settings')} onClick={keep}>
        <div className={styles.panelHead}>
          <h2>{tr('Map settings')}</h2>
          <button className={styles.close} onClick={onClose} aria-label={tr('Close')}>
            ✕
          </button>
        </div>
        <Preview icons={settings.icons ?? {}} garden={settings.mapStyle === 'garden'} />
        <div className={styles.panelBody}>
          <MapLookSettings onDecorate={onDecorate} />
        </div>
      </div>
      <RemoteStop />
    </div>,
    document.body,
  );
}
