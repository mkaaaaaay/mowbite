import Segments from '@/components/Segments';
import Switch, {SwitchLine} from '@/components/Switch';
import {useSensorInfos} from '@/hooks/useMowerSensors';
import {DASH_FACTS, notAtModel, tempItems} from '@/lib/dashboard';
import {tr} from '@/lib/i18n';
import {listWith, onDash, saveDashboard, showOnDash, type Settings} from '@/lib/settings';
import {picked3d, PARTS_3D, type ViewKey} from '@/lib/mower3d/parts';
import styles from './View.module.css';

// what the dashboard and the 3D view show, over the 3D view. without: what this mower
// doesn't have, logo: there's one on it
export default function Choice({settings, without, logo, onDone}: {settings: Settings; without: readonly ViewKey[]; logo: boolean; onDone: () => void}) {
  const infos = useSensorInfos();
  const model = !!settings.dashboard?.model;
  const {off, sun, weather, logo: logoOn} = picked3d(settings);
  const showIn3d = (key: string, on: boolean) => saveDashboard({hidden3d: listWith(off, key, !on)});
  const parts = PARTS_3D.filter((p) => !without.includes(p.view));
  const known: string[] = PARTS_3D.flatMap((p) => ('dash' in p ? [p.dash] : []));
  const rows: {label: string; dash?: string; view?: string; atModel?: boolean}[] = [
    ...parts.map((p) => ({view: p.view, label: tr(p.label), dash: 'dash' in p && !(model && notAtModel(p.dash)) ? p.dash : undefined})),
    ...DASH_FACTS.filter(([key]) => !known.includes(key)).map(([key, label]) => ({label: tr(label), dash: key})),
    ...tempItems(infos).map(({key, label}) => ({label: `${label} (°C)`, dash: key, atModel: model})),
  ];
  return (
    <section className={styles.choice} aria-label={tr('view: Show')}>
      <div className={styles.which}>
        <h3>{tr('Dashboard')}</h3>
        <Segments
          label={tr('Dashboard')}
          options={[
            {key: 0, text: tr('Standard')},
            {key: 1, text: tr('3D model')},
          ]}
          value={model ? 1 : 0}
          onPick={(k) => saveDashboard({model: !!k})}
        />
      </div>
      <div className={styles.around}>
        <SwitchLine checked={sun} onChange={(on) => saveDashboard({sun3d: on})}>
          {tr("Light and shadows by the sun's position")}
        </SwitchLine>
        <SwitchLine checked={weather} disabled={!settings.weather} onChange={(on) => saveDashboard({weather3d: on})}>
          <span>
            {tr('Weather')}
            {!settings.weather && <small>{tr('Only works while "Show the weather for the garden" is on in Settings.')}</small>}
          </span>
        </SwitchLine>
        {logo && (
          <SwitchLine checked={logoOn} onChange={(on) => saveDashboard({logo3d: on})}>
            {tr('Brand logo')}
          </SwitchLine>
        )}
      </div>
      <div className={[styles.row, styles.rowHead].join(' ')}>
        <h3>{tr('view: Show')}</h3>
        <span>{tr('Dashboard')}</span>
        <span>{tr('3D view')}</span>
      </div>
      {rows.map(({label, dash, view, atModel = false}) => (
        <div key={label} className={styles.row}>
          <span>{label}</span>
          {dash ? <Switch aria-label={`${label}, ${tr('Dashboard')}`} checked={onDash(settings, dash, atModel)} onChange={(on) => showOnDash(dash, on, atModel)} /> : <span />}
          {view ? <Switch aria-label={`${label}, ${tr('3D view')}`} checked={!off.includes(view)} onChange={(on) => showIn3d(view, on)} /> : <span />}
        </div>
      ))}
      <button type="button" className={styles.done} onClick={onDone}>
        {tr('Done')}
      </button>
    </section>
  );
}
