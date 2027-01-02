'use client';

import {useCameras} from '@/hooks/useCameras';
import {useMower3d} from '@/hooks/useMower3d';
import {useSensorInfos} from '@/hooks/useMowerSensors';
import {DASH_FACTS, notAtModel, tempItems} from '@/lib/dashboard';
import {tr, useLang} from '@/lib/i18n';
import {onDash, saveDashboard, showOnDash, type Settings} from '@/lib/settings';

// what the dashboard's status card shows: the facts and the mower's temperatures, each to switch off. one switched off
// still shows while it warns. a mower with cameras: its picture under the card, off unless switched on
export function DashboardItems({settings, styles}: {settings: Settings; styles: Record<string, string>}) {
  useLang();
  const cameras = useCameras().on;
  const model = !!useMower3d() && !!settings.dashboard?.model;
  const facts = DASH_FACTS.filter(([key]) => !(model && notAtModel(key))).map(([key, label]) => ({key, label: tr(label), atModel: false}));
  const items = [...facts, ...tempItems(useSensorInfos()).map((t) => ({...t, atModel: model}))];
  return (
    <div className={styles.field}>
      {tr('Shown on the dashboard')}
      {items.map((it) => (
        <label key={it.key} className={styles.check}>
          <input type="checkbox" checked={onDash(settings, it.key, it.atModel)} onChange={(e) => showOnDash(it.key, e.target.checked, it.atModel)} />
          {it.label}
        </label>
      ))}
      <small className={styles.dim}>{tr("A value that's turned off still shows while it warns. Some only show while the mower drives or charges.")}</small>
      {cameras && (
        <>
          <label className={styles.check}>
            <input type="checkbox" checked={!!settings.dashboard?.camera} onChange={(e) => saveDashboard({camera: e.target.checked})} />
            {tr('Camera picture')}
          </label>
          <small className={styles.dim}>{tr('The mower sends the picture only while the dashboard is open. At most two devices can watch at a time.')}</small>
        </>
      )}
    </div>
  );
}
