'use client';

import {showUnderMap} from '@/app/map/DecorPanel';
import {MapFileError, parseMapFile, type BackupInfo, type Backups} from '@/lib/backups';
import {GeoJsonError, isGeoJson, mapFromGeoJson} from '@/lib/geojson';
import type {Datum} from '@/lib/imagery';
import type {MowerMap} from '@/hooks/useMowerMap';
import {nearClock} from '@/lib/dates';
import {tr} from '@/lib/i18n';
import {useOpenMower} from '@/lib/mowerOs';
import {refusedFix, refusedHelp} from '@/lib/osBackups';
import {rpcErrorText} from '@/lib/rpcText';
import {useEffect, useRef, useState} from 'react';
import styles from './MapBackups.module.css';

const dots = (...parts: string[]) => parts.filter(Boolean).join(' · ');
// the name given by hand, or what an automatic one was made before
const nameText = (b: BackupInfo) => (b.auto && b.name ? tr(b.name) : b.name);
const areasText = (b: BackupInfo) => (b.areas === 1 ? tr('1 area') : tr('{n} areas', {n: b.areas}));
export const backupLabel = (b: BackupInfo) => dots(nearClock(b.t), nameText(b));

// how many of the automatic ones show at first where the mower keeps them itself
const SHORT = 5;

// list of the map backups on the mower plus export/import as a file, also as geojson when the mower's datum is known
export default function MapBackups({
  backups,
  mapSha,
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
  // the checksum of the map on the mower, to tell which backup is that one
  mapSha?: string | null;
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
  // help: what helps after a refusal
  const [error, setError] = useState<{text: string; help?: string} | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // all of the automatic ones
  const [all, setAll] = useState(false);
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
      setError({text: rpcErrorText(e), help: refusedFix(e)});
    } finally {
      setBusy(false);
    }
  };
  // a failed action says so under the list, why when the mower has turned it down
  const tryIt = (p: Promise<void>, failed: string) => {
    setError(null);
    p.catch((e: unknown) => setError({text: refusedHelp(e) ?? failed}));
  };

  const row = (b: BackupInfo, head: React.ReactNode, under: string) => (
    <li key={b.id}>
      <div>
        <span>{head}</span>
        <span className={styles.dim}>{under}</span>
      </div>
      <div className={styles.actions}>
        <button
          className={styles.link}
          data-flat
          onClick={() => tryIt(onPreview(b), tr("The backup couldn't be loaded."))}
        >
          {tr('Preview')}
        </button>
        <button className={styles.link} data-flat onClick={() => tryIt(onDownload(b), tr("The download didn't work."))}>
          {tr('Download')}
        </button>
        <button
          className={[styles.link, styles.danger].join(' ')}
          data-flat
          onClick={() => (confirmDelete === b.id ? tryIt(onDelete(b), tr("The backup couldn't be deleted.")) : setConfirmDelete(b.id))}
          onBlur={() => setConfirmDelete(null)}
        >
          {confirmDelete === b.id ? tr('Really delete?') : tr('Delete')}
        </button>
      </div>
    </li>
  );
  // where the mower keeps them itself: the name or the time first, then whether it's the map of now or can't come back
  const keptRow = (b: BackupInfo) => {
    const name = b.auto ? '' : b.name;
    const current = !!b.kept && b.kept.sha256 === mapSha;
    return row(
      b,
      <>
        {name ? <span className={styles.name}>{name}</span> : nearClock(b.t)}
        {current && <span className={styles.tag}>{tr('current map')}</span>}
        {!current && b.kept?.fits === false && <span className={[styles.tag, styles.misfit].join(' ')}>{tr('no longer matches')}</span>}
      </>,
      dots(name ? nearClock(b.t) : nameText(b), areasText(b)),
    );
  };
  const group = (title: string, of: BackupInfo[], shown = of) =>
    of.length > 0 && (
      <>
        <h3 className={styles.group}>
          {title}
          <span className={styles.count}>{of.length}</span>
        </h3>
        <ul className={[styles.list, styles.whole].join(' ')}>{shown.map(keptRow)}</ul>
      </>
    );
  const byMower = !!backups?.byMower;
  const own = backups?.list.filter((b) => !b.auto) ?? [];
  const auto = backups?.list.filter((b) => b.auto) ?? [];

  // the groups can be long, what went wrong stands below them: scrolled there, within the panel on a wide screen
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!error || !byMower) return;
    errorRef.current?.scrollIntoView({block: 'nearest'});
    showUnderMap(errorRef.current);
  }, [error, byMower]);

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
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={byMower ? tr('Backup name') : tr('Name (optional)')} maxLength={60} />
            <button className={styles.button} onClick={() => void create()} disabled={busy || (byMower && !name.trim())}>
              {tr('Create backup')}
            </button>
          </div>
          <p className={styles.dim}>
            {!backups.keep
              ? tr('Before every save the current map is backed up automatically, and only the newest are kept.')
              : byMower
                ? tr('The mower backs up the map automatically before every change. It keeps up to {n} of the newest backups. Your own stay until you delete them.', {
                    n: backups.keep.auto,
                  })
                : tr('Before every save the current map is backed up automatically, and the last {n} are kept.', {n: backups.keep.auto})}
          </p>
          {backups.failed !== undefined && (
            <p className={styles.warn}>
              {tr("The mower couldn't back up the map before the last change ({when}). Check its free storage.", {when: nearClock(backups.failed)})}
            </p>
          )}
          {backups.list.length === 0 && <p className={styles.dim}>{tr('No backups yet.')}</p>}
          {byMower ? (
            <>
              {group(tr('Created by you'), own)}
              {group(tr('Automatic'), auto, all ? auto : auto.slice(0, SHORT))}
              {auto.length > SHORT && (
                <button className={[styles.button, styles.more].join(' ')} onClick={() => setAll(!all)}>
                  {all ? tr('Show less') : tr('Show more')}
                </button>
              )}
            </>
          ) : (
            <ul className={styles.list}>{backups.list.map((b) => row(b, backupLabel(b), areasText(b)))}</ul>
          )}
        </>
      ) : backups === null ? (
        <p className={styles.dim}>
          {om ? tr('Backups on the mower only work when MowBite runs as a container. Files still work.') : tr('This mower keeps no map backups. Files still work.')}
        </p>
      ) : (
        <p className={styles.dim}>{tr("The mower's backups haven't arrived (yet). Files still work.")}</p>
      )}

      <div className={[styles.row, ...(byMower ? [styles.files] : [])].join(' ')}>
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
              setError({
                text:
                  e instanceof MapFileError
                    ? tr(e.message, {id: e.id ?? ''})
                    : e instanceof GeoJsonError
                      ? tr(e.message)
                      : tr("That file doesn't look like a map."),
              });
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
      {error && (
        <div ref={errorRef}>
          <p className={styles.error}>{error.text}</p>
          {error.help && <p className={styles.dim}>{error.help}</p>}
        </div>
      )}
      </div>
    </details>
  );
}
