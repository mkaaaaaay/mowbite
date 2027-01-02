'use client';

import {stillPreferred} from '@/lib/eggs';
import {tr} from '@/lib/i18n';
import type {ImagerySource} from '@/lib/imagery';
import {GROUPS, isPicture, layersWith, offersLayer, PICTURES, thingOf, thingOn, thingsFor, VIEWS, type Coverage, type GroupKey, type Layer, type MapOffers, type ThingKey} from '@/lib/mapThings';
import Link from 'next/link';
import {useEffect, useLayoutEffect, useRef, useState, type RefObject} from 'react';
import {createPortal} from 'react-dom';
import {BackIcon, ChevronIcon, CloseIcon} from './icons';
import styles from './MapLayers.module.css';
import {MapSample} from './MapSample';
import {ThingFields, ThingReset} from './MapThingFields';
import RadioBar from './RadioBar';
import {showsView, useGardenStyle, useMapPrefs} from './useMapPrefs';

// where gps or wifi were good or bad, one of them at a time, when MowBite's container keeps the gps log
export interface CoverageChoice {
  // false: no signal in the log
  wifi: boolean;
  // nothing kept yet to show
  none?: boolean;
  value: Coverage;
  // the map can be edited, but not while the coverage is shown
  paused?: boolean;
  onChange: (c: Coverage) => void;
}

// the dashboard's map drawn realistic
export interface RealMap {
  on: boolean;
  // on, and the device can draw it
  drawn?: boolean;
  onChange: (on: boolean) => void;
  // the footer leads to decorating in the map editor
  decorateLink?: boolean;
}

const COVER_CHOICES: Coverage[] = ['off', 'wifi', 'gps'];
const COVER_TITLES: Record<Coverage, string> = {
  wifi: 'Wi-Fi signal where the mower drove',
  off: 'No coverage on the map',
  gps: 'GPS accuracy where the mower drove',
};

interface Row {
  key: string;
  // it has a look of its own to set
  thing?: ThingKey;
  label: string;
  on: boolean;
  // the layer it's only there with is off: what's ticked stays ticked
  waits: boolean;
  shown: boolean;
  // without it nothing to switch, it goes with another one
  toggle?: () => void;
}

