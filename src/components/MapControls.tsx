import {imageryInfo, type CustomImagery, type ImagerySource} from '@/lib/imagery';
import {useMedia} from '@/hooks/useMedia';
import {fmt, tr} from '@/lib/i18n';
import type {ThingKey} from '@/lib/mapThings';
import {useRef, useState, type RefObject} from 'react';
import {CloseIcon, FitIcon, FollowIcon, LayersIcon, MagnetIcon, MinusIcon, MoveIcon, PlusIcon, PushPinIcon} from './icons';
import type {MapOffers} from '@/lib/mapThings';
import MapLayers, {type CoverageChoice, type RealMap} from './MapLayers';
import {MapLookPanel} from './MapLookSettings';
import SelectField from './SelectField';
import styles from './MapView.module.css';

// the buttons along the right edge of the map (the left one with the stop in the app, useToolsLeft), the layers with the
// coverage, the coverage's legend and the imagery bar
export default function MapControls({
  onZoom,
  sources,
  source,
  imagerySettings,
  onSource,
  align,
  frame,
  offers,
  switchedOff,
  real,
  boxed,
  layersOpen,
  onLayersOpen,
  thing,
  onThing,
  here,
  onHere,
  reset,
  follow,
  pin,
  snap,
  decorate,
  coverage,
}: {
  // factor < 1 zooms in
  onZoom: (factor: number) => void;
  sources: ImagerySource[];
  source: ImagerySource | null;
  imagerySettings: CustomImagery | undefined;
  onSource: (s: ImagerySource | null) => void;
  // moving the aerial imagery by hand until it lines up with the map: the shift while it's being set, else null
  align?: {shift: [number, number] | null; onStart: () => void; onChange: (shift: [number, number]) => void; onDone: () => void};
  frame: RefObject<HTMLElement | null>;
  offers: MapOffers;
  // something in the layers is switched off that's on at first
  switchedOff: boolean;
  real?: RealMap;
  // the layers stay on the map on a phone too
  boxed?: boolean;
  layersOpen: boolean;
  onLayersOpen: (open: boolean) => void;
  // the one of the layers being set
  thing: ThingKey | null;
  onThing: (thing: ThingKey | null) => void;
  // what's where the map was tapped
  here: ThingKey[] | null;
  onHere: (here: ThingKey[] | null) => void;
  // where gps or wifi were good or bad: its legend at the top, picked in the layers
  coverage?: CoverageChoice;
  // shown when zoomed or panned, follow: the view follows the mower
  reset: {follow: boolean; onReset: () => void} | null;
  // only while the view can follow the mower
  follow?: {on: boolean; onToggle: () => void};
  // the map editor on a phone: the map stays at the top while the settings under it scroll
  pin?: {on: boolean; onToggle: () => void};
  // the map editor: points snap onto other areas' corners and edges
  snap?: {on: boolean; onToggle: () => void};
  // the map editor: decorating, started from the map's settings
  decorate?: () => void;
}) {
  // the icons, colors and aerial imagery of the maps, over the page
  const [lookOpen, setLookOpen] = useState(false);
  // done with the arrows: the button that opened them gets the focus back
  const refocusAlign = useRef(false);
  const layersButton = useRef<HTMLButtonElement>(null);
  const upright = useMedia('(max-width: 899px) and (orientation: portrait)');
  // the coverage shown on the map: its legend at the top, picked in the layers
  const coverShown = coverage && coverage.value !== 'off' ? coverage : null;
  const tool = (on: boolean) => (on ? undefined : styles.off);
  return (
    <>
      {/* what the coverage shows and how to switch it off again, at the top of the map while it's on */}
      {coverShown && (
        <div className={styles.coverSwitchWrap} data-cover-switch>
          <div className={styles.coverChip}>
            <b>{coverShown.value === 'gps' ? tr('GPS accuracy') : tr('Wi-Fi signal')}</b>
            <button onClick={() => coverShown.onChange('off')} aria-label={tr('Hide the coverage')}>
              <CloseIcon size={16} />
            </button>
            {coverShown.none ? (
              <span className={styles.coverLegend}>{tr('Nothing saved yet, the squares fill up as the mower drives')}</span>
            ) : (
              <span className={styles.coverLegend} title={tr('Paler: little data there. Tap a square for its numbers.')}>
                <i className={styles.good} /> {coverShown.value === 'gps' ? '≤ 5 cm' : tr('strong')}
                <i className={styles.ok} /> {tr(coverShown.value === 'gps' ? 'at times worse' : 'medium')}
                <i className={styles.bad} /> {tr(coverShown.value === 'gps' ? 'often worse' : 'weak')}
              </span>
            )}
          </div>
          {coverShown.paused && <span className={styles.coverPaused}>{tr('Editing is off while the coverage is shown')}</span>}
        </div>
      )}
      {/* along the edge only what's used while looking: zoom, the layers, follow, the whole map; the editor adds snapping
          and keeping the map at the top. the rest is in the layers */}
      <div className={styles.zoomButtons} data-map-tools>
        <div className={styles.zoomPair}>
          <button onClick={() => onZoom(1 / 1.5)} aria-label={tr('Zoom in')} title={tr('Zoom in (or mouse wheel / pinch)')}>
            <PlusIcon />
          </button>
          <button onClick={() => onZoom(1.5)} aria-label={tr('Zoom out')} title={tr('Zoom out')}>
            <MinusIcon />
          </button>
        </div>
        <button
          ref={layersButton}
          className={[layersOpen ? styles.toolOpen : '', switchedOff ? styles.partly : ''].filter(Boolean).join(' ') || undefined}
          onClick={() => onLayersOpen(!layersOpen)}
          aria-label={tr('Layers')}
          aria-expanded={layersOpen}
          title={tr('What the map shows: grid, aerial imagery, coverage, obstacles, track and more')}
        >
          <LayersIcon />
        </button>
        {follow && (
          <button
            className={tool(follow.on)}
            onClick={follow.onToggle}
            aria-label={tr('Follow the mower')}
            aria-pressed={follow.on}
            title={follow.on ? tr('Following the mower, tap to move the map freely') : tr('Follow the mower again')}
          >
            <FollowIcon />
          </button>
        )}
        {reset && (
          <button onClick={reset.onReset} aria-label={tr('Reset zoom')} title={reset.follow ? tr('Back to the default zoom') : tr('Fit the whole map')}>
            <FitIcon />
          </button>
        )}
        {snap && (
          <button
            className={tool(snap.on)}
            onClick={snap.onToggle}
            aria-label={tr('Snap')}
            aria-pressed={snap.on}
            title={snap.on ? tr('Points snap onto the corners and edges of other areas (hold Alt to place one freely), tap to turn it off') : tr('Let points snap onto the corners and edges of other areas')}
          >
            <MagnetIcon />
          </button>
        )}
        {pin && (
          <button
            className={[styles.pin, tool(pin.on)].filter(Boolean).join(' ')}
            onClick={pin.onToggle}
            aria-label={tr('Pin the map')}
            aria-pressed={pin.on}
            title={pin.on ? tr('The map stays at the top, tap to let it scroll away') : tr('Keep the map at the top while scrolling')}
          >
            <PushPinIcon />
          </button>
        )}
      </div>
      {lookOpen && (
        <MapLookPanel
          onClose={() => setLookOpen(false)}
          onDecorate={
            decorate &&
            (() => {
              setLookOpen(false);
              decorate();
            })
          }
        />
      )}
      {layersOpen && (
        <MapLayers
          offers={offers}
          real={real}
          sources={sources}
          coverage={coverage}
          onSource={onSource}
          frame={frame}
          sheet={upright && !boxed}
          thing={thing}
          onThing={onThing}
          here={here}
          onHere={onHere}
          onClose={() => {
            onLayersOpen(false);
            layersButton.current?.focus({preventScroll: true});
          }}
          onSettings={() => {
            onLayersOpen(false);
            setLookOpen(true);
          }}
        />
      )}
      {source && !align?.shift && (
        <div className={styles.imageryBar}>
          {sources.length > 1 && (
            <SelectField title={tr('Aerial imagery')} value={source} onChange={(e) => onSource(e.target.value as ImagerySource)}>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {tr(imageryInfo(s, imagerySettings).label)}
                </option>
              ))}
            </SelectField>
          )}
          {/* moving the imagery by hand opens from its own button, the list only picks the source */}
          {align && (
            <button
              ref={(b) => {
                if (b && refocusAlign.current) {
                  refocusAlign.current = false;
                  b.focus();
                }
              }}
              className={styles.alignOpen}
              onClick={align.onStart}
              aria-label={tr('Align…')}
              title={tr('Align…')}
            >
              <MoveIcon size={14} />
            </button>
          )}
          <span>© {imageryInfo(source, imagerySettings).attribution}</span>
        </div>
      )}
      {source && align?.shift && (
        <AlignBar
          shift={align.shift}
          attribution={imageryInfo(source, imagerySettings).attribution}
          onChange={align.onChange}
          onDone={() => {
            refocusAlign.current = true;
            align.onDone();
          }}
        />
      )}
    </>
  );
}

