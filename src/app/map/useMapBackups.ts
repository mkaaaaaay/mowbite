// The map's backups kept in the container, one of them shown instead of the editor and put back on the mower, and the
// map as a file: the one being edited (shown), so a file taken out and back in doesn't take back what isn't saved yet.
// restored: what the editor drops once a backup is on the mower, with the map put there, the one before, whether it's
// still shown (put back late after the preview got closed: the edits stay) and whether the job it ends got dropped already.
// dropJob: that job dropped, for a restore that ends it and gets there only after its time
import {useEffect, useRef, useState} from 'react';
import {mowerMapSha, restoreKept, saveMap, whenMowerHas, type MowerMap} from '@/hooks/useMowerMap';
import {datumWarning, listBackups, loadBackup, useBackupFirst, withDatum, type BackupInfo, type Backups, type KeptBackup} from '@/lib/backups';
import {reasonSentence} from '@/lib/events';
import {frameRefused} from '@/lib/frameOpen';
import {forget} from '@/lib/fresh';
import {mapToGeoJson} from '@/lib/geojson';
import type {Datum} from '@/lib/imagery';
import {backupHelp, refusedFix} from '@/lib/osBackups';
import {RpcError} from '@/lib/rpc';
import {rpcErrorText} from '@/lib/rpcText';
import {sameContent, samePlanning} from '@/lib/sameMap';
import {fileStamp} from '@/lib/dates';
import {saveFile} from '@/lib/saveFile';

export function useMapBackups(
  liveMap: MowerMap | null,
  shown: MowerMap | null,
  datum: Datum | undefined,
  restored: (put: MowerMap, before: MowerMap | null, shown: boolean, jobDropped?: boolean) => void,
  dropJob: () => void,
  // asked first while the planner holds a mow's plans, whether to go on
  askJob: () => Promise<boolean>,
) {
  const [backups, setBackups] = useState<Backups | null | undefined>(undefined);
  // datum: the one the backup or file was made with, none in an older one. kept: one the mower puts back itself
  const [preview, setPreview] = useState<{map: MowerMap; label: string; datum?: Datum; kept?: KeptBackup} | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [restoring, setRestoring] = useState(false);
  // help: what helps after a refusal
  const [restoreError, setRestoreError] = useState<{text: string; help?: string} | null>(null);
  // the backup before it failed, the next try restores without one
  const backupFirst = useBackupFirst((text) => setRestoreError({text}), 'restore');
  const refreshBackups = () => listBackups().then(setBackups);
  // the mower turned one down, maybe it's gone meanwhile (deleted from another phone): the list as it has it now
  const refreshIfRefused = (e: unknown) => {
    if (!(e instanceof RpcError && typeof e.code === 'number')) return;
    forget('backups');
    void refreshBackups();
  };
  const loadListed = (b: BackupInfo) =>
    loadBackup(b).catch((e: unknown) => {
      refreshIfRefused(e);
      throw e;
    });
  // asked again with each map of the mower: MowBite OS has one more after every change, whoever made it
  useEffect(() => {
    let latest = true;
    forget('backups');
    void listBackups().then((b) => latest && setBackups(b));
    return () => {
      latest = false;
    };
  }, [liveMap]);
  // the checksum of the mower's map, the backup with the same one is that map
  const byMower = !!backups?.byMower;
  const [mapSha, setMapSha] = useState<string | null>(null);
  useEffect(() => {
    if (!byMower) return;
    let latest = true;
    void mowerMapSha().then((sha) => latest && setMapSha(sha));
    return () => {
      latest = false;
    };
  }, [liveMap, byMower]);
  // the one shown: whether the mower has it already, why the mower wouldn't take it, what to warn of before it does
  const onMower = !!preview?.kept && preview.kept.sha256 === mapSha;
  const blocked =
    preview?.kept && !preview.kept.fits
      ? backupHelp('BACKUP_DATUM')
      : byMower && preview && frameRefused(preview.map, liveMap)
        ? reasonSentence('MAP_FRAME', 'MAP_REFUSED')
        : undefined;
  const datumNote = preview && !preview.kept ? datumWarning(preview.datum, datum) : null;
  const closePreview = () => {
    setPreview(null);
    setConfirmRestore(false);
    setRestoreError(null);
    backupFirst.reset();
  };
  // a restore the mower didn't answer in time: once its map comes back from there it's restored after all
  const lateRestore = useRef<{map: MowerMap; before: MowerMap | null; jobDropped?: boolean} | null>(null);
  useEffect(() => {
    const late = lateRestore.current;
    if (!late || !liveMap || !sameContent(liveMap, late.map, late.before)) return;
    lateRestore.current = null;
    const open = preview?.map === late.map;
    restored(late.map, late.before, open, late.jobDropped);
    if (open) closePreview();
    void refreshBackups();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the mower's map comes
  }, [liveMap]);
  // the job it ends dropped once its map is on the mower, also while the editor is hidden. once: marked here, the effect
  // above takes the restore away, whichever comes first. called off by the next restore
  const offLateDrop = useRef(() => {});
  const dropLateJob = () => {
    const late = lateRestore.current;
    if (!late) return;
    late.jobDropped = true;
    dropJob();
  };

  // ends: restoring ends the job the mower interrupted, as it is now
  const restore = async (ends: boolean) => {
    if (!preview) return;
    setRestoring(true);
    setRestoreError(null);
    try {
      if (!ends && !(liveMap && samePlanning(liveMap, preview.map)) && !(await askJob())) return;
      if ((await backupFirst.first(liveMap, 'before restoring')) === 'failed') return;
      offLateDrop.current();
      lateRestore.current = {map: preview.map, before: liveMap};
      await (preview.kept ? restoreKept(preview.kept.id, preview.map) : saveMap(preview.map));
      // the mower's map can come back before its answer, then that took it already (above)
      const taken = lateRestore.current === null;
      lateRestore.current = null;
      if (!taken) {
        restored(preview.map, liveMap, true);
        closePreview();
        void refreshBackups();
      }
    } catch (e) {
      // no answer: it may still get there, then it's restored after all (above)
      if (!(e instanceof RpcError && e.code === 'timeout')) lateRestore.current = null;
      else if (ends) offLateDrop.current = whenMowerHas(preview.map, dropLateJob, liveMap);
      refreshIfRefused(e);
      setRestoreError({text: rpcErrorText(e), help: refusedFix(e)});
    } finally {
      setRestoring(false);
      setConfirmRestore(false);
    }
  };
  // a backup, or the map as it's shown now, as a file
  const fileName = (t: Date, ext: string) => `mowbite-map-${fileStamp(t)}.${ext}`;
  // with the datum it was made with: a backup's own, the mower's for the map shown
  const download = async (b: BackupInfo | null) => {
    const m = b ? await loadListed(b) : shown && {map: shown, datum};
    if (!m) return;
    await saveFile(fileName(new Date((b ? b.t : Date.now() / 1000) * 1000), 'json'), JSON.stringify(withDatum(m.map, m.datum), null, 2));
  };
  // the map in longitude and latitude, for other map apps
  const downloadGeo = async () => {
    if (!shown || !datum) return;
    await saveFile(fileName(new Date(), 'geojson'), JSON.stringify(mapToGeoJson(shown, datum), null, 2), 'application/geo+json');
  };

  return {
    backups,
    mapSha,
    onMower,
    blocked,
    datumNote,
    restoreWithoutBackup: backupFirst.without,
    preview,
    setPreview,
    confirmRestore,
    setConfirmRestore,
    restoring,
    restoreError,
    refreshBackups,
    loadListed,
    closePreview,
    restore,
    download,
    downloadGeo,
  };
}