// What the map shows, in groups, one open at a time. On the map beside its buttons, sheet: on a phone from below under
// the map, which goes to the top of the page meanwhile and back when the sheet is closed. The stop in the app lies over
// the sheet's last row, nothing else is there at the right. A tap on what one looks like opens how it's drawn in its place
export default function MapLayers({offers, real, sources, coverage, onSource, frame, sheet, shown, thing, onThing, here, onHere, onClose, onSettings}: {
  offers: MapOffers;
  real?: RealMap;
  sources: ImagerySource[];
  coverage?: CoverageChoice;
  onSource: (s: ImagerySource | null) => void;
  // the map's frame
  frame: RefObject<HTMLElement | null>;
  sheet: boolean;
  // in a drawing of the guide: the group open in it
  shown?: GroupKey | null;
  // the one being set
  thing: ThingKey | null;
  onThing: (thing: ThingKey | null) => void;
  // what's where the map was tapped, listed in place of the groups
  here: ThingKey[] | null;
  onHere: (here: ThingKey[] | null) => void;
  onClose: () => void;
  onSettings: () => void;
}) {
  const garden = useGardenStyle();
  const prefs = useMapPrefs(real?.drawn);
  const {ticked, groupsOff, toggleGrid, toggleLayer, setGroup, setView} = prefs;
  const things = thingsFor(offers);
  const view = VIEWS.find((v) => showsView(prefs, v, (l) => offersLayer(offers, l)));
  const [opened, setOpen] = useState<GroupKey | null>(null);
  const open = shown === undefined ? opened : shown;
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // the focus goes along, back from a thing it's where that was opened
  const last = useRef({thing, here});
  useEffect(() => {
    const was = last.current;
    last.current = {thing, here};
    if (was.thing === thing && was.here === here) return;
    const at = was.thing && !thing && was.here === here ? `[data-thing='${was.thing}']` : '[data-back]';
    (boxRef.current?.querySelector<HTMLElement>(at) ?? boxRef.current)?.focus({preventScroll: true});
  }, [thing, here]);
  const back = () => {
    // (a thing tapped on the map: its group wasn't open)
    if (thing && !here) setOpen(thingOf(thing).group);
    if (thing) onThing(null);
    else onHere(null);
  };
  // an opened group goes to the top of the list, there again after a thing in it was set
  useEffect(() => {
    const list = listRef.current;
    const at = list?.querySelector<HTMLElement>('[data-open]');
    if (list && at) list.scrollTo({top: at.offsetTop, behavior: stillPreferred() ? 'instant' : 'smooth'});
  }, [open, thing]);

  useLayoutEffect(() => {
    const [box, map] = [boxRef.current, frame.current];
    if (!box || !map || !sheet) return;
    const roll = (top: number) => window.scrollTo({top, behavior: stillPreferred() ? 'instant' : 'smooth'});
    // (the editor's map stays drawn behind other pages, see MapKeeper)
    box.hidden = false;
    const size = new ResizeObserver(() => box.style.setProperty('--map-height', `${map.offsetHeight}px`));
    size.observe(map);
    box.style.setProperty('--map-height', `${map.offsetHeight}px`);
    const from = window.scrollY;
    const {top} = map.getBoundingClientRect();
    const margin = parseFloat(getComputedStyle(map).scrollMarginTop) || 0;
    const to = top >= 0 && top <= margin ? from : Math.max(0, from + top - margin);
    if (to !== from) roll(to);
    box.focus({preventScroll: true});
    return () => {
      size.disconnect();
      box.hidden = true;
      const y = window.scrollY;
      // back to where the page was, unless it was scrolled elsewhere meanwhile. another page opened now isn't rolled
      queueMicrotask(() => {
        if (y < Math.min(from, to) - 4 || y > Math.max(from, to) + 4) return;
        if (map.getClientRects().length) {
          roll(from);
          return;
        }
        const top = window.scrollY === y ? from : window.scrollY;
        const jump = () => window.scrollTo({top, behavior: 'instant'});
        jump();
        // (still rolling, the browser moves it a little further once more)
        requestAnimationFrame(jump);
      });
    };
  }, [sheet, frame]);

  const waiting = layersWith(ticked.hidden);
  const rowOf = (key: ThingKey) => {
    const {label, layer} = thingOf(key);
    const toggle = layer ? () => toggleLayer(layer as Layer) : key === 'grid' ? toggleGrid : undefined;
    const on = thingOn(key, ticked);
    const waits = !!layer && waiting.includes(layer as Layer);
    return {key, thing: key, label, on, waits, shown: on && !waits, toggle};
  };
  const rowsOf = (group: GroupKey): Row[] => {
    const rows: Row[] = things.filter((t) => t.group === group && ('layer' in t || 'with' in t || t.key === 'grid')).map((t) => rowOf(t.key));
    if (group === 'ground' && sources.length) {
      const last = ticked.lastImagery;
      rows.push({
        key: 'imagery',
        label: 'Aerial imagery',
        on: !!ticked.imagery,
        waits: false,
        shown: !!ticked.imagery,
        toggle: () => onSource(ticked.imagery ? null : last && sources.includes(last) ? last : sources[0]),
      });
    }
    return rows;
  };
  // what's picked, also while its group is off
  const cover = coverage && (groupsOff.has('ground') ? ticked.coverage : coverage.value);

  const group = ({key, label}: (typeof GROUPS)[number]) => {
    const rows = rowsOf(key);
    if (!rows.length) return null;
    const allowed = !groupsOff.has(key);
    const some = rows.some((r) => r.toggle && r.shown) || (key === 'ground' && !!cover && cover !== 'off');
    const on = allowed && some;
    const toggle = () => {
      setGroup(key, !on);
      // nothing in it to bring back: its first one
      if (!on && !some) rows.find((r) => r.toggle)?.toggle?.();
      if (!on && key === 'ground' && cover && cover !== 'off') coverage?.onChange(cover);
    };
    const isOpen = open === key;
    return (
      <div key={key} className={styles.group} data-open={isOpen || undefined}>
        <div className={[styles.head, on ? '' : styles.off].join(' ')}>
          <label>
            <input type="checkbox" checked={on} onChange={toggle} aria-label={tr(label)} />
          </label>
          <button data-flat="row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}>
            <span>{tr(label)}</span>
            {on && !isOpen && rows.map((r) => r.shown && r.thing && <MapSample key={r.key} thing={r.thing} small />)}
            <ChevronIcon size={18} />
          </button>
        </div>
        {isOpen && (
          <div role="group" aria-label={tr(label)}>
            {rows.map((r) => (
              <div key={r.key} className={[styles.row, allowed && r.shown ? '' : styles.off].join(' ')}>
                {r.toggle ? (
                  <label>
                    <input type="checkbox" checked={r.on} disabled={!allowed || r.waits} onChange={r.toggle} />
                    {tr(r.label)}
                  </label>
                ) : (
                  <span>{tr(r.label)}</span>
                )}
                {r.thing && (
                  <button data-flat aria-label={tr(r.label)} data-thing={r.key} onClick={() => onThing(r.thing!)}>
                    <MapSample thing={r.thing} />
                  </button>
                )}
              </div>
            ))}
            {key === 'ground' && coverage && (
              <div className={[styles.row, styles.cover, allowed ? '' : styles.off].join(' ')}>
                <span title={tr('How good GPS or Wi-Fi was where the mower drove')}>{tr('Coverage')}</span>
                <RadioBar
                  label={tr('Coverage')}
                  options={COVER_CHOICES.map((c) => ({
                    key: c,
                    label: c === 'gps' ? 'GPS' : tr(c === 'wifi' ? 'Wi-Fi' : 'Off'),
                    title: tr(COVER_TITLES[c]),
                    disabled: !allowed || (c === 'wifi' && !coverage.wifi),
                  }))}
                  value={cover}
                  onChange={coverage.onChange}
                />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // (events still bubble up to the map through react: it mustn't pan or zoom under the sheet)
  const keep = (e: React.SyntheticEvent) => e.stopPropagation();
  const box = (
    <div
      ref={boxRef}
      className={sheet ? styles.sheet : styles.box}
      role="group"
      aria-label={tr('Layers')}
      tabIndex={-1}
      data-map-layers={sheet ? 'sheet' : 'box'}
      data-no-swipe
      onClick={keep}
      onPointerDown={keep}
      onWheel={keep}
      onTouchStart={keep}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        if (thing || here) back();
        else onClose();
      }}
    >
      <div className={styles.title}>
        {thing || here ? (
          <>
            <button data-flat data-back onClick={back} aria-label={tr('Back')}>
              <BackIcon size={18} />
            </button>
            {thing && <MapSample thing={thing} />}
            <b>{tr(thing ? thingOf(thing).label : 'Here on the map')}</b>
          </>
        ) : (
          <div className={styles.views}>
            {VIEWS.map((v) => (
              <button key={v.key} aria-pressed={v === view} onClick={() => setView(v)}>
                {tr(v.label)}
              </button>
            ))}
          </div>
        )}
        <button data-flat onClick={onClose} aria-label={tr('Close')}>
          <CloseIcon size={18} />
        </button>
      </div>
      {thing ? (
        <div className={[styles.list, styles.fields].join(' ')}>
          {garden && isPicture(thingOf(thing)) && <p className={styles.note}>{tr(PICTURES)}</p>}
          <ThingFields thing={thing} />
        </div>
      ) : here ? (
        <div className={styles.list}>
          {here.map(rowOf).map((r) => (
            <div key={r.key} className={styles.group}>
              <div className={[styles.head, styles.found, r.shown ? '' : styles.off].join(' ')}>
                <label>{r.toggle && <input type="checkbox" checked={r.on} disabled={r.waits} onChange={r.toggle} aria-label={tr(r.label)} />}</label>
                <button data-flat="row" data-thing={r.key} onClick={() => onThing(r.key)}>
                  <span>{tr(r.label)}</span>
                  <MapSample thing={r.key} />
                  <ChevronIcon size={18} />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div ref={listRef} className={styles.list}>
          {real && (
            <div className={[styles.row, styles.real, real.on ? '' : styles.off].join(' ')}>
              <label>
                <input type="checkbox" checked={real.on} onChange={(e) => real.onChange(e.target.checked)} />
                {tr('Realistic map')}
              </label>
            </div>
          )}
          {GROUPS.map(group)}
        </div>
      )}
      <div className={[styles.foot, thing ? styles.plain : ''].join(' ')}>
        {thing ? <ThingReset thing={thing} /> : <button className={styles.settings} onClick={onSettings}>{tr('Map settings')}</button>}
        {!thing && real?.on && real.decorateLink && (
          <Link className={styles.settings} href="/map?decorate=1">
            {tr('Decorate')}
          </Link>
        )}
      </div>
    </div>
  );
  return sheet ? createPortal(box, document.body) : box;
}
