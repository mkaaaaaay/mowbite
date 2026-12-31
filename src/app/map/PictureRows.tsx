import {areaLook, facing, LookPicker, LookSwatch, placeThing, type Look} from '@/components/gardenLook';
import {GROUND_KEYS, PICTURES} from '@/components/gardenPictures';
import {compass} from '@/lib/compass';
import {fmt, tr} from '@/lib/i18n';
import {realInsides, useMowerBody} from '@/lib/mowerBody';
import {saveSettings, settingsStore, type Settings} from '@/lib/settings';
import {useEffect, useMemo, useRef, useSyncExternalStore} from 'react';
import type {Area} from './editing';
import styles from './page.module.css';

// what's kept for an area's picture by its id: which one, its color, size, direction and the ground under it. null takes
// one back to auto, left out it stays
export function keepLook(
  id: string,
  to: {look?: string | null; variant?: string | null; size?: number | null; turn?: number | null; closed?: true | null; ground?: string | null},
) {
  const cur = settingsStore.snapshot();
  const put = <T,>(all: Record<string, T> | undefined, v: T | null | undefined) => {
    if (v === undefined) return all;
    const next = {...all};
    if (v === null) delete next[id];
    else next[id] = v;
    return Object.keys(next).length ? next : undefined;
  };
  saveSettings({
    ...cur,
    looks: put(cur.looks, to.look) ?? {},
    lookVariants: put(cur.lookVariants, to.variant),
    lookSizes: put(cur.lookSizes, to.size),
    lookTurns: put(cur.lookTurns, to.turn),
    lookClosed: put(cur.lookClosed, to.closed),
    lookGrounds: put(cur.lookGrounds, to.ground),
  });
}

// the color picked for an area's picture (look), none: its usual one (or one of its own by the area)
export function pickedVariant(settings: Settings, id: string, look: Look) {
  const kept = settings.lookVariants?.[id];
  return PICTURES[look]?.variants?.some((v) => v.key === kept) ? kept : undefined;
}

// which picture an area is drawn as. another one starts with its own usual color, size and direction
export function AreaLookPicker({area, onClose}: {area: Area; onClose: () => void}) {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  return (
    <LookPicker
      value={settings.looks?.[area.id]}
      auto={areaLook(area)}
      onPick={(look) => {
        keepLook(area.id, {look: look ?? null, variant: null, size: null, turn: null, closed: null});
        onClose();
      }}
      onClose={onClose}
    />
  );
}

// PictureRows for an area: how big and which way its picture is drawn by itself worked out from the area. areas: the
// map's as edited
export function AreaPictureRows({area, areas}: {area: Area; areas: Area[]}) {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  const look = areaLook(area, settings.looks);
  // how big a picture standing in the area is drawn without a size of its own: by the area and its usual size
  const pic = PICTURES[look];
  const sizable = !!pic?.thing && !pic.fill;
  // where the map places it: in the real edge once the mower's sizes are known (gardenThings)
  const body = useMowerBody();
  const inside = useMemo(() => (sizable && body ? realInsides(areas, body).get(area.id) : null) ?? area.outline, [sizable, body, areas, area]);
  const fitted = useMemo(() => (sizable && inside.length > 2 ? placeThing(look, inside) : null), [sizable, look, inside]);
  const autoSize = (() => {
    if (!fitted) return 1;
    const [lo, hi] = pic.size ?? [fitted.w, fitted.w];
    if (pic.over) return Math.min(Math.max(fitted.w, lo), hi);
    if (pic.many) return Math.min(Math.max((lo + Math.min(hi, fitted.w)) / 2, lo), hi);
    return Math.min(fitted.w, hi);
  })();
  // which way it lies by itself: along the area, a parasol towards the seats next to it or into the lawn like the map
  // draws it
  const faces = sizable && !pic.round && !!pic.turn;
  // the map's y points up, the drawing's down
  const faced = useMemo(
    () => (faces && area.outline.length > 2 ? facing(area, areas, settings.looks, (p) => ({x: p.x, y: -p.y})) : null),
    [faces, areas, area, settings.looks],
  );
  return <PictureRows id={area.id} look={look} autoSize={autoSize} autoDeg={faced ?? (fitted && pic.long ? -fitted.deg : 0)} grounded={!!pic?.thing} />;
}

