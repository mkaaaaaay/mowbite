import SelectField from '@/components/SelectField';
import {areaLook, facing, LookPicker, LookSwatch, placeThing, type Look} from '@/components/gardenLook';
import {PICTURES} from '@/components/gardenPictures';
import {BackIcon, MagnetIcon, MergeIcon, ScissorsIcon, SimplifyIcon, SubtractIcon, TrashIcon} from '@/components/icons';
import InfoTip from '@/components/InfoTip';
import {polygonArea} from '@/lib/geometry';
import {fmt, tr} from '@/lib/i18n';
import {numParam, useMowerParams} from '@/hooks/useMowerParams';
import {useAreaProperties} from '@/lib/areaProps';
import {useBladeHeight, useOsApi} from '@/lib/mowerOs';
import {HEIGHT_AT_ONCE_API, OBSTACLE_EDGE_API} from '@/lib/openmower';
import {paramName} from '@/lib/mowerParams';
import {realInsides, slic3rPlans, useMowerBody, usePlannerSettings} from '@/lib/mowerBody';
import {settingsStore} from '@/lib/settings';
import {useMemo, useState, useSyncExternalStore} from 'react';
import {activeObstacle, AREA_TYPES, drawnEdge, edgeChoice, obstacleLost, withEdge, type Area, type AreaProperties, type UpdateArea} from './editing';
import {OwnValue} from './OwnValue';
import PictureRows, {keepLook} from './PictureRows';
import styles from './page.module.css';