// the aerial imagery moved in steps of 10 cm or 1 m until it lines up with the map, kept for its source on every
// device, with its credits still on the map
function AlignBar({
  shift,
  attribution,
  onChange,
  onDone,
}: {
  shift: [number, number];
  attribution: string;
  onChange: (shift: [number, number]) => void;
  onDone: () => void;
}) {
  const [step, setStep] = useState(0.1);
  const [dx, dy] = shift;
  const move = (x: number, y: number) => onChange([Math.round((dx + x * step) * 100) / 100, Math.round((dy + y * step) * 100) / 100]);
  const stepLabel = step < 1 ? '10 cm' : '1 m';
  const parts = [
    ...(dx ? [tr(dx > 0 ? '{m} m east' : '{m} m west', {m: fmt(Math.abs(dx), 1)})] : []),
    ...(dy ? [tr(dy > 0 ? '{m} m north' : '{m} m south', {m: fmt(Math.abs(dy), 1)})] : []),
  ];
  return (
    <div className={styles.alignBar} data-align-bar>
      <span>{parts.length ? tr('Imagery moved {what}', {what: parts.join(', ')}) : tr('Imagery not moved')}</span>
      <div>
        <button onClick={() => move(-1, 0)} aria-label={tr('west')} autoFocus>
          ←
        </button>
        <button onClick={() => move(0, 1)} aria-label={tr('north')}>
          ↑
        </button>
        <button onClick={() => move(0, -1)} aria-label={tr('south')}>
          ↓
        </button>
        <button onClick={() => move(1, 0)} aria-label={tr('east')}>
          →
        </button>
        <button onClick={() => setStep(step < 1 ? 1 : 0.1)} title={tr('Step')} aria-label={tr('Step: {step}', {step: stepLabel})}>
          {stepLabel}
        </button>
        <button onClick={() => onChange([0, 0])} disabled={!dx && !dy}>
          {tr('Reset')}
        </button>
        <button className={styles.alignDone} onClick={onDone}>
          {tr('Finish')}
        </button>
      </div>
      <span className={styles.alignCredit}>© {attribution}</span>
    </div>
  );
}