// the rows under the map that change the picture of an area (id) drawn as look: its color, the ground under it, how big
// it is, a parasol open or folded up and which way it lies, each kept with the app's settings right away. autoSize: how
// big it's drawn without a size of its own (m across, a long one its length, bushes each), autoDeg: which way it lies by
// itself (degrees on the map drawing). grounded: it has a ground of its own. sized: a size stays written down, auto too
// (a pin: an older mower_map that drops pin still draws it that big)
export default function PictureRows({id, look, autoSize, autoDeg, grounded, sized}: {id: string; look: Look; autoSize: number; autoDeg: number; grounded: boolean; sized?: boolean}) {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  const keep = (to: Parameters<typeof keepLook>[1]) => keepLook(id, to);
  const pic = PICTURES[look];
  const variants = pic?.variants;
  const variant = pickedVariant(settings, id, look);
  const setVariant = (key: string | undefined) => keep({variant: key ?? null});
  // the ground under and round a picture standing in the area (what shows between a bed's plants too), none: its own
  const ground = grounded && GROUND_KEYS.includes(settings.lookGrounds?.[id] ?? '') ? settings.lookGrounds?.[id] : undefined;
  const setGround = (key: string | undefined) => keep({ground: key ?? null});
  // how big it's drawn, none: autoSize. the steps start about where it is and go from a good deal smaller to a good deal
  // bigger
  const sizable = !!pic?.thing && !pic.fill;
  const autoShown = Math.round(autoSize * 10) / 10;
  const ownSize = sizable ? settings.lookSizes?.[id] : undefined;
  const autoOn = !ownSize || (!!sized && ownSize === autoShown);
  const sizeFrom = Math.max(0.1, Math.round(Math.min(pic?.size?.[0] ?? autoSize, autoSize) * 4) / 10);
  const sizeTo = Math.min(30, Math.round(Math.max(pic?.size?.[1] ?? autoSize, autoSize) * 25) / 10);
  const setSize = (v: number | undefined) => keep({size: v ?? (sized ? autoShown : null)});
  // a step bigger or smaller from what it's drawn at, finer while it's small
  const stepSize = (dir: 1 | -1) => {
    const now = settingsStore.snapshot().lookSizes?.[id] ?? autoShown;
    const by = now < 2 ? 0.1 : now < 10 ? 0.5 : 1;
    setSize(Math.min(sizeTo, Math.max(sizeFrom, Math.round((now + dir * by) / by) * by)));
  };
  // which way it lies (degrees on the map, 0 east), a cantilever parasol which way it reaches. none: autoDeg. not for
  // what looks the same turned any way
  const turnable = sizable && !pic.round;
  const ownTurn = turnable ? settings.lookTurns?.[id] : undefined;
  const autoTurn = (Math.round((((autoDeg % 360) + 360) % 360) / 5) * 5) % 360;
  const setTurn = (v: number | undefined) => keep({turn: v ?? null});
  const stepTurn = (dir: 1 | -1) => setTurn((((settingsStore.snapshot().lookTurns?.[id] ?? autoTurn) + dir * 5) % 360 + 360) % 360);
  // a parasol open or folded up
  const folds = sizable && !!pic.folds;
  const closed = folds && settings.lookClosed?.[id] === true;
  return (
    <>
      {variants && (
        <div className={styles.lookRow}>
          <span className={[styles.dim, styles.variantLabel].join(' ')}>{tr('Color')}</span>
          <div className={styles.variantList} role="radiogroup" aria-label={tr('Color')}>
            <button
              role="radio"
              aria-checked={!variant}
              className={[styles.variantButton, styles.variantText, !variant ? styles.variantOn : ''].join(' ')}
              onClick={() => setVariant(undefined)}
            >
              {tr('auto')}
            </button>
            {variants.map((v) => (
              <button
                key={v.key}
                role="radio"
                aria-checked={variant === v.key}
                className={[styles.variantButton, variant === v.key ? styles.variantOn : ''].join(' ')}
                onClick={() => setVariant(v.key)}
                title={tr(v.label)}
                aria-label={tr(v.label)}
              >
                <LookSwatch look={look} size={30} seed={id} variant={v.key} />
              </button>
            ))}
          </div>
        </div>
      )}
      {grounded && (
        <div className={styles.lookRow}>
          <span className={[styles.dim, styles.variantLabel].join(' ')}>{tr('Ground under it')}</span>
          <div className={styles.variantList} role="radiogroup" aria-label={tr('Ground under it')}>
            <button
              role="radio"
              aria-checked={!ground}
              className={[styles.variantButton, styles.variantText, !ground ? styles.variantOn : ''].join(' ')}
              onClick={() => setGround(undefined)}
            >
              {tr('auto')}
            </button>
            {GROUND_KEYS.map((key) => (
              <button
                key={key}
                role="radio"
                aria-checked={ground === key}
                className={[styles.variantButton, ground === key ? styles.variantOn : ''].join(' ')}
                onClick={() => setGround(key)}
                title={tr(PICTURES[key].label)}
                aria-label={tr(PICTURES[key].label)}
              >
                <LookSwatch look={key} size={30} />
              </button>
            ))}
          </div>
        </div>
      )}
      {sizable && (
        <div className={styles.lookRow}>
          <span className={[styles.dim, styles.variantLabel].join(' ')}>{tr('Size')}</span>
          <div className={styles.variantList}>
            <button
              role="switch"
              aria-checked={autoOn}
              className={[styles.variantButton, styles.variantText, autoOn ? styles.variantOn : ''].join(' ')}
              onClick={() => setSize(undefined)}
            >
              {tr('auto')}
            </button>
            <Stepper label={tr('Size')} text={`${fmt(ownSize ?? autoShown, 1)} m`} dim={autoOn} onStep={stepSize} />
          </div>
        </div>
      )}
      {folds && (
        <div className={styles.lookRow}>
          <span className={[styles.dim, styles.variantLabel].join(' ')}>{tr('Canopy')}</span>
          <div className={styles.variantList} role="radiogroup" aria-label={tr('Canopy')}>
            {[false, true].map((shut) => (
              <button
                key={String(shut)}
                role="radio"
                aria-checked={closed === shut}
                className={[styles.variantButton, styles.variantText, closed === shut ? styles.variantOn : ''].join(' ')}
                onClick={() => keep({closed: shut ? true : null})}
              >
                {shut ? tr('Folded') : tr('Opened up')}
              </button>
            ))}
          </div>
        </div>
      )}
      {turnable && (
        <div className={styles.lookRow}>
          <span className={[styles.dim, styles.variantLabel].join(' ')}>{pic.turn ? tr('Direction') : tr('Rotation')}</span>
          <div className={styles.variantList}>
            <button
              role="switch"
              aria-checked={ownTurn === undefined}
              className={[styles.variantButton, styles.variantText, ownTurn === undefined ? styles.variantOn : ''].join(' ')}
              onClick={() => setTurn(undefined)}
            >
              {tr('auto')}
            </button>
            <Stepper
              label={pic.turn ? tr('Direction') : tr('Rotation')}
              // the way it faces, with the degrees: a tap moves it 5°
              text={pic.turn ? `${tr(compass(ownTurn ?? autoTurn))} · ${ownTurn ?? autoTurn}°` : `${ownTurn ?? autoTurn}°`}
              dim={ownTurn === undefined}
              onStep={stepTurn}
            />
          </div>
        </div>
      )}
    </>
  );
}

// a value set a step at a time with - and +, held down it goes on, faster and faster. no slider: a finger scrolling the
// card over one moved it. a tap steps once, a finger that scrolls on is no tap (the browser takes it over)
function Stepper({label, text, dim, onStep}: {label: string; text: string; dim: boolean; onStep: (dir: 1 | -1) => void}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  const button = (dir: 1 | -1) => (
    <button
      className={[styles.variantButton, styles.variantText, styles.stepButton].join(' ')}
      aria-label={dir > 0 ? tr('More') : tr('Less')}
      onPointerDown={() => {
        held.current = false;
        stop();
        let wait = 450;
        const again = () => {
          held.current = true;
          onStep(dir);
          wait = Math.max(60, wait * 0.75);
          timer.current = setTimeout(again, wait);
        };
        timer.current = setTimeout(again, wait);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onClick={() => {
        if (!held.current) onStep(dir);
        held.current = false;
      }}
    >
      {dir > 0 ? '+' : '−'}
    </button>
  );
  return (
    <div className={styles.stepper} role="group" aria-label={label}>
      {button(-1)}
      <span className={[styles.sizeValue, dim ? styles.dim : ''].join(' ')} aria-live="polite">
        {text}
      </span>
      {button(1)}
    </div>
  );
}
