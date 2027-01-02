'use client';

import {TitleMark} from '@/components/Logo';
import {TitleRow} from '@/components/TopWeather';
import MapView from '@/components/MapView';
import NoConnection from '@/components/NoConnection';
import TrackPicker from '@/components/TrackPicker';
import {useMowerActions} from '@/hooks/useMowerActions';
import {saveMap, useMowerMap, whenMowerHas, type MapArea, type MowerMap, type Point} from '@/hooks/useMowerMap';
import {useMowerPosition} from '@/hooks/useMowerPosition';
import {isLive, useIdle, useMowerStateValue} from '@/hooks/useMowerState';
import {useRecentRuns} from '@/hooks/useRecentRuns';
import {clearTrack, trackPoints, useLastRun, useLastRunJob, useMowerTrack} from '@/hooks/useMowerTrack';
import {useMarginPlaces} from '@/lib/marginCheck';
import {useTrackBefore} from '@/hooks/useLeftoversBefore';
import {usePlanProgress} from '@/hooks/usePlanProgress';
import {datumFromParams, numParam, useMowerParams} from '@/hooks/useMowerParams';
import {loadJobTrack, useJobList, useMowHistory, type TrackSegment} from '@/hooks/useMowHistory';
import {simplifyPolygon} from '@/lib/simplifyPolygon';
import {mergeOutlines} from '@/lib/mergeAreas';
import {cutOut, generateId, splitByPath} from '@/lib/splitPolygon';
import {convertedOutline, frameOpen, openParts, type FrameAnswer} from '@/lib/frameOpen';
import {layAgainst, movingOf} from '@/lib/snapAreas';
import {subtractOutline} from '@/lib/subtractAreas';
import {useSearchParams} from 'next/navigation';
import {Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps} from 'react';
import styles from './page.module.css';
import {fmt, tr, useLang} from '@/lib/i18n';
import MapBackups, {backupLabel} from '@/components/MapBackups';
import {deleteBackup, saveBackup, useBackupFirst} from '@/lib/backups';
import AreaCard, {AreaTools} from './AreaCard';
import FrameAsk from './FrameAsk';
import DecorPanel, {showUnderMap} from './DecorPanel';
import {decorRedo, decorUndo, endsJob, goneLooks, JOB_CHECK_MS, jobLeft, onlyPinsChanged, piecesOf, pinSquare, pinsFrom, saveQuestion, type UpdateArea} from './editing';
import EditorToolbar from './EditorToolbar';
import MowSettings, {AngleOnMap, AreaDirection, AreaPlanInfo, LiveMow, OpenMowerArea} from './MowSettings';
import OrderBox, {NewArea} from './OrderBox';
import {DrawPanel, MergePanel, RestorePanel, SimplifyPanel, SnapPanel, SplitPanel, SubtractPanel} from './Panels';
import {ACTION, JOB_KEPT, keepsPausedJob, PARAM} from '@/lib/openmower';
import {RpcError} from '@/lib/rpc';
import {rpcErrorText} from '@/lib/rpcText';
import {DROPPED_WORDS, droppedSettings, NEW_AREA_SETTINGS, sameContent, samePlanning} from '@/lib/sameMap';
import {savePlanCase} from '@/lib/planCase';
import {useAreaProperties} from '@/lib/areaProps';
import {useMowPlan} from './useMowPlan';
import {useMapEdits} from './useMapEdits';
import {useMapBackups} from './useMapBackups';
import {checkMap} from '@/lib/mapCheck';
import {narrowPassages} from '@/lib/narrowPassages';
import Problems, {problemText} from './Problems';
import {BodyCheck, PlanChecks} from './BodyCheck';
import {PlanSimulation, SimPlayer, type ShownSim} from './PlanSimulation';
import {createSimClock} from '@/lib/simulate';
import {Fold, Still} from './Fold';
import {
  bodyFrom,
  hasPicture,
  isPin,
  loadPlannerSettings,
  plannerSettings as settingsNow,
  slic3rPlans,
  standing,
  useMowerBody,
  usePlannerSettings,
  usePlannerWaiting,
  type BodySpot,
} from '@/lib/mowerBody';
import {OpenMowerMowing, useCanSetParams} from '@/components/MowerParamSettings';
import {usePlatform} from '@/lib/mowerOs';
import {osOwn, osSet, osTidy, withDirection} from '@/lib/plannerOwn';
import {useJobAsk} from '@/components/AskSheet';
import {PlannerSettings} from '@/components/PlannerSettings';
import {LAYOUT_ROW, PlannerSimple} from '@/components/PlannerSimple';
import PlannerWaiting from '@/components/PlannerWaiting';
import settingsStyles from '../settings/page.module.css';
import {areaLook, pinSize, type Look} from '@/components/gardenLook';
import {PICTURES} from '@/components/gardenPictures';
import {useKeptState} from '@/hooks/useKeptState';
import {tick} from '@/lib/haptics';
import {ObstacleCard} from '@/components/ObstacleCard';
import {useJobObstacles} from '@/hooks/useObstacles';
import {drawsPictures, dropLooks, looksOf, restoreLooks, saveSettings, settingsStore, switchRealMap, withLooks, type KeptLooks} from '@/lib/settings';

// '0' when the map was unpinned on this device
const PINNED_KEY = 'mapPinned';
const SNAP_KEY = 'mapSnap';

// decorating (mode 'decor'), kept while the app runs like the edits: on while it's open (off again after "after mowing",
// what it kept stays for the next round), the picture the next tap sets (copy: the picked pin's color, size and direction
// go along), what was kept for the pictures before (cancel puts it back, {} for a pin set since) and the map it
// started from (undo goes back no further)
interface Decor {
  on: boolean;
  look: Look | null;
  copy: KeptLooks[string] | null;
  kept: KeptLooks;
  start: MowerMap | null;
}

// what decorating picks: a pin, or an area with a picture (only that is changed of it)
const decorated = (a: MapArea) => isPin(a) || hasPicture(a);

// the map editor, kept by the layout while other pages are open (components/MapKeeper), the /map route is empty.
// useSearchParams needs a suspense boundary in a static export
export default function MapEditorPage() {
  return (
    <Suspense>
      <MapEditor />
    </Suspense>
  );
}

// the map with the mower where it is: its position read here, the editor with all its menus isn't drawn again for every
// move. A mower without position/json: robot_state's pose
function LiveMapView(props: Omit<ComponentProps<typeof MapView>, 'mower'>) {
  const live = useMowerPosition();
  const pose = useMowerStateValue((l) => (live ? null : (l.state?.pose ?? null)));
  return <MapView {...props} mower={live ?? pose ?? undefined} />;
}

