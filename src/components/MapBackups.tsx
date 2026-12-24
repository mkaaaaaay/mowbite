'use client';

import {MapFileError, parseMapFile, type BackupInfo, type Backups} from '@/lib/backups';
import {GeoJsonError, isGeoJson, mapFromGeoJson} from '@/lib/geojson';
import type {Datum} from '@/lib/imagery';
import type {MowerMap} from '@/hooks/useMowerMap';
import {dayLabel, clock} from '@/lib/dates';
import {tr} from '@/lib/i18n';
import {useOpenMower} from '@/lib/mowerOs';
import {useRef, useState} from 'react';
import styles from './MapBackups.module.css';

export const backupLabel = (b: BackupInfo) =>
  `${dayLabel(new Date(b.t * 1000))}, ${clock(b.t)}${b.name ? ` · ${b.auto ? tr(b.name) : b.name}` : ''}`;

// list of the container's map backups plus export/import as a file, also as geojson when the mower's datum is known
export default function MapBackups({
  backups,
  onCreate,
  onPreview,
  onDelete,
  onDownload,
  onDownloadGeo,
  unsettled,
  hasFrame,
  onFile,
  geo,
}: {
  // null: not served by the container, no backups on the mower then. undefined: not there yet, or no answer
  backups: Backups | null | undefined;
  onCreate: (name: string) => Promise<void>;
  onPreview: (b: BackupInfo) => Promise<void>;
  onDelete: (b: BackupInfo) => Promise<void>;
  onDownload: (b: BackupInfo | null) => Promise<void>;
  onDownloadGeo: () => Promise<void>;
  // parts of the map wait for the answer how they came about (app/map/FrameAsk): their places aren't sure yet
  unsettled?: boolean;
  // the mower's map is in the frame of MowBite OS from api 121, a file from before can have areas in the old one
  hasFrame?: boolean;
  // datum: the one the file was written with, none in an older one
  onFile: (map: MowerMap, name: string, datum?: Datum) => void;
  // the datum for geojson's longitude and latitude, the map a geojson file's areas go into (the one being edited), and
  // onLoad takes the map with them in
  geo: {datum: Datum; base: MowerMap | null; onLoad: (map: MowerMap) => void} | null;
}) {
  const om = useOpenMower();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // what a geojson file brought, said while the map being edited is still just what came of it
  const [loaded, setLoaded] = useState<{map: MowerMap; note: string} | null>(null);
  // what a map file left out, said until the next file
  const [left, setLeft] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await onCreate(name.trim());
      setName('');
    } catch (e) {
      setError(e instanceof Error ? e.message : tr('failed'));
    } finally {
      setBusy(false);
    }
  };
  // a failed action says so under the list
  const tryIt = (p: Promise<void>, failed: string) => {
    setError(null);
    p.catch(() => setError(failed));
  };

  return (
    <details className={styles.box}>
      <summary>
        <span className={styles.title}>
          <span>
            {tr('Backups')}
            {backups && backups.list.length > 0 && <span className={styles.count}>{backups.list.length}</span>}
          </span>
          <small>{tr('Back up the map, restore an older one, save it as a file')}</small>
        </span>
      </summary>
      <div className={styles.body}>

      {backups ? (
        <>
          <div className={styles.row}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('Name (optional)')} maxLength={60} />
            <button className={styles.button} onClick={() => void create()} disabled={busy}>
              {tr('Create backup')}
            </button>
          </div>
          <p className={styles.dim}>
            {backups.keep
              ? tr('Before every save the current map is backed up automatically, and the last {n} are kept.', {n: backups.keep.auto})
              : tr('Before every save the current map is backed up automatically, and only the newest are kept.')}
          </p>
          {backups.list.length === 0 && <p className={styles.dim}>{tr('No backups yet.')}</p>}
          <ul className={styles.list}>
            {backups.list.map((b) => (
              <li key={b.id}>
                <div>
                  <span>{backupLabel(b)}</span>
                  <span className={styles.dim}>
                    {b.areas === 1 ? tr('1 area') : tr('{n} areas', {n: b.areas})}
                  </span>
                </div>
                <div className={styles.actions}>
                  <button
                    className={styles.link}
                    onClick={() => tryIt(onPreview(b), tr("The backup couldn't be loaded."))}
                  >
                    {tr('Preview')}
                  </button>
                  <button className={styles.link} onClick={() => tryIt(onDownload(b), tr("The download didn't work."))}>
                    {tr('Download')}
                  </button>
                  <button
                    className={[styles.link, styles.danger].join(' ')}
                    onClick={() => (confirmDelete === b.id ? tryIt(onDelete(b), tr("The backup couldn't be deleted.")) : setConfirmDelete(b.id))}
                    onBlur={() => setConfirmDelete(null)}
                  >
                    {confirmDelete === b.id ? tr('Really delete?') : tr('Delete')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : backups === null ? (
        <p className={styles.dim}>
          {om ? tr('Backups on the mower only work when MowBite runs as a container. Files still work.') : tr('This mower keeps no map backups. Files still work.')}
        </p>
      ) : (
        <p className={styles.dim}>{tr("The mower's backups haven't arrived (yet). Files still work.")}</p>
      )}

      <div className={styles.row}>
        <button className={styles.button} onClick={() => tryIt(onDownload(null), tr("The download didn't work."))}>
          {tr('Download current map')}
        </button>
        {geo && (
          <button className={styles.button} disabled={unsettled} onClick={() => tryIt(onDownloadGeo(), tr("The download didn't work."))}>
            {tr('As GeoJSON')}
          </button>
        )}
        <button className={styles.button} onClick={() => file.current?.click()}>
          {tr('Load from file')}
        </button>
        <input
          ref={file}
          type="file"
          accept=".json,.geojson,application/json,application/geo+json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            setLeft(null);
            try {
              const text = await f.text();
              const json = JSON.parse(text);
              if (isGeoJson(json)) {
                if (!geo) throw new GeoJsonError("GeoJSON needs the mower's position, which isn't known yet.");
                const r = mapFromGeoJson(json, geo.datum, geo.base);
                if (!r.changed && !r.added) throw new GeoJsonError('Nothing in the file differs from the map.');
                geo.onLoad(r.map);
                const note = tr('From {file}: {changed} changed, {added} new. The mower only gets it when you save the map.', {
                  file: f.name,
                  changed: r.changed,
                  added: r.added,
                });
                const without = r.left
                  ? ` ${tr("{n} areas came from the file without margin or planner settings. Set those in the app. An area already on the map keeps its own.", {n: r.left})}`
                  : '';
                const old = hasFrame ? ` ${tr('If the file is older than the update, areas recorded with the mower may be shifted. Compare them with the aerial view.')}` : '';
                setLoaded({map: r.map, note: note + without + old});
              } else {
                const r = parseMapFile(text);
                onFile(r.map, f.name, r.datum);
                if (r.left.length) setLeft(tr('Left out of {file} because of the wrong type: {list}.', {file: f.name, list: r.left.join('; ')}));
              }
              setError(null);
            } catch (e) {
              setError(
                e instanceof MapFileError
                  ? tr(e.message, {id: e.id ?? ''})
                  : e instanceof GeoJsonError
                    ? tr(e.message)
                    : tr("That file doesn't look like a map."),
              );
            }
          }}
        />
      </div>
      {geo && unsettled && <p className={styles.dim}>{tr("You can't save as GeoJSON until you've answered the question for all areas and the dock.")}</p>}
      {geo && (
        <p className={styles.dim}>
          {tr('GeoJSON opens in QGIS, geojson.io and other map apps. When you load it back, an area from the file replaces the one with the same id. Other areas are added as new, as drafts unless the file gives their type.')}{' '}
          {tr("Coordinates are WGS84 longitude and latitude, angles in radians. An area deleted in the file isn't deleted on the map.")}
        </p>
      )}
      {loaded && loaded.map === geo?.base && !error && <p className={styles.dim}>{loaded.note}</p>}
      {left && !error && <p className={styles.dim}>{left}</p>}
      {error && <p className={styles.error}>{error}</p>}
      </div>
    </details>
  );
}