// name, type and active switch of the selected area, the way back to all of them. areas: the map's as edited
export default function AreaCard({
  area,
  areas,
  remember,
  update,
  onBack,
}: {
  area: Area;
  areas: Area[];
  remember: () => void;
  update: UpdateArea;
  // back to the list of all areas, the area let go
  onBack: () => void;
}) {
  const type = area.properties.type ?? 'draft';
  const supported = useAreaProperties();
  // how far the body keeps off it, with a planner that checks the mower's body (obstacle_margin): for an obstacle, an
  // area not mowed or an inactive one. The mower keeps it as a property of the area it doesn't know (not in
  // map.area_properties), the planner takes it once the map is saved
  const planner = usePlannerSettings();
  const keepOff = planner?.settings.obstacle_margin;
  const marginShown = !!keepOff && type !== 'decor' && (type === 'obstacle' || area.properties.active === false || area.properties.mowable === false);
  // what its drawn line is to a planner that checks the mower's body: its own value, else what the planner takes it for
  const api = useOsApi();
  const obstacles = api >= OBSTACLE_EDGE_API;
  const edgeShown = !!planner && !slic3rPlans(planner) && edgeChoice(area.properties, obstacles);
  const centre = drawnEdge(area.properties, planner?.drawn_edge_default) === 'centre';
  // its own cutting height, MowBite OS with a height it sets (empty: the one for all areas, 0 there is the platform's)
  const blade = useBladeHeight();
  const heightAtOnce = api >= HEIGHT_AT_ONCE_API;
  const params = useMowerParams();
  const heightShown =
    !!blade && type === 'mow' && area.properties.active !== false && area.properties.mowable !== false && supported.has('mow_height_mm');
  const allHeight = numParam(params, paramName('mow_height_mm'), true) || blade?.default_mm;
  const ownHeight = typeof area.properties.mow_height_mm === 'number' ? String(area.properties.mow_height_mm) : '';
  const marginCm = typeof area.properties.margin === 'number' ? String(Math.round(area.properties.margin * 1000) / 10) : '';
  const defaultCm = typeof keepOff?.value === 'number' ? String(Math.round(keepOff.value * 1000) / 10) : '';
  // in the garden map style the picture a way, an obstacle or decoration is drawn as, kept with the app's settings (not the map)
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  const pictured = settings.mapStyle === 'garden' && (type === 'obstacle' || type === 'decor' || type === 'nav');
  const picked = settings.looks?.[area.id];
  const shown = areaLook(area, settings.looks);
  const [picking, setPicking] = useState(false);
  // the change an active obstacle would get (another type, off), asked first: the mower would no longer keep out of it.
  // for this area only
  const [ask, setAsk] = useState<{id: string; patch: Partial<AreaProperties>} | null>(null);
  const asked = ask?.id === area.id ? ask.patch : null;
  // a drawn area made an obstacle without a value of its own: what its line stands for is asked once
  const [edgeAsk, setEdgeAsk] = useState<string | null>(null);
  const edgeAsked = edgeShown && type === 'obstacle' && edgeAsk === area.id && area.properties.drawn_edge === undefined;
  // the color picked for it, its swatch shows it
  const variant = PICTURES[shown]?.variants?.some((v) => v.key === settings.lookVariants?.[area.id]) ? settings.lookVariants?.[area.id] : undefined;
  // another picture starts with its own usual color, size and direction
  const setLook = (look: Look | undefined) => keepLook(area.id, {look: look ?? null, variant: null, size: null, turn: null, closed: null});
  // how big a picture standing in the area is drawn without a size of its own: by the area and its usual size
  const pic = PICTURES[shown];
  const sizable = pictured && !!pic?.thing && !pic.fill;
  // where the map places it: in the real edge once the mower's sizes are known (gardenThings)
  const body = useMowerBody();
  const inside = useMemo(() => (sizable && body ? realInsides(areas, body).get(area.id) : null) ?? area.outline, [sizable, body, areas, area]);
  const fitted = useMemo(() => (sizable && inside.length > 2 ? placeThing(shown, inside) : null), [sizable, shown, inside]);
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
  const autoDeg = faced ?? (fitted && pic.long ? -fitted.deg : 0);
  // what was typed for one of its own values as a number, the comma a point
  const typed = (text: string) => Number(text.replace(',', '.'));
  const setHeight = (text: string | null) => {
    if (text === null) return update({mow_height_mm: undefined});
    const v = typed(text);
    if (blade && Number.isFinite(v)) update({mow_height_mm: Math.min(blade.max_mm, Math.max(blade.min_mm, Math.round(v)))});
  };
  const setMargin = (text: string | null) => {
    if (text === null) return update({margin: undefined});
    const v = typed(text);
    if (Number.isFinite(v)) update({margin: Math.min(100, Math.max(0, v)) / 100});
  };
  return (
    <div className={styles.areaEditor}>
      <button className={styles.backButton} data-flat="row" onClick={onBack}>
        <BackIcon size={18} />
        {tr('All areas')}
      </button>
      <div className={styles.areaHead}>
        <input
          className={styles.nameInput}
          value={area.properties.name ?? ''}
          placeholder={tr('unnamed')}
          aria-label={tr('Name')}
          // one undo step per rename, not per keystroke
          onFocus={remember}
          onChange={(e) => update({name: e.target.value}, false)}
        />
        <SelectField
          title={tr('Area type')}
          className={styles.typeSelect}
          value={type}
          onChange={(e) => {
            if (obstacleLost(area, e.target.value)) return setAsk({id: area.id, patch: {type: e.target.value}});
            update(withEdge(area, {type: e.target.value}, obstacles));
            setEdgeAsk(e.target.value === 'obstacle' ? area.id : null);
          }}
        >
          {AREA_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {tr(t.label)}
            </option>
          ))}
        </SelectField>
      </div>
      {asked && (
        <div className={styles.warning}>
          <p>
            {asked.type
              ? tr("As another type it's no longer an obstacle: the mower plans over that place and mows there once the map is saved.")
              : tr("Turned off, it's no longer an obstacle: once the map is saved, the mower plans over that place and mows there.")}
          </p>
          <div className={styles.inlineRow}>
            <button
              className={[styles.pillButton, styles.danger].join(' ')}
              onClick={() => {
                setAsk(null);
                update(withEdge(area, asked, obstacles));
              }}
            >
              {asked.type ? tr('Change type') : tr('Turn off')}
            </button>
            <button className={styles.pillButton} onClick={() => setAsk(null)}>
              {tr('Keep the obstacle')}
            </button>
          </div>
        </div>
      )}
      {edgeAsked && (
        <div className={styles.warning} role="group" aria-label={tr('How close can the mower get?')} data-edge-ask>
          <b>{tr('How close can the mower get?')}</b>
          <p>
            {tr(
              "Mower center: the mower can extend a little past the line, as with a recorded obstacle. Hard edge: no part of the mower goes past the line. Choose this for a pond, flower bed, or wall.",
            )}
          </p>
          <div className={styles.inlineRow}>
            <button type="button" className={styles.pillButton} onClick={() => update({drawn_edge: 'centre'})}>
              {tr('Mower center')}
            </button>
            <button type="button" className={styles.pillButton} onClick={() => update({drawn_edge: 'hard'})}>
              {tr('Hard edge')}
            </button>
          </div>
        </div>
      )}
      <div className={styles.areaMeta}>
        <label className={styles.toggle}>
          <input
            type="checkbox"
            checked={area.properties.active !== false}
            onChange={() =>
              activeObstacle(area) ? setAsk({id: area.id, patch: {active: false}}) : update({active: area.properties.active === false})
            }
          />
          {tr('active')}
          <InfoTip>
            {type === 'obstacle'
              ? tr("Off: the mower ignores the obstacle and mows over the spot as if it weren't there.")
              : type === 'decor'
                ? tr('Off: drawn faded. The mower ignores decoration either way.')
                : tr('Ignored by the mower and not drivable. Careful: if the mower stands on an inactive area, it gets stuck.')}
          </InfoTip>
        </label>
        {type === 'mow' && area.properties.active !== false && supported.has('mowable') && (
          <label className={styles.toggle}>
            <input
              type="checkbox"
              checked={area.properties.mowable === false}
              onChange={() => update({mowable: area.properties.mowable === false ? undefined : false})}
            />
            {tr("don't mow")}
            <InfoTip>
              {tr('Not mowed, but the mower may drive across it (unlike inactive).')}
            </InfoTip>
          </label>
        )}
        {type === 'mow' && area.properties.active !== false && area.properties.mowable === false && supported.has('mow_around') && (
          <label className={styles.toggle}>
            <input
              type="checkbox"
              checked={area.properties.mow_around === true}
              onChange={() => update(withEdge(area, {mow_around: area.properties.mow_around ? undefined : true}, obstacles))}
            />
            {tr('mow around it')}
            <InfoTip>
              {tr(
                'The mowing areas it lies in end their lanes at its edge and go around it once. Otherwise the lanes go across it with the blade off. It stays drivable either way.',
              )}
            </InfoTip>
          </label>
        )}
        {heightShown && (
          <OwnValue
            key={`height-${area.id}`}
            label={tr('Cutting height')}
            name={tr('Own cutting height')}
            all={tr('As all areas')}
            own={tr('Here')}
            general={allHeight ? String(allHeight) : ''}
            value={ownHeight}
            unit="mm"
            range={tr('{min} to {max} mm', {min: blade!.min_mm, max: blade!.max_mm})}
            info={`${tr(
              heightAtOnce
                ? 'Applies in this area once the map is saved, also while the blade runs there, {min} to {max} mm.'
                : 'Applies from the blade start in this area on, {min} to {max} mm. It takes effect once the map is saved.',
              {min: blade!.min_mm, max: blade!.max_mm},
            )} ${tr('The cutting height for all areas is in the settings under Mow motor.')}`}
            onSet={setHeight}
          />
        )}
        {edgeShown && !edgeAsked && (
          <div className={[styles.ownValue, styles.ownValueApart].join(' ')} data-drawn-edge={centre ? 'centre' : 'hard'}>
            <span className={styles.ownLabel}>
              {tr('Drawn line')}
              <InfoTip>
                {type === 'obstacle'
                  ? tr(
                      "What the line you drew around the obstacle stands for. Hard edge: no part of the mower goes past it. Mower center: as with a recorded obstacle, the mower keeps its middle outside the line, its body may reach a little past it. It applies once the map is saved.",
                    )
                  : tr(
                      "What the line you drew stands for. Hard edge: no part of the mower goes past it, a strip along it stays unmowed. Mower center: the mower drives with its middle on the line and mows up to it, its body reaches past it. It applies once the map is saved.",
                    )}
              </InfoTip>
            </span>
            <div className={[styles.ownChoice, styles.ownChoiceEven].join(' ')} role="group" aria-label={tr('Drawn line')}>
              <button type="button" aria-pressed={!centre} onClick={() => update({drawn_edge: 'hard'})}>
                {tr('Hard edge')}
              </button>
              <button type="button" aria-pressed={centre} onClick={() => update({drawn_edge: 'centre'})}>
                {tr('Mower center')}
              </button>
            </div>
            <span className={styles.dim} data-edge-note>
              {!centre
                ? tr('No part of the mower goes past the line.')
                : type === 'obstacle'
                  ? tr('Like a recorded obstacle: the mower keeps its middle outside the line.')
                  : tr('Like a recorded area: the mower drives with its middle on the line.')}
            </span>
          </div>
        )}
        {marginShown && (
          <OwnValue
            key={`margin-${area.id}`}
            label={tr('Safety distance')}
            name={tr('Own safety distance')}
            all={tr('As all obstacles')}
            own={tr('Here')}
            general={defaultCm}
            value={marginCm}
            unit="cm"
            decimal
            info={`${tr('How far the mower keeps its body away from this one. It applies once the map is saved.')} ${tr('The distance for all obstacles is in Planner for all areas under Obstacles.')}`}
            onSet={setMargin}
          />
        )}
        <span className={styles.dim}>
          {area.properties.active === false && type !== 'decor'
            ? type === 'obstacle'
              ? tr('inactive: ignored, the mower mows there')
              : tr('inactive: not driven on and not mowed')
            : type === 'mow' && area.properties.mowable === false
              ? tr('driven on, but not mowed')
              : tr(AREA_TYPES.find((t) => t.value === type)?.hint ?? '')}
          {' · '}
          {fmt(polygonArea(area.outline), 1)} m²
        </span>
      </div>
      {pictured && (
        <div className={styles.lookRow}>
          <span className={styles.dim}>{tr('Picture on the map')}</span>
          <button className={styles.lookButton} onClick={() => setPicking(true)}>
            <LookSwatch look={shown} size={28} seed={area.id} variant={variant} />
            {tr(PICTURES[shown].label)}
            {!picked && <span className={styles.dim}>({tr('auto')})</span>}
          </button>
        </div>
      )}
      {pictured && <PictureRows id={area.id} look={shown} autoSize={autoSize} autoDeg={autoDeg} grounded={!!pic?.thing} />}
      {picking && (
        <LookPicker
          value={picked}
          auto={areaLook(area)}
          onPick={(look) => {
            setLook(look);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}

// what can be done with the shape of the selected area, deleting it last
export function AreaTools({
  unsettled,
  confirmDelete,
  onSplit,
  onMerge,
  onSubtract,
  onSnap,
  onSimplify,
  onDelete,
  onDeleteBlur,
}: {
  // how it came about isn't settled yet (FrameAsk): what mixes its outline with others or parts it waits
  unsettled: boolean;
  confirmDelete: boolean;
  onSplit: () => void;
  onMerge: () => void;
  onSubtract: () => void;
  onSnap: () => void;
  onSimplify: () => void;
  onDelete: () => void;
  onDeleteBlur: () => void;
}) {
  const tool = [styles.pillButton, styles.tool].join(' ');
  return (
    <section className={styles.areaTools}>
      <h2>
        {tr('Change the shape')}
        <InfoTip>
          <b>{tr('Split area')}:</b>{' '}
          {tr('Cuts the area in two along a line, or cuts a shape out of it. All parts keep their type and settings.')}
          <br />
          <b>{tr('Merge')}:</b> {tr('Joins this area with another one you tap. They need to overlap or touch.')}
          <br />
          <b>{tr('Subtract')}:</b>{' '}
          {tr('Cuts another area you tap out of this one, for example a path lying over the lawn. The other one stays as it is.')}
          <br />
          <b>{tr('Align')}:</b>{' '}
          {tr('Tap another area: the corners of this area that lie close to it move onto its edge, so the two meet without a gap. A mowing area stays as it is, unless both are.')}
          <br />
          <b>{tr('Reduce points')}:</b>{' '}
          {tr('Recorded outlines have a point every few cm. This removes the ones that barely change the shape, the slider sets how far the outline may move.')}
        </InfoTip>
      </h2>
      {unsettled && <p className={styles.dim}>{tr("You can't split, merge, subtract or align this area until you've answered how it was created.")}</p>}
      <div className={styles.toolbar}>
        <button className={tool} disabled={unsettled} onClick={onSplit}>
          <ScissorsIcon size={16} />
          {tr('Split area')}
        </button>
        <button className={tool} disabled={unsettled} onClick={onMerge}>
          <MergeIcon size={16} />
          {tr('Merge')}
        </button>
        <button className={tool} disabled={unsettled} onClick={onSubtract}>
          <SubtractIcon size={16} />
          {tr('Subtract')}
        </button>
        <button className={tool} disabled={unsettled} onClick={onSnap}>
          <MagnetIcon size={16} />
          {tr('Align')}
        </button>
        <button className={[tool, styles.toolWide].join(' ')} onClick={onSimplify}>
          <SimplifyIcon size={16} />
          {tr('Reduce points')}
        </button>
        <button className={[tool, styles.toolWide, styles.danger].join(' ')} onClick={onDelete} onBlur={onDeleteBlur}>
          <TrashIcon size={16} />
          {confirmDelete ? tr('Really delete?') : tr('Delete area')}
        </button>
      </div>
    </section>
  );
}