function MapEditor() {
  useLang();
  // only what the page needs of the mower's state and sensors: it isn't drawn again for every message that comes in
  const emergency = useMowerStateValue((l) => !!l.state?.emergency);
  // no job a map change could break off, known only while connected with a current state
  const idle = useIdle();
  const live = useMowerStateValue(isLive);
  const track = useMowerTrack();
  const lastRun = useLastRun();
  const lastRunJob = useLastRunJob();
  const liveMap = useMowerMap();
  // which settings the planner goes by depends on the areas: asked again a moment after a new map, the planner gets it too
  const mapBefore = useRef(liveMap);
  useEffect(() => {
    const before = mapBefore.current;
    mapBefore.current = liveMap;
    if (!before || !liveMap || before === liveMap || !settingsNow()?.settings.auto_layout || samePlanning(before, liveMap)) return;
    const t = setTimeout(() => void loadPlannerSettings(true).catch(() => {}), 1000);
    return () => clearTimeout(t);
  }, [liveMap]);
  const params = useMowerParams();
  // while it mows: how far it got with the area's plan, like on the overview (the state only then, it changes every
  // second)
  const mowingState = useMowerStateValue((l) => (l.state?.current_state === 'MOWING' || l.state?.current_state === 'PAUSED' ? l.state : null));
  // (driving the leftover passes of the last mow: along those, nothing to draw when the planner can't work them out again).
  // with the day's events like the overview: the plan is the one of the run going on
  const recent = useRecentRuns(mowingState?.current_state, !!mowingState);
  const planProgress = usePlanProgress(mowingState, liveMap, recent?.today);
  const progress = planProgress?.leftovers && !planProgress.todoLength && !planProgress.doneLength ? null : planProgress;
  // and that mow's track, faded under the trail
  const before = useTrackBefore(!!planProgress?.leftovers).track;
  const {map, edited, base, setMap, history, undoable, future, remember, undoStep, redoStep, originalOf, keepOriginal, dirty, external, turned, dropEdits, rebase, took, mergeNote, mergeExternal} =
    useMapEdits(liveMap);
  const [showStripes, setShowStripes] = useState(true);
  // on a phone the map stays at the top while the settings under it scroll, unless it was unpinned on this device
  const [pinned, setPinned] = useState(() => {
    try {
      return localStorage.getItem(PINNED_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const togglePinned = () => {
    setPinned(!pinned);
    try {
      localStorage.setItem(PINNED_KEY, pinned ? '0' : '1');
    } catch {}
  };
  // points snap onto other areas' corners and edges, unless switched off on this device
  const [snapOn, setSnapOn] = useState(() => {
    try {
      return localStorage.getItem(SNAP_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const toggleSnap = () => {
    setSnapOn(!snapOn);
    try {
      localStorage.setItem(SNAP_KEY, snapOn ? '0' : '1');
    } catch {}
  };
  const jobList = useJobList();
  // null = live trail, otherwise a recorded job shown instead
  // ?job=<id> (from the activity page) opens that job's track until another one is picked
  const search = useSearchParams();
  const urlJob = search.get('job');
  // ?at=x,y&msg=... from a problem on the activity page: marked on the map with its message
  const at = search.get('at')?.split(',').map(Number);
  // (closed for the link it came with, the page is kept while others are open: another link shows its spot)
  const [spotClosed, setSpotClosed] = useState<string | null>(null);
  const spot =
    spotClosed !== search.get('at') && at?.length === 2 && at.every(Number.isFinite) ? {x: at[0], y: at[1], msg: search.get('msg') ?? ''} : null;
  // a job picked here, while the page has the link it was picked with
  const [picked, setPicked] = useState<{job: string | null; with: string | null} | undefined>(undefined);
  const jobId = picked && picked.with === urlJob ? picked.job : urlJob;
  const [loaded, setLoaded] = useState<{id: string; segments: TrackSegment[]} | null>(null);
  const viewJob = jobId ? {id: jobId, segments: loaded?.id === jobId ? loaded.segments : null} : null;
  const showJob = (id: string) => setPicked({job: id || null, with: urlJob});
  const loadingJob = viewJob && !viewJob.segments ? viewJob.id : null;
  useEffect(() => {
    if (!loadingJob) return;
    void loadJobTrack(loadingJob).then((segments) => setLoaded({id: loadingJob, segments}));
  }, [loadingJob]);
  // extra rotation for the preview when the mower drives differently than calculated, for the area it was set for
  const [correction, setCorrection] = useState<{id: string | null; deg: number}>({id: null, deg: 0});

  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const previewCorrection = correction.id === selectedAreaId ? correction.deg : 0;
  // only the angle check of a picked area needs them
  const pastJobs = useMowHistory(!!selectedAreaId);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // a newer map on the mower (another device, a recording): the first tap on save shows what saving does then, the
  // second one saves over it
  // (for the mower's map then: a newer one again asks again)
  const [armedFor, setArmedFor] = useState<MowerMap | null>(null);
  const conflictRef = useRef<HTMLDivElement>(null);
  // the backup before saving failed: said once, the next tap saves without one
  const backupFirst = useBackupFirst(setSaveError);
  const conflictArmed = !!armedFor && armedFor === liveMap;
  const [saveWarning, setSaveWarning] = useState(false);
  const {ask: askJob, sheet: jobSheet} = useJobAsk();
  // a job the mower interrupted that a save or restore ends (editing endsJob): asked first, dropped after like on the dashboard
  const {hasAction, knowsAction, publishAction} = useMowerActions();
  const interrupted = hasAction(ACTION.resetJob);
  const saveEnds = !!map && endsJob(interrupted, liveMap, map);
  // looked at again a few seconds after the drop, said while it's still there
  const [jobCheck, setJobCheck] = useState(false);
  const jobStays = jobCheck && jobLeft(interrupted, idle);
  if (jobCheck && !jobStays) setJobCheck(false);
  const dropJob = () => {
    publishAction(ACTION.resetJob);
    setTimeout(() => setJobCheck(true), JOB_CHECK_MS);
  };
  const [editMode, setMode] = useState<'idle' | 'split' | 'draw' | 'merge' | 'subtract' | 'snap'>('idle');
  const [decor, setDecor] = useKeptState<Decor | null>('map:decor', null);
  const mode = decor?.on ? 'decor' : editMode;
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  // how far off an area's corners may be to be laid against another one
  const [snapCm, setSnapCm] = useState(50);
  // the other area clicked to merge with or to take out
  const [otherId, setOtherId] = useState<string | null>(null);
  const [pendingPoints, setPendingPoints] = useState<Point[]>([]);
  // split: the points are a closed shape inside the area to cut out, not a line across it
  const [cutShape, setCutShape] = useState(false);
  // tolerance in cm while the simplify preview is open
  const [simplifyCm, setSimplifyCm] = useState<number | null>(null);
  // delete needs a second click, id of the area that's armed
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);


  // the area settings this mower keeps, mow_around changes the plan
  const areaProps = useAreaProperties();
  const selectedArea = map?.areas.find((a) => a.id === selectedAreaId) ?? null;
  // areas and docks the mower can't tell the frame of (lib/frameOpen), the picked one asked first
  const unsettled = useMemo(() => openParts(liveMap), [liveMap]);
  const asking = selectedAreaId ? unsettled.find((p) => p.id === selectedAreaId) : unsettled[0];
  const [frameChoice, setFrameChoice] = useState<{id: string; as: FrameAnswer} | null>(null);
  const frameAs = asking && frameChoice?.id === asking.id ? frameChoice.as : null;
  const moved = asking && frameAs === 'driven' ? convertedOutline(asking.frame) : null;
  // while an area is edited only its plan shows, the last run's track and its cut strip went at the old settings; the
  // area being mowed keeps its live trail
  const trackShown = viewJob || (selectedArea && progress?.areaId !== selectedAreaId) ? undefined : track;
  // the finished run on the map, a picked one or the last: where the body got into the safety distances
  const marginPlaces = useMarginPlaces(viewJob?.id ?? (trackShown ? lastRunJob : null));
  const baseOutline = selectedArea ? originalOf(selectedArea) : null;
  const simplified = useMemo(
    () =>
      baseOutline && simplifyCm !== null
        ? simplifyCm === 0
          ? baseOutline
          : simplifyPolygon(baseOutline, simplifyCm / 100)
        : null,
    [baseOutline, simplifyCm],
  );
  // kept the same object between renders, the plan below is only worked out again when it changes
  const shownMap = useMemo(
    () =>
      map && selectedArea && simplified
        ? {...map, areas: map.areas.map((a) => (a.id === selectedArea.id ? {...a, outline: simplified} : a))}
        : map,
    [map, selectedArea, simplified],
  );

  // not while a point is dragged, a new plan redrawn mid-drag makes it stutter
  const [draggingPoint, setDraggingPoint] = useState(false);
  // the map the checks and the plan go by: while a point is dragged the one from before it was picked up, worked out
  // again once it's let go
  const [heldMap, setHeldMap] = useState<MowerMap | null>(null);
  const planMap = draggingPoint && heldMap ? heldMap : shownMap;
  const dragging = (on: boolean) => {
    setDraggingPoint(on);
    setHeldMap(on ? shownMap : null);
  };

  // how far before the dock it starts driving in, for the checks
  const approachDistance = numParam(params, PARAM.dockingApproachDistance);
  const plannerSettings = usePlannerSettings();
  // the planner there but busy: its menus wait for it instead of OpenMower's showing
  const plannerBusy = usePlannerWaiting() !== null && plannerSettings === undefined;
  // OpenMower's slic3r planner switched on in the MowBite Planner: no distances kept, no collision check
  const slic3r = slic3rPlans(plannerSettings);
  // OpenMower's own mowing values can be changed here (params.set)
  const canSetParams = useCanSetParams();
  // MowBite OS: the planner is the one place for the mowing values, an area's own are in OpenMower's keys of the map
  const platform = usePlatform();
  const os = platform === 'os';
  const om = platform === 'om';
  // an OpenMower that can't drop a paused job: what changes the lanes is asked first
  const oldJobs = !os && keepsPausedJob(knowsAction);
  const newLanes = useCallback((next: MowerMap) => !(liveMap && samePlanning(liveMap, next)), [liveMap]);
  const jobKept = (next: MowerMap) => oldJobs && newLanes(next);
  const saveKeeps = useMemo(() => oldJobs && !!map && newLanes(map), [oldJobs, newLanes, map]);
  const margins = useMemo(() => {
    if (slic3rPlans(plannerSettings)) return null;
    const value = (k: string) => plannerSettings?.settings[k]?.value;
    const sized = ['robot_width', 'robot_front', 'robot_rear'].every((k) => {
      const v = value(k);
      return typeof v === 'number' && v > 0;
    });
    const [edge, obstacle, width] = [value('edge_margin'), value('obstacle_margin'), value('robot_width')];
    return sized && typeof edge === 'number' && typeof obstacle === 'number' ? {edge, obstacle, width: width as number} : null;
  }, [plannerSettings]);

  // the mower's body as the planner knows it, and where it would stick out in the selected area's plan
  const body = useMowerBody();
  // a planner that checks the mower's body in every plan (it has body_fit): what it found shows with the plan
  const collisionMode = !!plannerSettings?.settings.body_fit && !slic3r;
  // a planner that takes the body's sizes and has none: it checks nothing, whatever sizes the app itself draws with
  const unsized = !!plannerSettings?.settings.robot_front && !bodyFrom(plannerSettings);
  const [bodySpots, setBodySpots] = useState<BodySpot[] | null>(null);
  const {toolWidth, angleOffset, offsetIsAbsolute, angleIncrement, shownArea, autoAngle, lanesAt, turnedOn, touchAngle, angleEditing, stillMap, mismatch, realPlan, noEffect, plan, stripes, planLength, planRequest, strip} =
    useMowPlan({params, liveMap, shownMap: planMap, selectedAreaId, pastJobs, areaProps, showStripes, previewCorrection, draggingPoint});
  // while the angle is turned nothing of it changes, the checks and the panels wait
  const turning = !!stillMap;
  const checkedMap = stillMap ?? planMap;
  // self crossing outlines, a dock off the drivable areas and the like, also in the preview of reducing points. With a
  // planner that keeps the mower's body off the edges and obstacles: where it doesn't get through between them
  const problems = useMemo(
    () => (checkedMap ? [...checkMap(checkedMap, approachDistance), ...(margins ? narrowPassages(checkedMap, margins) : [])] : []),
    [checkedMap, approachDistance, margins],
  );
  const warnings = problems.filter((p) => p.level === 'warn').length;
  const spotted = problems.flatMap((p) => ('at' in p ? [p] : []));
  const problemSpots = spotted.map((p) => p.at);
  // a red spot tapped on the map: what it is, in words, while the problems are still the ones it was picked from
  const [problemPick, setProblemPick] = useState<{problems: unknown; index: number} | null>(null);
  const pickedIndex = problemPick?.problems === problems ? problemPick.index : null;
  const pickedProblem = pickedIndex !== null && shownMap ? spotted[pickedIndex] : undefined;

  // a place of the collision check picked on the map: the body where it would have stuck out, for the plan it's from
  const [fitPick, setFitPick] = useState<{plan: unknown; index: number} | null>(null);
  const fitPlace = fitPick && fitPick.plan === realPlan ? realPlan?.checks?.places[fitPick.index] : undefined;
  // the plan driven by the planner (PlanSimulation): for the plan it was asked for, on the map and played back there until
  // hidden. the live trail and the last run's margins make way for it meanwhile
  const [sim, setSim] = useState<ShownSim | null>(null);
  const simKey = planRequest ? JSON.stringify(planRequest) : '';
  const simNow = sim && sim.key === simKey ? sim : null;
  const simOnMap = simNow?.shown && mode === 'idle' ? simNow : null;
  const simResult = simOnMap?.result;
  const simClock = useMemo(() => (simResult ? createSimClock(simResult.frames) : null), [simResult]);
  const simShown = useMemo(() => (simResult && simClock ? {frames: simResult.frames, clock: simClock} : undefined), [simResult, simClock]);
  // what the obstacle sensors saw during the job of the trail, on the map while nothing is being edited; the one tapped
  // with its photo over it
  const seen = useJobObstacles();
  const [seenPicked, setSeenPicked] = useState<number | null>(null);
  const seenShown = mode === 'idle' && !simShown ? seen : undefined;
  const seenCard = selectedArea ? undefined : seenShown?.find((o) => o.id === seenPicked);
  const simLeft = useMemo(() => simResult?.left.map((l) => l.outline), [simResult]);
  const pickedText = (() => {
    const pose = fitPlace?.pose;
    if (!pose) return null;
    const own = selectedArea?.properties.planner ?? {};
    const value = (k: string) => {
      const v = own[k] ?? plannerSettings?.settings[k]?.value;
      return typeof v === 'number' ? v : 0;
    };
    // past the real edge only where it's more than the larger of the distances, the place doesn't tell which one
    const kept = Math.max(value('edge_margin'), value('obstacle_margin')) + (pose.spin ? value('spin_margin') : 0);
    const past = pose.d > kept + 0.005;
    const cm = Math.max(1, Math.round((past ? pose.d - kept : pose.d) * 100));
    const what = past
      ? pose.spin
        ? tr('Turning on the spot here, the mower would have stuck out past the real edge, by {cm} cm at least.', {cm})
        : tr('Here the mower would have stuck out past the real edge, by {cm} cm at least.', {cm})
      : pose.spin
        ? tr('Turning on the spot here, the mower would have come {cm} cm into the safety distance.', {cm})
        : tr('Here the mower would have come {cm} cm into the safety distance.', {cm});
    const then =
      fitPlace!.m > 0
        ? tr('The planner drives another way there and leaves {m} m of loops and lanes out.', {m: fmt(fitPlace!.m, 1)})
        : tr('The planner drives another way there.');
    // (the map draws the body at one heading, turning its corners sweep round)
    const sweep = pose.spin ? ` ${tr('The dashed circle is how far its corners reach while it turns.')}` : '';
    return `${what} ${then}${sweep}`;
  })();

  const globalValue = (key: string) => {
    const v = numParam(params, PARAM.mowerLogic(key));
    return v === undefined ? tr('like all areas') : `${tr('like all areas')}: ${fmt(v, Number.isInteger(v) ? 0 : 2)}`;
  };

  const selectArea = (id: string) => {
    // decorating only what has a picture is picked
    if (mode === 'decor') {
      if (map?.areas.some((a) => a.id === id && decorated(a))) setSelectedAreaId(id);
      return;
    }
    if (mode === 'merge' || mode === 'subtract' || mode === 'snap') {
      if (id !== selectedAreaId) setOtherId(id);
      return;
    }
    setSelectedAreaId(id);
    setSimplifyCm(null);
  };

  const deselect = () => {
    if (mode !== 'idle' && mode !== 'decor') return;
    setSelectedAreaId(null);
    setSimplifyCm(null);
  };

  // decorating stays on: undo goes back no further than where it started, redo only brings pins back. drawing or cutting
  // it takes the last point set back first
  const placing = (mode === 'draw' || mode === 'split') && pendingPoints.length > 0;
  const canUndo = mode === 'decor' ? !!map && decorUndo(map, decor?.start ?? null, history) : placing || undoable;
  const canRedo = mode === 'decor' ? !!map && decorRedo(map, future) : future.length > 0;

  const undo = () => {
    if (placing) return setPendingPoints(pendingPoints.slice(0, -1));
    if (!canUndo || !undoStep()) return;
    setSimplifyCm(null);
    cancelPicking();
  };

  const redo = () => {
    if (!canRedo || !redoStep()) return;
    setSimplifyCm(null);
    cancelPicking();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      // in a text field undo and redo are the typing's own
      const t = e.target;
      const typing =
        t instanceof HTMLTextAreaElement ||
        (t instanceof HTMLElement && t.isContentEditable) ||
        (t instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'color', 'file'].includes(t.type));
      if ((e.ctrlKey || e.metaKey) && typing) return;
      // ctrl+y, or ctrl+shift+z as on a mac
      if ((e.ctrlKey || e.metaKey) && (key === 'y' || (key === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && key === 'z') {
        e.preventDefault();
        undo();
      }
      if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) {
        // decorating: the picture to set let go, else what's picked
        if (mode === 'decor' && decor?.look) setDecor({...decor, look: null, copy: null});
        else if (mode !== 'idle' && mode !== 'decor') cancelPicking();
        else deselect();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const applySimplify = () => {
    if (shownMap && selectedArea && baseOutline && simplified) {
      remember();
      keepOriginal(selectedArea.id, baseOutline, simplified);
      setMap(shownMap);
    }
    setSimplifyCm(null);
  };

  const updateProperties: UpdateArea = (patch, undoable = true) => {
    if (!map || !selectedArea) return;
    // typing on in a field that kept focus through a save: the first change still gets its undo step
    if (undoable || !edited) remember();
    // (a mow angle set wins on any mower: the planner would take its own first)
    const change = os || typeof patch.angle === 'number' ? osTidy(selectedArea.properties, patch) : patch;
    setMap({
      ...map,
      areas: map.areas.map((a) => (a.id === selectedArea.id ? {...a, properties: {...a.properties, ...change}} : a)),
    });
  };

  const deleteArea = () => {
    if (!map || !selectedArea) return;
    if (confirmDelete !== selectedArea.id) {
      setConfirmDelete(selectedArea.id);
      return;
    }
    remember();
    setMap({...map, areas: map.areas.filter((a) => a.id !== selectedArea.id)});
    setSelectedAreaId(null);
    setConfirmDelete(null);
  };

  // the mower goes through the mow areas in the order they have in map.json
  const mowAreas = map?.areas.filter((a) => a.properties.type === 'mow') ?? [];

  const moveInOrder = (id: string, by: number) => {
    if (!map || !idle) return;
    const order = [...mowAreas];
    const i = order.findIndex((a) => a.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    // only the mow areas swap places, everything else stays where it is
    const slots = map.areas.flatMap((a, k) => (a.properties.type === 'mow' ? [k] : []));
    const areas = [...map.areas];
    slots.forEach((slot, k) => (areas[slot] = order[k]));
    remember();
    setMap({...map, areas});
  };


  // a pin moves as a whole, by its middle
  const moveVertex = (areaId: string, vertexIndex: number, x: number, y: number) => {
    setMap((prev) =>
      prev
        ? {
            ...prev,
            areas: prev.areas.map((a) =>
              a.id !== areaId
                ? a
                : isPin(a)
                  ? {...a, outline: pinSquare(x, y)}
                  : {...a, outline: a.outline.map((p, i) => (i === vertexIndex ? {x, y} : p))},
            ),
          }
        : prev,
    );
  };

  const insertVertex = (areaId: string, vertexIndex: number, x: number, y: number) => {
    remember();
    setMap((prev) =>
      prev
        ? {
            ...prev,
            areas: prev.areas.map((a) =>
              a.id === areaId ? {...a, outline: a.outline.toSpliced(vertexIndex, 0, {x, y})} : a,
            ),
          }
        : prev,
    );
  };

  const deleteVertex = (areaId: string, vertexIndex: number) => {
    remember();
    setMap((prev) =>
      prev
        ? {
            ...prev,
            areas: prev.areas.map((a) => (a.id === areaId ? {...a, outline: a.outline.toSpliced(vertexIndex, 1)} : a)),
          }
        : prev,
    );
  };

  const startSplit = () => {
    setSimplifyCm(null);
    setMode('split');
    setPendingPoints([]);
  };

  const startDraw = () => {
    setSelectedAreaId(null);
    setSimplifyCm(null);
    setMode('draw');
    setPendingPoints([]);
  };

  function cancelPicking() {
    setMode('idle');
    setPendingPoints([]);
    setOtherId(null);
  }
  // cutting, merging and aligning end with the picked area gone from the map (taken off it on the mower)
  if (map && !selectedArea && editMode !== 'idle' && editMode !== 'draw') cancelPicking();

  const clicked = map?.areas.find((a) => a.id === otherId) ?? null;
  // an unsettled one isn't taken (FrameAsk), it would bring its old place into this one
  const otherHeld = !!frameOpen(clicked);
  const other = otherHeld ? null : clicked;
  const merged = mode === 'merge' && selectedArea && other ? mergeOutlines(selectedArea.outline, other.outline) : null;

  const mowsBy = {om, offsetIsAbsolute, planner: slic3r ? null : plannerSettings};
  const applyMerge = () => {
    if (!map || !selectedArea || !other || !merged) return;
    // keeps the id of the selected one like its name and settings, schedules and pauses pick areas by it
    const area = {...withDirection(selectedArea, mowsBy), outline: merged.outline};
    // in the place of the first of the two, the order in map.json is the mowing order
    const first = map.areas.find((a) => a.id === selectedArea.id || a.id === other.id)!;
    remember();
    setMap({
      ...map,
      areas: map.areas.flatMap((a) => (a === first ? [area] : a.id === selectedArea.id || a.id === other.id ? [] : [a])),
    });
    setSelectedAreaId(area.id);
    cancelPicking();
  };

  // what's left of the selected area with the other one taken out
  const subtracted =
    mode === 'subtract' && selectedArea && other ? subtractOutline(selectedArea.outline, other.outline, !standing(selectedArea)) : null;
  // an obstacle inside the area isn't mowed anyway, cutting the area open around it changes nothing
  const subtractable = !!subtracted?.pieces.length && !(other?.properties.type === 'obstacle' && subtracted.cut > 0);

  const applySubtract = () => {
    if (!map || !selectedArea || !subtracted || !subtractable) return;
    // the biggest piece comes first
    const pieces = piecesOf(withDirection(selectedArea, mowsBy), subtracted.pieces, map.areas);
    remember();
    setMap({...map, areas: map.areas.flatMap((a) => (a.id === selectedArea.id ? pieces : [a]))});
    setSelectedAreaId(pieces[0].id);
    cancelPicking();
  };

  // laying one against the other: a mowing area stays as it is, unless both are (then the selected one moves)
  const [moving, fixed] = mode === 'snap' && selectedArea && other ? movingOf(selectedArea, other) : [null, null];
  const laid = moving && fixed ? layAgainst(moving.outline, fixed.outline, snapCm / 100) : null;

  const applySnap = () => {
    if (!map || !moving || !laid?.valid) return;
    remember();
    setMap({...map, areas: map.areas.map((a) => (a.id === moving.id ? {...a, outline: laid.outline} : a))});
    cancelPicking();
  };

  const finishDraw = () => {
    if (!map || pendingPoints.length < 3) return;
    const newArea = {
      id: generateId(),
      properties: {type: 'mow', active: true},
      outline: pendingPoints,
    };
    remember();
    setMap({...map, areas: [...map.areas, newArea]});
    setSelectedAreaId(newArea.id);
    setMode('idle');
    setPendingPoints([]);
  };

  const handleCanvasClick = (x: number, y: number) => {
    if (mode === 'decor') {
      placePin(x, y);
      return;
    }

    if (mode === 'draw') {
      setPendingPoints((prev) => [...prev, {x, y}]);
      return;
    }

    if (mode === 'split') setPendingPoints((prev) => [...prev, {x, y}]);
  };

  const splitPreview: Point[][] | null =
    mode === 'split' && selectedArea
      ? cutShape
        ? cutOut(selectedArea.outline, pendingPoints)
        : splitByPath(selectedArea.outline, pendingPoints)
      : null;

  const applySplit = () => {
    if (!map || !selectedArea || !splitPreview) return;
    const pieces = piecesOf(withDirection(selectedArea, mowsBy), splitPreview, map.areas);
    remember();
    setMap({
      ...map,
      areas: map.areas.flatMap((a) => (a.id === selectedArea.id ? pieces : [a])),
    });
    // a cut out shape is the new one, likely to be renamed next
    setSelectedAreaId(pieces[pieces.length - 1 - (cutShape ? 0 : 1)].id);
    setMode('idle');
    setPendingPoints([]);
  };

  // backups of the map kept in the container, and one shown instead of the editor
  const datum = datumFromParams(params);
  const {
    backups,
    mapSha,
    onMower,
    blocked,
    datumNote,
    restoreWithoutBackup,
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
  } = useMapBackups(liveMap, map, datum, (put, before, shown, jobDropped) => {
    if (shown) {
      dropEdits();
      took(put, before);
      setSelectedAreaId(null);
    }
    if (!jobDropped && endsJob(interrupted, before, put)) dropJob();
  }, dropJob, askJob);
  // restoring the backup shown ends the job the mower interrupted
  const restoreEnds = !!preview && endsJob(interrupted, liveMap, preview.map);

  // an openmower that doesn't know the newer area settings drops them when saving, noticed once its map comes back
  const [newSaved, setNewSaved] = useState<{areas: MowerMap['areas']; before: MowerMap | null} | null>(null);
  const dropped = useMemo(() => {
    if (!newSaved || !liveMap || liveMap === newSaved.before) return [];
    const lost = new Set<string>();
    for (const a of newSaved.areas) {
      const now = liveMap.areas.find((x) => x.id === a.id);
      if (!now) continue;
      for (const k of droppedSettings(a, now)) lost.add(k);
    }
    return [...lost];
  }, [newSaved, liveMap]);
  const settingsLost = dropped.filter((k) => k !== 'drawn');
  const droppedNote =
    [
      settingsLost.length
        ? tr(om ? "Your OpenMower version doesn't know {what} yet, it was lost when saving." : "The mower's software doesn't know {what} yet, it was lost when saving.", {
            what: [...new Set(settingsLost.map((k) => `"${tr(DROPPED_WORDS[k])}"`))].join(', '),
          })
        : '',
      // the planner would take a drawn edge for the path of the mower's middle and go up to half its width past it
      dropped.includes('drawn')
        ? om
          ? tr(
              "Your OpenMower version doesn't keep which outlines were drawn by hand. The MowBite Planner then treats them as recorded and can go up to half the mower's width past a drawn line. Update OpenMower.",
            )
          : tr(
              "The mower's software doesn't keep which outlines were drawn by hand. The MowBite Planner then treats them as recorded and can go up to half the mower's width past a drawn line. Update the mower's software.",
            )
        : '',
    ]
      .filter(Boolean)
      .join(' ') || null;

  // anyway: asked already (decorating asks on its own), saved while the mower is busy too. next: the map to save, the one
  // edited unless it was just put together with the mower's. true once it's on the mower
  const handleSave = async (anyway = false, next = map) => {
    if (!next) return false;
    const ends = endsJob(interrupted, liveMap, next);
    // a job under way keeps the lanes of the old map, one interrupted ends with the save: asked first
    if (saveQuestion(idle, live, ends, jobKept(next)) && !saveWarning && !anyway) {
      setSaveWarning(true);
      return false;
    }
    if (external && dirty && !anyway && !conflictArmed) {
      setArmedFor(liveMap);
      requestAnimationFrame(() => showUnderMap(conflictRef.current));
      return false;
    }
    setSaveWarning(false);
    setSaving(true);
    setSaveError(null);
    // the pins the edits took away (and the ones set while decorating and gone again): what's kept for their pictures
    // goes once it's saved. not a pin set somewhere else meanwhile, a backup can still bring that one back
    const pins = [...((base ?? liveMap)?.areas.filter(isPin).map((a) => a.id) ?? []), ...Object.keys(decor?.kept ?? {}).filter((id) => !decor?.start?.areas.some((a) => a.id === id && !isPin(a)))];
    const gone = [...new Set(pins)].filter((id) => !next.areas.some((a) => a.id === id));
    try {
      // a change to what the planner plans from asks first while it holds a mow's plans, unless the save ends that job
      if (!ends && newLanes(next) && !(await askJob())) return false;
      // the version on the mower goes into the backups first, so every save can be undone. without that only when asked
      if ((await backupFirst.first(liveMap, 'before saving')) === 'failed') return false;
      offLateDrop.current();
      lateSave.current = {map: next, gone, before: liveMap, ends};
      await saveMap(next, {edits: true});
      // the mower's map can come back before its answer, then that took it already (below)
      const taken = lateSave.current === null;
      lateSave.current = null;
      setArmedFor(null);
      backupFirst.reset();
      // edits made while it saved stay and go on from the saved map
      if (!taken) {
        took(next, liveMap);
        if (latest.current === next) saved(next, gone, liveMap);
        else rebase(next);
        if (ends) dropJob();
      }
      return true;
    } catch (e) {
      // no answer: it may still get there, then it's saved after all (below)
      if (!(e instanceof RpcError && e.code === 'timeout')) lateSave.current = null;
      else if (ends) offLateDrop.current = whenMowerHas(next, dropLateJob, liveMap);
      setSaveError(rpcErrorText(e));
      return false;
    } finally {
      setSaving(false);
    }
  };
  // a map on the mower: back to the mower's map (it comes back from there with it), the pictures of the pins the edits
  // took away go
  const saved = (next: MowerMap, gone: string[], before: MowerMap | null) => {
    setNewSaved({areas: next.areas.filter((a) => NEW_AREA_SETTINGS.some((k) => a.properties[k] !== undefined)), before});
    dropEdits('originals');
    dropLooks(gone);
    // a round of decorating left for after mowing is saved with it
    if (decor && !decor.on) setDecor(null);
    void refreshBackups();
  };
  // a save the mower didn't answer in time: once its map comes back from there it's saved after all, not a change from
  // somewhere else. edits made meanwhile stay and go on from it
  const lateSave = useRef<{map: MowerMap; gone: string[]; before: MowerMap | null; ends: boolean} | null>(null);
  // the job it ends dropped once its map is on the mower, also while the editor is hidden. once: ends goes false here, the
  // effect below takes the save away, whichever comes first. called off by the next save
  const offLateDrop = useRef(() => {});
  const dropLateJob = () => {
    const late = lateSave.current;
    if (!late?.ends) return;
    late.ends = false;
    dropJob();
  };
  // the map as edited now, for a save that answers after more edits
  const latest = useRef(map);
  useEffect(() => {
    latest.current = map;
  });
  useEffect(() => {
    const late = lateSave.current;
    if (!late || !liveMap || !sameContent(liveMap, late.map, late.before)) return;
    lateSave.current = null;
    setSaveError(null);
    if (late.ends) dropJob();
    if (map === late.map) saved(late.map, late.gone, late.before);
    else rebase(liveMap);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the mower's map comes
  }, [liveMap]);

  // decorating: what has to come first, the garden style (pictures are drawn only there) or the changes to areas saved
  // (finish saves pins only). saved from there it starts once the map is the mower's again (next)
  const [decorAsk, setDecorAsk] = useState<'style' | 'save' | null>(null);
  // ?planner=layout from the overview: nothing picked, and the row for who picks the passes and the lane spacing shown
  // once the planner's settings are there
  const urlPlanner = search.get('planner');
  const [cameFor, setCameFor] = useState<string | null>(null);
  if (urlPlanner !== cameFor) {
    setCameFor(urlPlanner);
    if (urlPlanner) deselect();
  }
  const toLayout = useRef(false);
  useEffect(() => {
    toLayout.current = urlPlanner === 'layout';
  }, [urlPlanner]);
  useEffect(() => {
    const row = toLayout.current ? document.getElementById(LAYOUT_ROW) : null;
    const fold = row?.closest<HTMLDetailsElement>('details[id^="fold-"]');
    if (!fold) return;
    toLayout.current = false;
    fold.open = true;
    showUnderMap(row);
  });

  // another page opened (the page is kept hidden meanwhile, MapKeeper): a delete armed and a question asked here don't
  // wait for it to come back
  useLayoutEffect(
    () => () => {
      setConfirmDelete(null);
      setDecorAsk(null);
    },
    [],
  );
  const [decorNext, setDecorNext] = useState(false);
  // finish tapped while the mower is out, asked first
  const [decorBusy, setDecorBusy] = useState(false);
  // saved or left for after mowing, said for a moment on the map
  const [decorNote, setDecorNote] = useState<string | null>(null);
  // a question before decorating, brought into view under the map
  const askRef = useRef<HTMLDivElement>(null);
  useEffect(() => showUnderMap(askRef.current), [decorAsk]);
  // a pin just taken away, for 5 s with the way back (map: the map then, after any other change the way back is gone)
  const [removed, setRemoved] = useState<{what: string; map: MowerMap} | null>(null);
  const garden = drawsPictures(settings);
  // no area to list yet (pictures standing by themselves aren't any)
  const noAreas = !map?.areas.some((a) => !isPin(a));
  // (against the map the edits started from: a change on the mower meanwhile isn't one of ours)
  const areasChanged = !!map && !!liveMap && !onlyPinsChanged(base ?? liveMap, map);
  const pickedPin = mode === 'decor' && selectedArea && isPin(selectedArea) ? selectedArea : null;

  const startDecor = () => {
    if (!map) return;
    // the pictures as they are now, a round left for after mowing and not saved since keeps what it kept then
    const now = looksOf(settingsStore.snapshot(), map.areas.filter(decorated).map((a) => a.id));
    setDecor({on: true, look: null, copy: null, kept: decor ? {...now, ...decor.kept} : now, start: map});
    setDecorAsk(null);
    setDecorBusy(false);
    setSelectedAreaId(null);
    setSimplifyCm(null);
    setConfirmDelete(null);
    cancelPicking();
  };
  const enterDecor = () => {
    if (!garden) setDecorAsk('style');
    else if (areasChanged) setDecorAsk('save');
    else startDecor();
  };
  const decorInGarden = () => {
    saveSettings({...settingsStore.snapshot(), mapStyle: 'garden'});
    if (areasChanged) setDecorAsk('save');
    else startDecor();
  };
  if (decorNext && !dirty) {
    setDecorNext(false);
    startDecor();
  }
  // ?decorate=1 from the dashboard's layers: right into it once the map is there, unless something else is going on
  const urlDecorate = search.has('decorate');
  const [decorCame, setDecorCame] = useState(false);
  if (urlDecorate !== decorCame && (!urlDecorate || map)) {
    setDecorCame(urlDecorate);
    if (urlDecorate && mode === 'idle') enterDecor();
  }

  // the picture picked set where the map was tapped, a pin of its own, picked right away. once: the next one is picked
  // again
  const placePin = (x: number, y: number) => {
    if (!map || !decor?.look) return;
    const look = decor.look;
    const id = generateId();
    remember();
    setMap({...map, areas: [...map.areas, {id, properties: {type: 'decor', pin: true, name: tr(PICTURES[look].label)}, outline: pinSquare(x, y)}]});
    // its size written down too: a MowBite that doesn't know pins yet still draws it that big
    const copy = decor.copy ?? {};
    saveSettings(withLooks(settingsStore.snapshot(), {[id]: {...copy, looks: look, lookSizes: copy.lookSizes ?? pinSize(look)}}));
    setDecor({...decor, look: null, copy: null, kept: {...decor.kept, [id]: {}}});
    setSelectedAreaId(id);
    tick();
  };
  const armPin = (look: Look | null) => {
    if (decor) setDecor({...decor, look, copy: null});
  };
  // another one like the pin picked with the next tap, its color, size and direction along. again: none after all
  const copyPin = () => {
    if (!decor || !pickedPin) return;
    if (decor.copy) setDecor({...decor, look: null, copy: null});
    else setDecor({...decor, look: areaLook(pickedPin, settings.looks), copy: looksOf(settings, [pickedPin.id])[pickedPin.id]});
  };
  const removePin = () => {
    if (!map || !pickedPin) return;
    const next = {...map, areas: map.areas.filter((a) => a.id !== pickedPin.id)};
    remember();
    setMap(next);
    setSelectedAreaId(null);
    setRemoved({what: tr(PICTURES[areaLook(pickedPin, settings.looks)].label), map: next});
  };
  useEffect(() => {
    if (!removed) return;
    const t = setTimeout(() => setRemoved(null), 5000);
    return () => clearTimeout(t);
  }, [removed]);
  useEffect(() => {
    if (!decorNote) return;
    const t = setTimeout(() => setDecorNote(null), 4000);
    return () => clearTimeout(t);
  }, [decorNote]);
  // another picture in the picked pin's place: its name goes along, it's drawn by that where its settings aren't known
  const swapPin = (look: Look) => updateProperties({name: tr(PICTURES[look].label)}, false);

  const closeDecor = () => {
    setDecor(null);
    setDecorBusy(false);
    setSelectedAreaId(null);
    setRemoved(null);
  };
  // finish: the map saved once, with the pins (asked first while the mower is out), put together first with a change on
  // the mower meanwhile (only pins were changed here). nothing changed on the map: only closed, the pictures' settings
  // count at once anyway, those of pins set and gone again go
  const finishDecor = async (anyway = false) => {
    if (!dirty) {
      if (decor) restoreLooks(goneLooks(decor.kept, map));
      return closeDecor();
    }
    if ((!idle || !live) && !anyway) return setDecorBusy(true);
    setDecorBusy(false);
    if (!(await handleSave(true, external && !turned ? mergeExternal() : map))) return;
    closeDecor();
    setDecorNote(tr('Decoration saved on the mower'));
  };
  // after mowing: closed, what it changed stays here unsaved, decorating again goes on with it
  const decorLater = () => {
    if (decor) setDecor({...decor, on: false, look: null, copy: null});
    setDecorBusy(false);
    setSelectedAreaId(null);
    setRemoved(null);
    setDecorNote(tr("Kept in the app. Later: the map's layers, Map settings, Decorate, then Finish."));
  };
  // a round left for after mowing whose changes are gone meanwhile (dropped, a backup restored): over, the pictures of its
  // pins no longer on the map as they were
  useEffect(() => {
    if (!decor || decor.on || edited) return;
    restoreLooks(goneLooks(decor.kept, liveMap));
    setDecor(null);
  }, [decor, edited, liveMap, setDecor]);
  // called off: the pins as they are on the mower, all pictures as they were. the outlines from before reducing points
  // stay (pins don't change them), with nothing changed on the map the steps to undo and redo too
  const cancelDecor = () => {
    if (!decor) return;
    if (map && liveMap && base && !onlyPinsChanged(base, map)) {
      remember();
      setMap(pinsFrom(map, turned ? base : liveMap));
    } else if (dirty) dropEdits('originals');
    restoreLooks(decor.kept);
    closeDecor();
  };
  // something cancel throws away: a change to the map or to the pictures
  const decorChanged = dirty || (!!decor && withLooks(settings, decor.kept) !== settings);

  // the selected mowing area's angle and plan (MowSettings), with the planner in its menu
  const mowProps =
    selectedArea && mode === 'idle' && simplifyCm === null && selectedArea.properties.type === 'mow'
      ? {
          area: selectedArea,
          autoAngle,
          lanesAt,
          turnedOn,
          globalValue,
          remember,
          update: updateProperties,
          showStripes,
          onToggleStripes: () => setShowStripes(!showStripes),
          onAngleEdit: touchAngle,
          toolWidth,
          mismatch,
          previewCorrection,
          planFromMower: !!realPlan,
          planChosen: plan?.chosen,
          planDuration: realPlan?.duration,
          planZones: realPlan?.zones?.length,
          byPlanner: !!plannerSettings,
          strip,
          planAngle: realPlan?.angle,
          planLength: shownArea?.properties.mowable === false || shownArea?.properties.active === false ? 0 : planLength,
          onPreviewCorrection: (deg: number) => setCorrection({id: selectedAreaId, deg}),
          angle: {offset: angleOffset, offsetIsAbsolute, increment: angleIncrement},
          onSaveCase: planRequest
            ? () =>
                savePlanCase({
                  areaId: selectedArea.id,
                  areaName: selectedArea.properties.name ?? '',
                  request: planRequest,
                  map: liveMap,
                  params,
                })
            : undefined,
        }
      : null;
  // what saving now does besides, asked first: the mower out or not known to be in, or a job it interrupted that ends
  const ask = saveQuestion(idle, live, saveEnds, saveKeeps);
  const saveAsk =
    ask === 'offline'
      ? tr(
          "No connection to the mower right now, so it's unclear whether it's out. A mow in progress keeps the lanes it planned on the old map, even through a new obstacle. Better save once it can be reached again.",
        )
      : ask === 'busy'
        ? tr('The mower is busy (mowing, docking or recording). A mow in progress keeps the lanes it planned on the old map, even through a new obstacle. Better save once it is done.')
        : ask === 'ends'
          ? tr('The interrupted mow was planned on the old map, saving ends it. The next start plans on the new one.')
          : ask === 'keeps'
            ? tr(JOB_KEPT)
            : null;
  // the same on the bar and on the map
  const saveLabel = saving ? tr('saving…') : (external && dirty) || warnings || (saveWarning && !!saveAsk) ? tr('Save anyway') : tr('Save map');

  return (
    <div className={styles.page} data-map-editor>
      <main className={styles.main}>
        <TitleRow className={styles.titleRow}>
          <h1>
            <TitleMark />
            {tr('Map')}
          </h1>
        </TitleRow>

        {/* decorating the map stays at the top */}
        <div className={[styles.editor, pinned || mode === 'decor' ? styles.pinned : ''].filter(Boolean).join(' ')}>
          <div className={styles.mapCol}>
            {/* phones: undo, redo and finish on the map while decorating, the panel under it has the pictures */}
            {mode === 'decor' && !preview && (
              <div className={styles.mapSave}>
                <button className={styles.pillButton} onClick={undo} disabled={!canUndo} aria-label={tr('Undo')}>
                  ↶
                </button>
                <button className={styles.pillButton} onClick={redo} disabled={!canRedo} aria-label={tr('Redo')}>
                  ↷
                </button>
                <button
                  className={[styles.pillButton, styles.saveButton, dirty ? styles.unsaved : ''].join(' ')}
                  onClick={() => void finishDecor()}
                  disabled={saving}
                >
                  {saving ? tr('saving…') : tr('Finish')}
                </button>
              </div>
            )}
            {removed && removed.map === map && mode === 'decor' && (
              <p className={styles.mapToast}>
                {tr('{what} removed', {what: removed.what})}
                <button
                  onClick={() => {
                    undo();
                    setRemoved(null);
                  }}
                >
                  {tr('Undo')}
                </button>
              </p>
            )}
            {decorNote && <p className={[styles.mapToast, styles.mapToastLong].join(' ')}>{decorNote}</p>}
            {pickedProblem && shownMap && (
              <div className={styles.previewBar}>
                <span>{problemText(pickedProblem, shownMap)}</span>
                <button onClick={() => setProblemPick(null)} aria-label={tr('Close')}>
                  ×
                </button>
              </div>
            )}
            {pickedText && (
              <div className={styles.previewBar}>
                <span>{pickedText}</span>
                <button onClick={() => setFitPick(null)} aria-label={tr('Close')}>
                  ×
                </button>
              </div>
            )}
            {spot && (
              <div className={styles.spot}>
                <span>{spot.msg || tr('Marked spot')}</span>
                <button onClick={() => setSpotClosed(search.get('at'))} aria-label={tr('Close')}>
                  ×
                </button>
              </div>
            )}
            {preview && (
              <div className={styles.previewBar}>
                <span>{tr('Preview: {what}', {what: preview.label})}</span>
                <button onClick={closePreview} aria-label={tr('Close')}>
                  ×
                </button>
              </div>
            )}
            {preview && <LiveMapView zoomable map={preview.map} datum={datumFromParams(params)} />}
            {!preview && shownMap && (
              <LiveMapView
                zoomable
                viewKey="editor"
                pin={mode === 'decor' ? undefined : {on: pinned, onToggle: togglePinned}}
                snap={mode === 'decor' ? undefined : {on: snapOn, onToggle: toggleSnap}}
                map={shownMap}
                stillMap={stillMap ?? undefined}
                emergency={emergency}
                track={simShown ? undefined : trackShown}
                beforeTrack={trackShown && !simShown ? before : undefined}
                pastTrack={
                  simShown
                    ? undefined
                    : viewJob?.segments?.map((s) => ({
                        points: s.points.map(([x, y]) => ({x, y})),
                        blades: !!s.attributes.blades,
                      }))
                }
                sim={simShown}
                leftPieces={simLeft}
                navErrors={simResult?.navErrors}
                selectedAreaId={selectedAreaId}
                onSelectArea={selectArea}
                onMoveVertex={simplifyCm === null && (mode === 'idle' || mode === 'decor') ? moveVertex : undefined}
                onDragStart={remember}
                onDragging={dragging}
                onDecorate={mode === 'idle' ? enterDecor : undefined}
                // the start of a pinch, nothing to redo
                onDragCancel={() => undoStep(false)}
                onUndo={undo}
                onInsertVertex={simplifyCm === null && mode !== 'decor' ? insertVertex : undefined}
                onDeleteVertex={simplifyCm === null && mode !== 'decor' ? deleteVertex : undefined}
                pickingPoints={mode === 'split' || mode === 'draw'}
                onClickEmpty={deselect}
                decor={mode === 'decor' ? {armed: !!decor?.look} : undefined}
                // (decorating stays in the garden style, the pictures are set and picked on it)
                mapStyle={mode === 'decor' ? 'garden' : settings.dashboard?.realMap ? 'real' : undefined}
                onReal={mode === 'decor' ? undefined : switchRealMap}
                datum={datumFromParams(params)}
                orderLabels={
                  mowAreas.length > 1 && !selectedArea
                    ? Object.fromEntries(mowAreas.map((a, i) => [a.id, i + 1]))
                    : undefined
                }
                pendingPoints={pendingPoints}
                onCanvasClick={handleCanvasClick}
                onMovePending={(i, x, y) => setPendingPoints((prev) => prev.map((p, j) => (j === i ? {x, y} : p)))}
                onInsertPending={(i, x, y) => setPendingPoints((prev) => prev.toSpliced(i, 0, {x, y}))}
                onRemovePending={(i) => setPendingPoints((prev) => prev.toSpliced(i, 1))}
                // the area being mowed shows how far the mower got instead of its plan
                stripes={progress && progress.areaId === selectedAreaId ? undefined : stripes}
                loops={progress && progress.areaId === selectedAreaId ? undefined : plan?.loops}
                pieces={progress && progress.areaId === selectedAreaId ? undefined : plan?.pieces}
                openLoops={!!plan?.open}
                planAnyway={angleEditing}
                progress={progress ?? undefined}
                preview={splitPreview ?? (merged ? [merged.outline] : subtractable ? subtracted?.pieces : laid?.valid ? [laid.outline] : undefined)}
                overlay={moved ? [{points: moved, color: 'blue', closed: true}] : undefined}
                markers={spot || problemSpots.length ? [...(spot ? [spot] : []), ...problemSpots] : undefined}
                // (the spot from the activity page has its message above the map already)
                onMarkerPick={(i) => {
                  const n = i - (spot ? 1 : 0);
                  if (n >= 0) setProblemPick(n === pickedIndex ? null : {problems, index: n});
                }}
                bodySpots={bodySpots ?? undefined}
                bodySpace={realPlan?.checks?.space}
                fitPlaces={realPlan?.checks?.places}
                fitPicked={fitPlace ? fitPick!.index : null}
                onFitPick={(index) => setFitPick(index === null ? null : {plan: realPlan, index})}
                turnPlaces={realPlan?.checks?.turns}
                marginPlaces={simResult ? simResult.touches : marginPlaces.length ? marginPlaces : undefined}
                jumpPlaces={realPlan?.checks ? [...realPlan.checks.jumps, ...realPlan.checks.unchecked] : undefined}
                focus={spot ?? undefined}
                obstacles={seenShown}
                obstaclePicked={seenCard?.id ?? null}
                onObstaclePick={(id) => {
                  setSeenPicked(id);
                  if (id !== null) deselect();
                }}
              />
            )}
            {!preview && seenCard && <ObstacleCard obstacle={seenCard} onClose={() => setSeenPicked(null)} />}

            {!preview && selectedArea && mode === 'idle' && simplifyCm === null && selectedArea.properties.type === 'mow' && !simClock && (
              <AngleOnMap area={selectedArea} autoAngle={autoAngle} lanesAt={lanesAt} remember={remember} update={updateProperties} onEdit={touchAngle} />
            )}
            {!preview && simClock && <SimPlayer clock={simClock} onClose={() => setSim((s) => (s ? {...s, shown: false} : s))} />}


            {/* waiting for the planner right under the map, what sits on the map's bottom edge moves up with it */}
            <div className={styles.underMap}>
              <PlannerWaiting />
            </div>
            {!map && (
              <NoConnection>
                <p className={styles.dim}>{tr('waiting for map…')}</p>
              </NoConnection>
            )}
          </div>

          <div className={styles.panel}>
            {jobStays && (
              <p className={styles.warning}>
                {tr('The map is on the mower, but the interrupted mow still follows the old map. Discard it on the dashboard before the next start.')}
              </p>
            )}
            {preview ? (
              <RestorePanel
                areas={preview.map.areas.filter((a) => !isPin(a)).length}
                backedUp={!!backups && !restoreWithoutBackup}
                idle={idle}
                live={live}
                ends={restoreEnds}
                keeps={jobKept(preview.map)}
                unsaved={dirty}
                restoring={restoring}
                confirm={confirmRestore}
                error={restoreError?.text ?? null}
                errorHelp={restoreError?.help}
                datumNote={datumNote}
                onMower={onMower}
                blocked={blocked}
                onRestore={() => (confirmRestore ? void restore(restoreEnds) : setConfirmRestore(true))}
                onDisarm={() => setConfirmRestore(false)}
                onClose={closePreview}
              />
            ) : (
              <>
              {decorAsk === 'style' && !garden && mode === 'idle' && (
                <div ref={askRef} className={styles.warning}>
                  <p>{tr('Pictures are only drawn in the garden style.')}</p>
                  <div className={styles.inlineRow}>
                    <button className={styles.pillButton} onClick={decorInGarden}>
                      {tr('Turn on the garden style')}
                    </button>
                    <button className={styles.pillButton} onClick={() => setDecorAsk(null)}>
                      {tr('Cancel')}
                    </button>
                  </div>
                </div>
              )}
              {decorAsk === 'save' && areasChanged && mode === 'idle' && (
                <div ref={askRef} className={styles.warning}>
                  {/* the mower out or a job it interrupted: asked here, not in the warning further down */}
                  <p>
                    {tr('Save your map changes first.')}
                    {saveAsk && ` ${saveAsk}`}
                  </p>
                  <div className={styles.inlineRow}>
                    <button
                      className={styles.pillButton}
                      // (a change on the mower meanwhile put together with these first, like finishing does)
                      onClick={() => void handleSave(true, external ? (mergeExternal() ?? map) : map).then((ok) => setDecorNext(ok))}
                      disabled={saving}
                    >
                      {saving ? tr('saving…') : saveAsk ? tr('Save anyway') : tr('Save map')}
                    </button>
                    <button className={styles.pillButton} onClick={() => setDecorAsk(null)}>
                      {tr('Cancel')}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'decor' && map && decor && (
                <DecorPanel
                  areas={map.areas}
                  picked={selectedArea}
                  armed={decor.look ? {look: decor.look, copy: !!decor.copy} : null}
                  canUndo={canUndo}
                  canRedo={canRedo}
                  unsaved={dirty}
                  saving={saving}
                  busy={decorBusy && (!idle || !live)}
                  offline={!live}
                  error={saveError}
                  changed={decorChanged}
                  onArm={armPin}
                  onCopy={copyPin}
                  onRemove={removePin}
                  onUndo={undo}
                  onRedo={redo}
                  onFinish={() => void finishDecor()}
                  onSaveAnyway={() => void finishDecor(true)}
                  onLater={decorLater}
                  onCancel={cancelDecor}
                  onSwap={swapPin}
                />
              )}


              {mode === 'idle' && asking && (
                <FrameAsk
                  key={asking.id}
                  part={asking}
                  choice={frameAs}
                  idle={idle && live}
                  unsaved={dirty}
                  onChoice={(as) => setFrameChoice(as && {id: asking.id, as})}
                  onSelect={selectArea}
                />
              )}

              {mode === 'idle' && map && <Problems problems={problems} map={map} onSelect={selectArea} />}

              {/* (finishing decorating puts both together by itself) */}
              {external && dirty && mode !== 'decor' && (
                <div ref={conflictRef} className={[styles.warning, conflictArmed ? styles.warningArmed : ''].join(' ')}>
                  {turned ? (
                    <p>{tr("An update converted the map on the mower. Your unsaved changes no longer match it and can't be saved.")}</p>
                  ) : (
                    <p>
                      {tr(
                        'The map on the mower was changed since you started editing here (another app or device, or a recording). Saving puts your version in its place.',
                      )}{' '}
                      {/* the save backs up the mower's map first when backups work */}
                      {backups ? tr('That change is then only in the backups.') : tr('That change would be lost.')}
                    </p>
                  )}
                  {!turned && <a onClick={mergeExternal}>{tr('merge both (what only one side changed is kept)')}</a>}
                  <a
                    onClick={() => {
                      dropEdits();
                      setSelectedAreaId(null);
                      cancelPicking();
                    }}
                  >
                    {tr('discard my changes and load it')}
                  </a>
                </div>
              )}

              {mergeNote && dirty && <p className={styles.warning}>{mergeNote}</p>}

              {saveWarning && saveAsk && (
                <div className={styles.warning}>
                  <p>{saveAsk}</p>
                  <a onClick={() => setSaveWarning(false)}>{tr("don't save for now")}</a>
                </div>
              )}

              {/* nothing picked: the settings for all areas first, a new area, the track, then the areas and the backups */}
              {map && !selectedArea && mode === 'idle' && (
                <>
                  {/* without the planner (or with OpenMower's slic3r planning) OpenMower's own values for all areas */}
                  {plannerBusy && (
                    <Fold id="plannerAll" title={tr('Planner for all areas')} hint={tr('For every area without values of its own')}>
                      <p className={styles.dim}>{tr('Shows up once the planner answers.')}</p>
                    </Fold>
                  )}
                  {(!plannerSettings || slic3r) && !plannerBusy && canSetParams && !os && (
                    <Fold id="mowingAll" title={tr('Mowing for all areas')} hint={tr('For every area without values of its own')}>
                      <div className={styles.foldCards}>
                        <section className={settingsStyles.card}>
                          <OpenMowerMowing styles={settingsStyles} />
                        </section>
                      </div>
                    </Fold>
                  )}

                  {/* everything for the planner is here at the map: for all areas, an area's own with the area */}
                  {plannerSettings && (
                    <Fold id="plannerAll" title={tr('Planner for all areas')} hint={tr('For every area without values of its own')}>
                      <PlannerSimple
                        toolWidth={toolWidth}
                        omIncrement={angleIncrement}
                        map={map}
                        onSelectArea={selectArea}
                        expert={
                          <div className={styles.foldCards}>
                            <PlannerSettings styles={settingsStyles} />
                          </div>
                        }
                      />
                    </Fold>
                  )}

                  <NewArea empty={noAreas} unsaved={dirty} onDraw={startDraw} />
                  {jobList && jobList.length > 0 && (
                    <TrackPicker
                      jobs={jobList}
                      selected={viewJob?.id ?? null}
                      segments={viewJob?.segments}
                      onSelect={(id) => showJob(id ?? '')}
                      onClearLive={trackPoints(track) > 1 ? () => void clearTrack() : undefined}
                      lastRun={trackPoints(track) > 1 ? lastRun : null}
                    />
                  )}
                  {!noAreas && (
                    <OrderBox
                      areas={map.areas}
                      idle={idle}
                      pictures={garden && map.areas.some(isPin)}
                      onSelect={selectArea}
                      onMove={moveInOrder}
                    />
                  )}

                  <MapBackups
                    backups={backups}
                    mapSha={mapSha}
                    onCreate={async (name) => {
                      if (!liveMap) return;
                      await saveBackup(liveMap, name, false);
                      await refreshBackups();
                    }}
                    onPreview={async (b) => setPreview({...(await loadListed(b)), label: backupLabel(b)})}
                    onDelete={async (b) => {
                      await deleteBackup(b);
                      await refreshBackups();
                    }}
                    onDownload={download}
                    onDownloadGeo={downloadGeo}
                    unsettled={unsettled.length > 0}
                    hasFrame={!!liveMap?.frame}
                    onFile={(m, name, d) => setPreview({map: m, label: name, datum: d})}
                    // a geojson file goes into the map being edited, checked like any edit, undone or saved from here
                    geo={
                      datum
                        ? {
                            datum,
                            base: map,
                            onLoad: (m) => {
                              remember();
                              setMap(m);
                            },
                          }
                        : null
                    }
                  />
                </>
              )}

              {mode === 'split' && (
                <SplitPanel
                  preview={splitPreview}
                  cutShape={cutShape}
                  onCutShape={setCutShape}
                  points={pendingPoints.length}
                  onApply={applySplit}
                  onRemoveLast={() => setPendingPoints(pendingPoints.slice(0, -1))}
                  onCancel={cancelPicking}
                />
              )}

              {otherHeld && (
                <p className={styles.warning}>{tr('Answer how this area was created first.')}</p>
              )}

              {mode === 'merge' && selectedArea && (
                <MergePanel area={selectedArea} other={other} merged={merged} onApply={applyMerge} onCancel={cancelPicking} />
              )}

              {mode === 'subtract' && selectedArea && (
                <SubtractPanel area={selectedArea} other={other} result={subtracted} onApply={applySubtract} onCancel={cancelPicking} />
              )}

              {mode === 'snap' && selectedArea && (
                <SnapPanel area={selectedArea} other={other} moving={moving} laid={laid} cm={snapCm} onCm={setSnapCm} onApply={applySnap} onCancel={cancelPicking} />
              )}

              {mode === 'draw' && (
                <DrawPanel
                  points={pendingPoints.length}
                  onFinish={finishDraw}
                  onRemoveLast={() => setPendingPoints(pendingPoints.slice(0, -1))}
                  onCancel={cancelPicking}
                />
              )}

              {/* an area picked: its name and type with the way back to all of them, then its mowing, then its shape */}
              {map && selectedArea && mode === 'idle' && (
                <Still on={turning}>
                  <AreaCard area={selectedArea} areas={map.areas} remember={remember} update={updateProperties} onBack={deselect} />
                </Still>
              )}

              {/* without the planner: OpenMower's own settings of the area, its angle and its plan */}
              {mowProps && plannerBusy && (
                <Fold id="area" title={tr('Mowing settings')} hint={tr('Mowing direction, plan and more for this area')}>
                  <p className={styles.dim}>{tr('Shows up once the planner answers.')}</p>
                </Fold>
              )}
              {mowProps && !plannerSettings && !plannerBusy && (
                <Fold id="mow" still={turning} title={tr('Mowing settings')} hint={tr('Mowing direction, plan and more for this area')}>
                  <LiveMow value={mowProps}>
                    <Still on={turning}>
                      <MowSettings {...mowProps} />
                    </Still>
                  </LiveMow>
                </Fold>
              )}
              {/* with the planner everything of the area in one place, in the sections of the planner menu */}
              {mowProps && selectedArea && plannerSettings && (
                <Fold id="area" still={turning} title={tr('Mowing settings')} hint={tr('Mowing direction, plan and more for this area')}>
                  <LiveMow value={mowProps}>
                    <Still on={turning}>
                      <PlannerSimple
                        toolWidth={toolWidth}
                        omIncrement={angleIncrement}
                        map={map}
                        onSelectArea={selectArea}
                        plan={<AreaPlanInfo />}
                        direction={<AreaDirection />}
                        openmower={<OpenMowerArea {...mowProps} inMenu />}
                        area={{
                          id: selectedArea.id,
                          own: os ? osOwn(selectedArea.properties) : (selectedArea.properties.planner ?? {}),
                          // (on MowBite OS they're the area's own values above)
                          openmower: os
                            ? {}
                            : {
                                outline_count: selectedArea.properties.outline_count,
                                outline_overlap_count: selectedArea.properties.outline_overlap_count,
                                outline_offset: selectedArea.properties.outline_offset,
                              },
                          dropOpenMower: (key) => updateProperties({[key]: undefined}),
                          // OpenMower's values go too, they'd count over the ones for all areas
                          clear: () =>
                            updateProperties({planner: undefined, outline_count: undefined, outline_overlap_count: undefined, outline_offset: undefined}),
                          planned: plan?.chosen,
                          noEffect,
                          strip,
                          outline: selectedArea.outline,
                          set: (key, value) => {
                            if (os) return updateProperties(osSet(selectedArea.properties, {[key]: value}));
                            const own = {...(selectedArea.properties.planner ?? {})};
                            if (value === undefined || value === null) delete own[key];
                            else own[key] = value;
                            updateProperties({planner: Object.keys(own).length ? own : undefined});
                          },
                          setMany: (values) => {
                            if (os) return updateProperties(osSet(selectedArea.properties, values));
                            const own = {...(selectedArea.properties.planner ?? {})};
                            for (const [key, value] of Object.entries(values)) {
                              if (value === undefined || value === null) delete own[key];
                              else own[key] = value;
                            }
                            updateProperties({planner: Object.keys(own).length ? own : undefined});
                          },
                        }}
                      />
                      {body &&
                        realPlan &&
                        !slic3r &&
                        !unsized &&
                        (collisionMode ? (
                          <PlanChecks checks={realPlan.checks} on={(selectedArea.properties.planner?.body_fit ?? plannerSettings?.settings.body_fit?.value) !== false} />
                        ) : (
                          <BodyCheck request={planRequest} onSpots={setBodySpots} />
                        ))}
                      {/* (slic3r plans by itself, the simulation would drive a plan of the MowBite Planner) */}
                      {selectedArea.properties.type === 'mow' && !slic3r && (
                        <PlanSimulation request={planRequest} sim={simNow} onResult={setSim} onShow={(shown) => setSim((s) => (s ? {...s, shown} : s))} />
                      )}
                    </Still>
                  </LiveMow>
                </Fold>
              )}

              {map && selectedArea && mode === 'idle' && simplifyCm === null && (
                <Still on={turning}>
                  <AreaTools
                    unsettled={!!frameOpen(selectedArea)}
                    confirmDelete={confirmDelete === selectedArea.id}
                    onSplit={startSplit}
                    onMerge={() => {
                      setSimplifyCm(null);
                      setMode('merge');
                    }}
                    onSubtract={() => {
                      setSimplifyCm(null);
                      setMode('subtract');
                    }}
                    onSnap={() => {
                      setSimplifyCm(null);
                      setMode('snap');
                    }}
                    onSimplify={() => setSimplifyCm(5)}
                    onDelete={deleteArea}
                    onDeleteBlur={() => setConfirmDelete(null)}
                  />
                </Still>
              )}

              {selectedArea && simplified && simplifyCm !== null && (
                <SimplifyPanel
                  cm={simplifyCm}
                  from={baseOutline?.length ?? 0}
                  to={simplified.length}
                  onChange={setSimplifyCm}
                  onApply={applySimplify}
                  onCancel={() => setSimplifyCm(null)}
                />
              )}

              {/* undo, redo and save at the bottom, in view while the page scrolls, as long as there's something to do */}
              {map && mode !== 'decor' && (canUndo || canRedo || dirty || saving || !!(saveError ?? droppedNote)) && (
                <EditorToolbar
                  canUndo={canUndo}
                  canRedo={canRedo}
                  unsaved={dirty}
                  placing={placing}
                  saving={saving}
                  saveLabel={saveLabel}
                  saveError={saveError ?? droppedNote}
                  onUndo={undo}
                  onRedo={redo}
                  onSave={() => void handleSave()}
                />
              )}

              </>
            )}
          </div>
        </div>
      </main>
      {jobSheet}
    </div>
  );
}
