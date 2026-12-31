'use client';

import {AlarmCard} from '@/components/AlarmCard';
import {Announced} from '@/components/Announced';
import {HomeOnlyNote} from '@/components/HomeOnly';
import {BrandMark} from '@/components/BrandMark';
import {CalibrationStop} from '@/components/CalibrationStop';
import {DockingTestRun} from '@/components/DockingTest';
import {EndManualMowing, ManualMowingEntry, useManualMowing} from '@/components/ManualMowingEntry';
import {MANUAL_MOWING} from '@/lib/manualMowing';
import {SetupCard} from '@/components/setup/SetupCard';
import {DataRollbackCard} from '@/components/DataRollbackCard';
import {PlannerNewsCard} from '@/components/PlannerNewsCard';
import {SettingNoticeCards} from '@/components/SettingNoticeCards';
import {useHalloween} from '@/lib/eggs';
import LogicHint from '@/components/LogicHint';
import LoveMower from '@/components/LoveMower';
import {useStopOffered} from '@/components/RemoteStop';
import MapView from '@/components/MapView';
import NoConnection, {SoftwareNote} from '@/components/NoConnection';
import OtherMower from '@/components/OtherMower';
import ResetEmergency from '@/components/ResetEmergency';
import {StageSigns} from '@/components/StageSigns';
import StatusFacts from '@/components/StatusFacts';
import {ModelNews} from '@/components/mower3d/ModelNews';
import {Mower3dModel, Mower3dView} from '@/components/mower3d/Mower3d';
import type {SmallModel} from '@/components/mower3d/useGrow';
import JobNote from '@/components/JobNote';
import {CommandButtons, type Command} from '@/components/MowerCommands';
import {Question, type Ask} from '@/components/Question';
import {useMapAhead} from '@/components/useMapAhead';
import {BatteryIcon, CameraIcon, CubeIcon, ChevronIcon, CloseIcon, HomeIcon, PauseIcon, PlayIcon, RecordIcon, SkipIcon, WarningIcon} from '@/components/icons';
import {useAtHome, useAway} from '@/hooks/useAway';
import {useCalibratingByHand} from '@/hooks/useCalibratingByHand';
import {useComputedSpeed} from '@/hooks/useComputedSpeed';
import {useEmergencyReasons} from '@/hooks/useEmergencyReasons';
import {emergencySince} from '@/lib/roslog';
import {useEmergencyReset, useJustReset, useJustStopped, useJustTurned} from '@/hooks/useEmergencyReset';
import {useTrackBefore} from '@/hooks/useLeftoversBefore';
import {lockedAfter, sendCall, setsOff, useCommandNote, useMowerActions, useTapLock} from '@/hooks/useMowerActions';
import {useHeld} from '@/hooks/useHeld';
import {useMower3d} from '@/hooks/useMower3d';
import {useMowerMap} from '@/hooks/useMowerMap';
import {datumFromParams, numParam, useMowerParams} from '@/hooks/useMowerParams';
import {useMowerSensors, type SensorInfo} from '@/hooks/useMowerSensors';
import {useMowerPosition} from '@/hooks/useMowerPosition';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {isLive, isOut, useMowerState} from '@/hooks/useMowerState';
import {useMowerTrack} from '@/hooks/useMowerTrack';
import {useMowerWifi} from '@/hooks/useMowerWifi';
import {useBatteryLevel} from '@/hooks/useBatteryLevel';
import {wifiLevel} from '@/lib/coverage';
import {shown, tempItems, type DashKey} from '@/lib/dashboard';
import type {Glow} from '@/lib/mower3d/glow';
import {aroundModel} from '@/lib/mower3d/places';
import {tempLimits} from '@/lib/sensorLimits';
import {usePlanProgress} from '@/hooks/usePlanProgress';
import {useRecentRuns} from '@/hooks/useRecentRuns';
import TopWeather from '@/components/TopWeather';
import {clock, dayKey, dayLabel, duration} from '@/lib/dates';
import {gpsOffNow} from '@/lib/gpslog';
import {fileDay} from '@/lib/history';
import {emergencyGuide} from '@/lib/emergencyGuide';
import type {Fact} from '@/lib/factRows';
import {describe, emergencyText, endedMow, groupRuns, heldSince, noteworthy, OUTCOMES, type MowerEvent, type Run} from '@/lib/events';
import {usePlatform, useStopRelease} from '@/lib/mowerOs';
import {useBladeStop} from '@/hooks/useBladeStop';
import CameraView from '@/components/CameraView';
import {useCameras} from '@/hooks/useCameras';
import {useMapTop} from '@/hooks/useMapTop';
import {useSkip} from '@/hooks/useSkip';
import {useJobObstacles} from '@/hooks/useObstacles';
import {ObstacleCard} from '@/components/ObstacleCard';
import {SightAtStart, SightBanner} from '@/components/ObstacleSight';
import {useDock} from '@/hooks/useDock';
import {mowerKey} from '@/lib/mowers';
import {onDash, saveDashboard, settingsStore} from '@/lib/settings';
import {useFirmwareHeld} from '@/lib/firmware';
import {ONLY_AT_HOME} from '@/lib/rpcText';
import {noStartText} from '@/lib/startReason';
import {waitingText} from '@/lib/waiting';
import {hoursText, PARTS, usePartHours} from '@/lib/stats';
import {upperFirst} from '@/lib/text';
import {containerHas, useUpdates} from '@/lib/updates';
import {batteryColor, choosingPlatform, GPS_QUALITY_LABEL, gpsQuality, GOES_ON, hardwareOffHead, headline, heldByObstacle, inCalibration, plainIdle, staleText, WIFI_LEVEL_LABEL} from '@/lib/status';
import Link from 'next/link';
import {memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import styles from './page.module.css';
import {fmt, tr, useLang} from '@/lib/i18n';
import {
  cachedSchedule,
  cachedScheduleLog,
  loadSchedule,
  loadScheduleLog,
  loadRunStop,
  runStopText,
  missedStart,
  waitingStart,
  nextStart,
  daySun,
  inOtherZone,
  tzUnreadable,
  osSun,
  readyText,
  scheduleLogLine,
  useScheduleReady,
  type LogEntry,
  type RunStop,
  type Schedule,
} from '@/lib/schedule';
import {LeftoversCard} from '@/components/Leftovers';
import {keepArmed} from '@/lib/leftovers';
import {useLeftoverRun} from '@/hooks/useLeftoverRun';
import MowerSwitch from '@/components/MowerSwitch';
import {useMowerChoice} from '@/hooks/useMowerChoice';
import {UpdateBanner} from '@/components/Updates';
import {FirmwareBanner} from '@/components/Firmware';
import {SystemHold, SystemRestart} from '@/components/SystemRestart';
import {HardwareOff, OsRestart, SetupWifiLost, SetupWifiOpen, TrialConfirm, UsbMode} from '@/components/HostOs';
import {PowerOffNote} from '@/components/PowerOff';
import {useHardwareOff} from '@/lib/hostOs';
import {ACTION, PARAM, RPC} from '@/lib/openmower';
import {useGoingOff} from '@/lib/powerOff';

// the left out start that was closed, by its time
const MISSED_SEEN_KEY = 'scheduleMissedSeen';
const ACTIONS = [
  {id: ACTION.startMowing, Icon: PlayIcon, label: 'Start', tone: 'go'},
  // (a call, not an action: for a mower idle off its station)
  {id: RPC.dockingStart, Icon: HomeIcon, label: 'Go home', tone: 'home'},
  {id: ACTION.pause, Icon: PauseIcon, label: 'Pause', tone: 'pause'},
  {id: ACTION.goHome, Icon: HomeIcon, label: 'Go home', tone: 'home'},
  {id: ACTION.skipArea, Icon: SkipIcon, label: 'Skip area', tone: 'skip'},
  {id: ACTION.abortDocking, Icon: CloseIcon, label: 'Stop docking', tone: 'stop'},
];

// every temperature of the mower in a fixed order, the blade side first, then the wheels, unknown ones after them.
// Hot from the limit OpenMower gives the sensor (max_pcb_temp of an ESC, the mow motor's motor_hot_temperature),
// else its critical high, 70 °C without one
function temperatures(infos: SensorInfo[], values: Record<string, string>) {
  return tempItems(infos)
    .filter(({key}) => Number.isFinite(Number(values[key])))
    .map(({info, key, label}) => {
      const value = Number(values[key]);
      const {warn, crit} = tempLimits(info);
      const limit = warn ?? (crit || 70);
      return {key, label, value: `${Math.round(value)} °C`, warn: value >= limit};
    });
}

// quiet: gray in an emergency stop, the battery isn't what it's about then
function BatteryRing({percent, quiet}: {percent: number; quiet: boolean}) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className={`${styles.ring} ${styles[quiet ? 'ring-quiet' : `ring-${batteryColor(percent)}`]}`} role="img" aria-label={`${tr('Battery level')} ${percent}\u202f%`}>
      <svg className={styles.ringArc} viewBox="0 0 80 80">
        <circle cx="40" cy="40" r={r} className={styles.ringBg} />
        <circle cx="40" cy="40" r={r} className={styles.ringFill} strokeDasharray={`${(c * percent) / 100} ${c}`} />
      </svg>
      <div>
        <BatteryIcon size={20} />
        <strong>{`${percent}\u202f%`}</strong>
      </div>
    </div>
  );
}

// a tap opens the run on the activity page: its day, the run opened (by the id of its first event)
const LastRun = memo(function LastRun({run}: {run: Run}) {
  const outcome = OUTCOMES[run.outcome];
  const day = new Date(run.start * 1000);
  const today = dayKey(day) === dayKey(new Date());
  return (
    <Link
      href={`/activity?day=${fileDay(day)}&run=${encodeURIComponent(run.events[0].id)}`}
      className={[styles.lastRun, styles[`run-${outcome.tone}`]].join(' ')}
    >
      <div>
        <strong>
          {!today && `${dayLabel(day)}, `}
          {clock(run.start)} – {clock(run.end)}
        </strong>
        <span className={styles.dim}>
          {run.areas.join(', ') || tr('no area')}
          {run.bladeSeconds > 0 && ` · ${tr('mowed {time}', {time: duration(run.bladeSeconds)})}`}
        </span>
      </div>
      <span className={styles.badge}>{tr(outcome.label)}</span>
      <ChevronIcon size={16} />
    </Link>
  );
});

const switchRealMap = (realMap: boolean) => saveDashboard({realMap});

export default function Home() {
  useLang();
  const link = useMowerState();
  const {state, connected} = link;
  // offline or no fresh state: what's shown is old and commands wouldn't arrive, so the buttons are off
  const live = isLive(link);
  const {hasAction, noStart, publishAction} = useMowerActions();
  const methods = useRpcMethods();
  const choice = useMowerChoice();
  const {infos, values} = useMowerSensors();
  const {refused, reset} = useEmergencyReset(!!state?.emergency);
  // the release with STOP at the mower, where it has one
  const stopRelease = useStopRelease();
  // a stop that came with the blade of mowing by hand: its own sentence in place of how to reset it
  const bladeStop = useBladeStop();
  const justReset = useJustReset(!!state?.emergency);
  const justStopped = useJustStopped(!!state?.emergency);
  // a drive announced: its box is in place of the buttons, what sets the mower off is held back for a moment after it
  const announced = live && !!state?.announced && !state.emergency;
  const justAnnounced = useJustTurned(!announced);
  const away = useAway();
  // one not confirmed as the own one is only shown: an OpenMower from away, another mower than before at home. right after
  // that is confirmed what sets it off is held back, the buttons moved up under the finger
  const atHome = useAtHome().who;
  const onlyShown = away?.who === 'look' || atHome !== 'known';
  const justConfirmed = useJustTurned(atHome === 'known');
  // start comes back where mowing by hand was ended
  const justEnded = useJustTurned(state?.current_state !== MANUAL_MOWING);
  const byHand = useManualMowing(state);
  // a refused reset shows under the emergency stop already
  const commandNote = useCommandNote(['EMERGENCY_RESET_REFUSED']);
  const position = useMowerPosition() ?? state?.pose;
  const speed = useComputedSpeed(position);
  const track = useMowerTrack();
  const map = useMowerMap();
  // the map page's map worked out while this one idles
  useMapAhead(map);
  const recent = useRecentRuns(state?.current_state);
  const why = useEmergencyReasons(!!state?.emergency, emergencySince(recent?.today));
  // the drivers off after the installation: that, not the emergency it reports without them
  const hardwareOff = useHardwareOff();
  const platform = usePlatform();
  const os = platform === 'os';
  const om = platform === 'om';
  const stopOffered = useStopOffered();
  // the last finished mow, for what it left. one that drove the leftovers of the one before left nothing to look at
  const leftoverRun = recent?.latest.find((r, _, all) => endedMow(r, all) && r.areas.length > 0 && r.jobId);
  const leftoverJob = leftoverRun?.jobId;
  const wasLeftovers = useLeftoverRun(
    leftoverRun?.events.find((e) => e.type === 'AREA' && e.area_id)?.area_id,
    leftoverRun?.events,
  );
  const progress = usePlanProgress(state ?? null, map, recent?.today);
  // driving the leftovers of the last mow: that mow's track, faded on the map
  const {track: before, ofLeftovers} = useTrackBefore(!!progress?.leftovers);
  const params = useMowerParams();
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  const cameras = useCameras().on;
  // in 3D: its model in the status card and the view over the whole screen
  const mower3d = useMower3d();
  const [view3d, setView3d] = useState(false);
  const [newsShown, setNewsShown] = useState(false);
  // what's turned on in the news window comes once that's closed: changing under it the page turning there would stutter
  const dashboard = useHeld(settings.dashboard, !newsShown);
  const smallModel = useRef<SmallModel>(null);
  const [cantDraw, setCantDraw] = useState(false);
  const noModel = useCallback(() => setCantDraw(true), []);
  const [glow, setGlow] = useState<Glow['why'] | null>(null);
  // with the 3D model the card is its stage: the head and the buttons on it, the rest under it. the head says what else has
  // a row, the map fits on a phone's screen under it
  const model = dashboard?.model && !cantDraw ? mower3d : null;
  const stage = !!model;
  // without fresh data the stage stays as it was, gray and locked: nothing on it or under it moves
  const kept = live || stage;
  const follows = live || !stage;
  const awayBefore = useHeld(away, follows);
  const lookedAt = useHeld(onlyShown, follows);
  const announcedBefore = kept && !!state?.announced && !state.emergency;
  // the data fresh again, or the buttons just on the lawn, where a tap opened the 3D view
  const justFresh = useJustTurned((stage && live) || !state);
  // the same object while params/json doesn't change: the map isn't drawn again for every sensor value
  const datum = useMemo(() => datumFromParams(params), [params]);
  // the hours of the blades and since the cleaning, counted by MowBite's container or MowBite OS
  const updates = useUpdates();
  const parts = usePartHours(os || containerHas(updates.level, 'stats'));
  const due = parts.filter((p) => p.due);
  const wifi = useMowerWifi();
  const level = useBatteryLevel();
  const battery = level ?? (state ? Math.round(state.battery_percentage * 100) : 0);
  const {charger, docked, charge, confirmed} = useDock(state, recent, battery);
  const [schedule, setSchedule] = useState<Schedule | null>(() => cachedSchedule() ?? null);
  // the scheduler's log, for a start it left out (rain, battery, ...). again every minute while the page is open
  const [scheduleLog, setScheduleLog] = useState<LogEntry[]>(() => cachedScheduleLog() ?? []);
  // when the run going on goes home, said while it's out
  const [runStop, setRunStop] = useState<RunStop | null>(null);
  useEffect(() => {
    void loadSchedule().then((s) => s !== undefined && setSchedule(s));
    const loadLog = () => void loadScheduleLog().then(setScheduleLog);
    loadLog();
    const timer = setInterval(loadLog, 60000);
    return () => clearInterval(timer);
  }, []);
  // the left out start closed on this device, by its time
  const [missedSeen, setMissedSeen] = useState(() => {
    try {
      return Number(localStorage.getItem(mowerKey(MISSED_SEEN_KEY))) || 0;
    } catch {
      return 0;
    }
  });
  const missedAny = schedule?.enabled ? missedStart(scheduleLog) : null;
  const missed = missedAny && missedAny.t !== missedSeen ? missedAny : null;
  const mowable = map?.areas.filter((a) => a.properties.type === 'mow' && a.properties.active !== false && a.properties.mowable !== false).map((a) => a.id);
  const planned = schedule ? nextStart(schedule, undefined, datum ? daySun(schedule.tz, datum) : osSun(schedule), mowable) : null;
  // the phone in another time zone than the schedule: its times are the schedule's, as on the schedule page
  const scheduleTz = schedule?.tz;
  const otherZone = useMemo(() => inOtherZone(scheduleTz), [scheduleTz]);
  // a start of the schedule that waits for the battery comes before the next one
  const batteryWait = schedule?.enabled ? waitingStart(scheduleLog) : null;
  // the next start wouldn't go as things are now (only shown, the start checks again)
  const ready = useScheduleReady();
  const notReady = planned && ready && !ready.ok && !batteryWait ? ready : null;
  const [confirmReset, setConfirmReset] = useState(false);
  const [askHome, setAskHome] = useState(false);
  // three more runs unfolded under the last three
  const [moreRuns, setMoreRuns] = useState(false);
  // the two mowers meet in the title row, the weather makes room for them
  const [loveRun, setLoveRun] = useState(false);

  const current = state?.current_state ?? '';
  // the mower took the start: the leftovers armed before are used up
  useEffect(() => {
    if (current === 'MOWING' || current === 'UNDOCKING') keepArmed(undefined, null);
  }, [current]);
  // asked every minute while it's out, from a container that has it
  const out = (current === 'MOWING' || current === 'UNDOCKING' || current === 'PAUSED') && containerHas(updates.level, 'handstop');
  useEffect(() => {
    if (!out) return;
    const load = () => void loadRunStop().then(setRunStop);
    load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [out]);
  // MowBite OS's calibration drive: idle by its state, on its way all the same
  const calibrationDrive = !!state && inCalibration(state);
  const driving = (!!state && isOut(state)) || calibrationDrive;
  // what the obstacle sensors saw during the job of the trail, on the map; the one tapped with its photo over it
  const seen = useJobObstacles();
  const [seenPicked, setSeenPicked] = useState<number | null>(null);
  const picked = seen?.find((o) => o.id === seenPicked);
  // a calibration drive by hand runs in recording mode, its own page leads it and ends it. only where the planner says
  // so: one on the next mow leaves recording mode to the areas
  const calibrating = useCalibratingByHand(current === 'AREA_RECORDING');
  // paused on the station's contacts: OpenMower only sees the dock when it's sent home, it's DOCKED then right away
  const pausedInDock = current === 'PAUSED' && !state?.emergency && charger;
  const atObstacle = !!state && !state.emergency && heldByObstacle(state);
  // what MowBite OS waits for to go on or home by itself
  const waiting = state && !state.emergency ? waitingText(state.waiting, plainIdle(state) && charger, link.lastAt / 1000) : null;
  // home for a mower idle off its station, where MowBite OS docks by itself (rpc.methods)
  const homeFromIdle = !!methods?.has(RPC.dockingStart) && !!state && plainIdle(state) && !charger;
  // a start the mower doesn't take right now stays there greyed out, with why under it
  const canStart = !!state && plainIdle(state) && !state.emergency && !hardwareOff;
  // held for its firmware (the banner says it): nothing sets it off
  const firmwareHeld = useFirmwareHeld();
  const whyNoStart = canStart && !(firmwareHeld && noStart === 'FIRMWARE_LOCKED') ? noStartText(noStart) : null;
  // OpenMower set to start by itself, held by its pause until the next start
  const autoPaused =
    !os && !!state && plainIdle(state) && !state.emergency && !hardwareOff && !!params[PARAM.automaticMode] && params[PARAM.manualPause] === true;
  const noStartNow = (id: string) => id === ACTION.startMowing && (whyNoStart !== null || (canStart && firmwareHeld));
  // a skip is there while mowing or paused and without an emergency stop, and goes out only over the connection
  const offersSkip = (id: string) => (current === 'MOWING' || current === 'PAUSED') && hasAction(id) && !state?.emergency;
  const skip = useSkip((id) => live && offersSkip(id), {area: state?.current_area, path: state?.current_path}, publishAction);
  // the buttons for what the mower offers now, the others left out. paused: the pause button turns into continue. only
  // by the state, the mower also offers continue while mowing until it was paused once. in front of an obstacle pause
  // stays, it mows on by itself there. leaving the dock home can't be
  // asked for, stopping can. the emergency stop locks all of them (it still offers start), its reset comes first
  const actionsNow = ACTIONS.map((a) =>
    a.id === ACTION.pause && current === 'PAUSED' && !atObstacle && hasAction(ACTION.resume)
      ? {...a, id: ACTION.resume, Icon: PlayIcon, label: 'Continue', tone: 'go'}
      : a.id === ACTION.goHome && pausedInDock
        ? {...a, label: 'End here'}
        : a.id === ACTION.goHome && current === 'UNDOCKING' && hasAction(ACTION.abortUndocking)
        ? {...a, id: ACTION.abortUndocking, Icon: CloseIcon, label: 'Stop undocking', tone: 'stop'}
        : a,
  ).filter((a) => (a.id === RPC.dockingStart ? homeFromIdle : hasAction(a.id) || noStartNow(a.id) || (a.id === ACTION.skipArea && offersSkip(ACTION.skipPath))) && !state?.emergency);
  const handInRow = byHand === 'start' && !announcedBefore && actionsNow.length > 0;
  const handOff = !live || onlyShown || justEnded;
  // the command button tapped last, for a moment and again once the buttons change: a second tap doesn't send it again or
  // set the mower off (lockedAfter)
  const [tapped, setTapped] = useTapLock(actionsNow.map((a) => a.id).join());
  // the question about dropping the interrupted job goes once there's none to drop (started meanwhile) or no connection
  if (confirmReset && (!live || !hasAction(ACTION.resetJob))) setConfirmReset(false);
  // the question before it's sent home goes once it isn't idle off the station any more, or with the connection
  if (askHome && (!live || !homeFromIdle || !!state?.emergency)) setAskHome(false);
  // (on its way out of the dock to go off nothing else starts, nor on the lawn before it's off)
  const goingOff = useGoingOff();
  const heldNow = goingOff || justFresh || justReset || justAnnounced || justConfirmed || justEnded;
  const skipPath = {
    name: tr('Skip this section'),
    title: tr('The mower leaves the rest of the outline pass or lanes it is on and goes on with the next ones.'),
    onTap: () => skip.skip(ACTION.skipPath),
  };
  const skipArea = {name: tr('Skip area'), onTap: () => skip.skip(ACTION.skipArea)};
  // one button for both skips: the choice between them takes the place of the row, the way back under the same finger
  const skipCommand = (): Partial<Command> => {
    // (two lines on a narrow phone, without the icon the row stays as high)
    if (skip.left !== null) return {label: tr('Undo ({n} s)', {n: skip.left}), Icon: undefined, onTap: skip.undo};
    if (!hasAction(ACTION.skipArea)) return {label: skipPath.name, ...skipPath};
    if (!offersSkip(ACTION.skipPath)) return {label: skipArea.name, ...skipArea};
    return {label: tr('Skip'), onTap: () => skip.choose(true)};
  };
  const commands: Command[] = skip.choosing
    ? [
        {id: ACTION.skipPath, label: tr('Section'), ...skipPath, Icon: SkipIcon, tone: 'skip', disabled: onlyShown || skip.justOpened},
        {id: `${ACTION.skipArea}/whole`, label: tr('Whole area'), ...skipArea, Icon: SkipIcon, tone: 'skip', disabled: onlyShown || skip.justOpened},
        {id: ACTION.skipArea, label: tr('Cancel'), Icon: CloseIcon, tone: 'back', disabled: false, onTap: () => skip.choose(false)},
      ]
    : actionsNow.map((a) => ({
        ...a,
        label: tr(a.label),
        // (the buttons back in place of the choice: its second tap would hit one of them)
        disabled:
          !live || onlyShown || noStartNow(a.id) || ((firmwareHeld || heldNow) && setsOff(a.id)) || (justReset && a.id === ACTION.goHome) || (!!tapped && lockedAfter(tapped, a.id)) ||
          (skip.justChosen && (a.id !== ACTION.skipArea || skip.left === null)),
        onTap: () => {
          if (a.id === RPC.dockingStart) return setAskHome(true);
          setTapped(a.id);
          publishAction(a.id);
        },
        ...(a.id === ACTION.skipArea && skipCommand()),
      }));
  const homeAsk: Ask | null = askHome
    ? {
        text: tr('The mower drives to the dock by itself, the blade stays off. Is the way clear and nobody close to it?'),
        yes: tr('Drive home'),
        disabled: justReset || goingOff || (!!tapped && lockedAfter(tapped, RPC.dockingStart)),
        onYes: () => {
          setAskHome(false);
          setTapped(RPC.dockingStart);
          sendCall(RPC.dockingStart);
        },
        onCancel: () => setAskHome(false),
      }
    : null;
  // why a button is locked or what the mower answered, for the 3D view: one of them, it has one place for it
  const startHeld = kept ? whyNoStart : null;
  const onlyAtHome = kept && !!awayBefore && lookedAt && actionsNow.length > 0;
  const commandSaid = commandNote?.text ?? (live ? (startHeld ?? (onlyAtHome ? tr(ONLY_AT_HOME) : null)) : null);
  const handOnlyAtHome = awayBefore && byHand === 'start' && <HomeOnlyNote buttons={[tr('Mow by hand')]} />;
  const showMap = !!map && (driving || settings.dashboard?.map === 'always');
  const num = (id: string) => (values[id] !== undefined ? Number(values[id]) : undefined);
  const charging = docked && confirmed !== false && charge === 'charging';

  // what the event history knows: since when this state holds and which area is being mowed
  const events = recent?.today ?? [];
  const lastOf = (f: (e: MowerEvent) => boolean) => events.filter(f).pop();
  const since = heldSince(events, current, docked);
  // (the container says it only while it's still to come)
  const homeAt = out ? runStop : null;
  // by current_area and the map like the progress (the history comes up to 30 s later), else by the last area event
  const onArea = current === 'MOWING' && (state?.current_area ?? -1) >= 0 ? map?.areas.filter((a) => a.properties.type === 'mow')[state!.current_area!] : undefined;
  const area = current === 'MOWING' ? onArea?.properties.name || lastOf((e) => e.type === 'AREA')?.area_name : undefined;
  // an emergency stop to reset here
  const stopped = !!state?.emergency && !hardwareOff;
  const guideFor = (live: boolean) => emergencyGuide({live, refused, bladeStop, stopRelease});
  const guide = stopped ? guideFor(kept) : null;
  // the same reset here and in the 3D view
  const resetting = {bladeStop, disabled: !live || justStopped, onReset: reset};
  const stop3d = stopped ? {...resetting, guide: guideFor(live), title: why ? tr('Emergency stop: {reason}', {reason: emergencyText(why)}) : tr('Emergency stop')} : null;
  const head = !state ? null : hardwareOff ? hardwareOffHead() : headline(state, docked, charger, charge, area, confirmed);

  const halloween = useHalloween();

  const acc = state?.pose.pos_accuracy;
  const gpsQ = gpsQuality(acc, numParam(params, PARAM.maxPositionAccuracy, os));
  const hidden = settings.dashboard?.hidden;
  const allTemps = state ? temperatures(infos, values) : [];
  const temps = allTemps.filter((t) => t.warn || onDash(settings, t.key, !!model));
  // key: as in DASH_FACTS, wide: gets a whole row, its value is longer
  const facts: (Fact & {key: DashKey})[] = [];
  // standing still the mower switches gps off, "off" there says nothing. into and out of the dock it's off on purpose
  // too (OpenMower): said, but no warning
  const gpsOff = gpsQ === 'none' && gpsOffNow(current, os);
  if (state && (driving || gpsQ !== 'none')) {
    facts.push({
      key: 'gps',
      label: 'GPS',
      value: gpsQ === 'none' ? (gpsOff ? tr('off') : tr('no fix')) : `${fmt(acc! * 100, 1)} cm · ${tr(GPS_QUALITY_LABEL[gpsQ])}`,
      // only an rtk fix is good while driving
      warn: driving && gpsQ !== 'fix' && !gpsOff,
    });
    if (driving) facts.push({key: 'speed', label: tr('Speed'), value: `${fmt(speed, 2)} m/s`});
    if (progress?.leftovers) {
      // along the leftover passes when the planner worked them out again
      const known = progress.doneLength + progress.todoLength > 0;
      const left = known && progress.secondsLeft !== null ? ` · ${tr('{time} left', {time: duration(progress.secondsLeft)})}` : '';
      facts.push({
        key: 'progress',
        label: tr('Progress'),
        value: known ? tr('leftovers {pct} %', {pct: Math.round(progress.fraction * 100)}) + left : tr('leftovers of the last mow'),
        wide: true,
        extra: ofLeftovers ? <span>{tr('the last track, faded on the map')}</span> : undefined,
      });
    }
    else if (progress) {
      const left = progress.secondsLeft !== null ? ` · ${tr('{time} left', {time: duration(progress.secondsLeft)})}` : '';
      facts.push({key: 'progress', label: tr('Progress'), value: `${Math.round(progress.fraction * 100)} %${left}`, wide: true});
    }
    if (charging && num('om_charge_current') !== undefined) facts.push({key: 'charging', label: tr('Charging'), value: `${fmt(num('om_charge_current')!, 1)} A`});
    else if (docked && confirmed === false && num('om_charge_current') !== undefined)
      facts.push({key: 'charging', label: tr('Charge current'), value: `${fmt(num('om_charge_current')!, 2)} A`, warn: true});
    if (num('om_v_battery') !== undefined) facts.push({key: 'battery', label: tr('Battery'), value: `${fmt(num('om_v_battery')!, 1)} V`});
    if (state.rain_detected) facts.push({key: 'rain', label: tr('Rain'), value: tr('detected'), warn: true});
  }
  // the app and the correction data for gps come over it
  if (state && wifi !== undefined) {
    const level = wifiLevel(wifi);
    facts.push({key: 'wifi', label: tr('Wi-Fi'), value: `${wifi} dBm · ${tr(WIFI_LEVEL_LABEL[level])}`, warn: level === 'bad'});
  }

  const factsShown = facts.filter((f) => shown(hidden, f.key, f.warn));
  const mapCard = useMapTop<HTMLElement>(stage && showMap);
  const inHead = (f: Fact) =>
    ['gps', 'battery', 'wifi'].includes(f.key) || (f.key === 'progress' && (stopped || !progress?.leftovers)) || (f.key === 'charging' && !f.warn && !stopped);
  const headFact = (key: DashKey) => factsShown.find((f) => f.key === key && inHead(f))?.value;
  const around = model && aroundModel(factsShown.filter((f) => !inHead(f)), temps);

  const runs = recent?.runs ?? [];
  const finished = (recent?.latest ?? []).filter((r) => r.outcome !== 'running');
  const mowed = runs.reduce((s, r) => s + r.bladeSeconds, 0);
  // with the problems outside of runs (an emergency stop in the dock), like the activity counts them
  const today = recent?.today;
  const loose = useMemo(
    () => (today ? groupRuns(today, true, undefined, os).filter((e) => e.kind === 'event' && noteworthy(e.event, undefined, os) && describe(e.event, undefined, os).severity !== 'info').length : 0),
    [today, os],
  );
  const problems = runs.reduce((s, r) => s + r.problems, 0) + loose;

  // under the emergency stop's reset while there's one, else over the buttons
  const factRows = (
    <StatusFacts facts={around?.facts ?? factsShown} temps={around?.temps ?? temps} stopped={stopped} stale={!live} className={stopped ? styles.factsUnder : undefined} />
  );
  const known = {live, battery, gps: gpsQ, speed, charger, docking: current === 'DOCKING' || current === 'UNDOCKING', full: charge === 'done', stopped, reasons: why, facts, temps: allTemps};
  // the reset is on the lawn where the buttons were, under what there is to read first
  const guideShown = !!guide && (!!guide.refused || guide.steps.length > 0);
  const resetOnLawn = stage && stopped && !guideShown && !awayBefore;
  // moved, it's held back a moment: a tap meant for what was there before mustn't reset it
  const justOnLawn = useJustTurned(resetOnLawn);
  const justOffLawn = useJustTurned(!resetOnLawn);
  // from away it says over the button there why it doesn't go
  const [whyNot, setWhyNot] = useState<HTMLElement | null>(null);
  const resetButton = <ResetEmergency {...resetting} disabled={resetting.disabled || justFresh || justOnLawn || justOffLawn} red={styles.reset} plain={styles.resetLater} icon={20} noteIn={stage ? whyNot : undefined} />;
  // as wide as the card together, one alone the whole width. without the connection, and those held back for a second
  // after a tap or after the emergency reset (the row takes its button's place), they stay greyed out, the row doesn't jump
  const buttonRow = announced ? (
    <Announced slim={stage} />
  ) : (
    actionsNow.length > 0 && (
      <CommandButtons commands={commands} compact={stage} className={styles.actions}>
        {handInRow && <ManualMowingEntry styles={styles} off={handOff} small />}
      </CommandButtons>
    )
  );

  // under the headline: why it's in this state, else since when and until when
  const explained = stopped
    ? null
    : hardwareOff
      ? tr('Turn the hardware on in the setup first.')
      : !state || choosingPlatform(state)
        ? tr("MowBite OS doesn't know yet which mower this is, so it doesn't talk to any board. Choose the mower in the setup.")
        : pausedInDock && hasAction(ACTION.goHome)
          ? tr('Put it in the dock by hand? Tap End here, then it counts as docked and charges. The next start mows on where it stopped.')
          : docked && confirmed === 'slow'
            ? tr("The battery is charging gently first, for example when it's very low or cold. It will charge normally after that.")
            : null;
  const sinceText = since && tr('since {time}', {time: clock(since)});
  const homeText = homeAt && runStopText(homeAt);
  const times = [sinceText, homeText].filter(Boolean).join(' · ');
  // on the stage: how far it got, the time left and since when, what doesn't fit any more left out from the end
  const [done, ...left] = headFact('progress')?.split(' · ') ?? [];
  const run = [...left, headFact('charging'), ...(explained ? [] : [homeText, sinceText])].filter((t): t is string => !!t);
  const wifiSaid = headFact('wifi');
  // what else it says about the state, under the headline or under the stage
  const remarks = kept && (
    <>
      {waiting && (
        <span className={styles.dim} data-waiting={state?.waiting?.for}>
          {waiting}
        </span>
      )}
      {atObstacle && (
        <span className={styles.dim}>
          {tr('It will automatically resume mowing with the blade running once the path stays clear or it finds a way around. Press "Pause" to keep it stopped.')}
        </span>
      )}
    </>
  );

  // the data old: since when, and that it goes on all the same
  const lost = !live && (
    <div className={stage ? `${styles.lost} ${stopped ? styles.lostUnder : ''}` : styles.flow}>
      {link.resuming ? <span className={styles.dim}>{tr('connecting…')}</span> : <span className={styles.offline}>{staleText(link, os)}</span>}
      {!link.resuming && (current === 'DOCKING' || calibrationDrive) && <span className={styles.offline}>{tr(GOES_ON)}</span>}
    </div>
  );
  const logicHint = connected && link.silent && <LogicHint className={[styles.dim, styles.logicHint].join(' ')} />;

  const cameraButton = cameras && (
    <button
      className={styles.cameraSwitch}
      aria-pressed={!!settings.dashboard?.camera}
      aria-label={tr('Camera picture')}
      title={tr('Camera picture')}
      onClick={() => saveDashboard({camera: !settings.dashboard?.camera})}
    >
      <CameraIcon size={18} />
    </button>
  );

  return (
    <div className={styles.page}>
      {mower3d && state && view3d && <Mower3dView key={mower3d} mower={mower3d} known={known} parts={parts} settings={settings} small={smallModel} commands={commands} announced={announced} ask={homeAsk} said={commandSaid} stop={stop3d} onClose={() => setView3d(false)} />}
      {mower3d !== undefined && state && <ModelNews key={`news ${mower3d}`} mower={mower3d} may={!hardwareOff && current !== 'SETUP' && !announced} stopped={stopped || !live} onShown={setNewsShown} />}
      <main className={[styles.main, showMap ? styles.withMap : '', stage ? styles.stageMain : ''].join(' ')}>
        <div className={styles.top}>
          <h1 className={styles.brand}>
            <BrandMark hat={halloween.day} />
            <span className={styles.word}>
              <strong>mow</strong>bite
            </span>
            <LoveMower onRun={setLoveRun} />
          </h1>
          <TopWeather away={loveRun} className={styles.weather} />
          <MowerSwitch className={styles.mowerSwitch} round />
        </div>
        {/* what the mower has to say over its state, one column with it on a wide screen */}
        <div className={styles.side}>
          <AlarmCard />
          <UpdateBanner />
          <OsRestart banner />
          <UsbMode banner />
          <SystemRestart banner />
          <PowerOffNote banner />
          <SystemHold banner />
          <FirmwareBanner />
          <TrialConfirm banner />
          <SetupWifiOpen banner />
          <HardwareOff banner />
          <SightBanner />

          <OtherMower />
          {/* (without a state NoConnection says it) */}
          {state && <SoftwareNote />}
          {!state &&
            (link.silent ? (
              <div className={styles.dim}>
                <p className={styles.offline}>
                  {om ? tr("The rest of OpenMower answers, but mower_logic doesn't send its state.") : tr("The mower answers, but doesn't send its state.")}
                </p>
                <LogicHint className={styles.logicHint} />
              </div>
            ) : (
              <NoConnection />
            ))}
          {!state && link.unreachable && <SetupWifiLost />}

          {/* since its update the planner picks the passes and the lane spacing itself */}
          {state && <PlannerNewsCard />}

          {state && head && (
            <section className={[styles.status, live ? styles[`tone-${head.tone}`] : styles.stale, stage ? styles.onStage : ''].join(' ')} data-glow={glow ?? undefined} data-dark={glow ? '' : undefined}>
              <div className={stage ? styles.stage : styles.flow}>
                <div className={styles.statusTop}>
                  {!stage && <BatteryRing percent={battery} quiet={stopped} />}
                  <div className={styles.headline}>
                    {stage ? (
                      <StageSigns live={live} battery={battery} charging={charging} stopped={stopped} wifi={live && wifiSaid && wifi !== undefined ? {dbm: wifi, said: wifiSaid} : null} gps={live ? factsShown.find((f) => f.key === 'gps') : undefined} fixed={gpsQ === 'fix'}>
                        {cameraButton}
                      </StageSigns>
                    ) : (
                      cameraButton
                    )}
                    {mower3d && !model && (
                      <button className={styles.cameraSwitch} aria-label={tr('Open 3D view')} title={tr('Open 3D view')} onClick={() => setView3d(true)}>
                        <CubeIcon size={18} />
                      </button>
                    )}
                    {/* which mower this is, with more than one to pick from */}
                    {choice.many && <span className={styles.mowerName}>{choice.name}</span>}
                    <h2>{head.title}</h2>
                    {stopped && why && <strong className={styles.reason}>{upperFirst(emergencyText(why))}</strong>}
                    {lost ||
                      (stage
                        ? !stopped &&
                          (done || run.length > 0) && (
                            <div className={styles.run}>
                              {done && <strong>{done}</strong>}
                              {run.map((t, i) => (
                                <span key={t}>{done || i ? ` · ${t}` : t}</span>
                              ))}
                            </div>
                          )
                        : !stopped && <span className={styles.dim}>{explained ?? times}</span>)}
                    {!stage && remarks}
                  </div>
                </div>
                {!stage && logicHint}
                {model && around && (
                  <Mower3dModel
                    key={model}
                    mower={model}
                    ref={smallModel}
                    known={known}
                    around={around}
                    hidden={hidden}
                    covered={view3d || newsShown}
                    onOpen={() => setView3d(true)}
                    onGlow={setGlow}
                    onCant={noModel}
                  />
                )}
                {/* on the lawn */}
                {stage && (resetOnLawn || (!stopped && buttonRow)) && (
                  <div className={`${styles.controls} ${styles.lawn}`} data-dark>
                    {resetOnLawn ? resetButton : buttonRow}
                  </div>
                )}
              </div>

              <div className={stage ? styles.under : styles.flow}>
                {stage && logicHint}
                {stage && (explained || waiting || atObstacle) && (
                  <div className={styles.remarks}>
                    {explained && <span className={styles.dim}>{explained}</span>}
                    {remarks}
                  </div>
                )}
                {guide && guideShown && (
                  <div className={styles.guide}>
                    {guide.refused && <strong className={styles.refused}>{guide.refused}</strong>}
                    {guide.steps.map((step) => (
                      <p key={step}>{step}</p>
                    ))}
                  </div>
                )}

                {!stopped && factRows}

                <div className={styles.controls}>
                  {commandNote && <p className={[styles.commandNote, commandNote.warn ? styles.warn : ''].join(' ')}>{commandNote.text}</p>}
                  {/* the obstacle sensors don't see: said before a start, it isn't held back */}
                  {kept && !driving && hasAction(ACTION.startMowing) && !state.emergency && !hardwareOff && (
                    <SightAtStart className={styles.commandNote} warn={styles.warn} />
                  )}
                  {/* MowBite OS's calibration drive: its stop here too, its page has the rest */}
                  {calibrationDrive && (
                    <div className={styles.calibrationDrive}>
                      <CalibrationStop running />
                      <Link href="/calibration">{tr('To the calibration')}</Link>
                    </div>
                  )}
                  {/* first, the buttons below are locked until it's reset */}
                  {stage && stopped && awayBefore && <div ref={setWhyNot} className={styles.whyNot} />}
                  {stopped && !resetOnLawn && resetButton}
                  {stopped && factRows}
                  {!stage && buttonRow}
                  {onlyAtHome ? <HomeOnlyNote /> : handInRow && handOnlyAtHome}
                  {kept && awayBefore && stopOffered && <p className={styles.commandNote}>{tr("STOP may be delayed or not arrive at all when you're away from home.")}</p>}
                  {startHeld && (
                    <p className={styles.commandNote} data-no-start>
                      {startHeld}
                    </p>
                  )}
                  {kept && autoPaused && hasAction(ACTION.startMowing) && (
                    <p className={styles.commandNote} data-auto-paused>
                      {tr('Automatic mode is paused. The mower won\'t start again until you tap "Start" or a schedule begins.')}
                    </p>
                  )}
                  {homeAsk && <Question ask={homeAsk} className={styles.resetJob} yesClass={styles.reset} />}
                  {/* recording mode on without its page (the back button, another phone): back to it, and out of it while
                      nothing recorded would be lost with it */}
                  {current === 'AREA_RECORDING' && (
                    <div className={styles.recording}>
                      {!away && (
                        <Link href={calibrating ? '/calibration' : '/record'}>
                          <RecordIcon size={20} />
                          {tr(calibrating ? 'Back to calibration' : 'Back to recording')}
                        </Link>
                      )}
                      {!calibrating &&
                        hasAction(ACTION.recording('exit_recording_mode')) &&
                        !hasAction(ACTION.recording('stop_recording')) &&
                        !hasAction(ACTION.recording('finish_mowing_area')) && (
                          <button disabled={!live} onClick={() => publishAction(ACTION.recording('exit_recording_mode'))}>
                            <CloseIcon size={20} />
                            {tr('Leave recording mode')}
                          </button>
                        )}
                    </div>
                  )}
                  {kept && hasAction(ACTION.resetJob) && !state.emergency && !hardwareOff && (
                    <JobNote className={[styles.commandNote, styles.warn].join(' ')} />
                  )}
                  {kept &&
                    hasAction(ACTION.resetJob) &&
                    !state.emergency &&
                    !announcedBefore &&
                    (confirmReset ? (
                      <Question
                        ask={{
                          text: tr('Discard the interrupted mow? The next start mows from the beginning.'),
                          yes: tr('Discard'),
                          onYes: () => {
                            publishAction(ACTION.resetJob);
                            setConfirmReset(false);
                          },
                          onCancel: () => setConfirmReset(false),
                        }}
                        className={styles.resetJob}
                        yesClass={styles.reset}
                      />
                    ) : (
                      <button className={styles.resetJobButton} disabled={!live || onlyShown} onClick={() => setConfirmReset(true)}>
                        {tr('Discard the interrupted mow')}
                      </button>
                    ))}
                  {/* MowBite OS started on an older backup: its map confirmed here, no start is offered before */}
                  <DataRollbackCard />
                  {/* settings an update of MowBite OS changed, until they're confirmed */}
                  <SettingNoticeCards />
                  {/* MowBite OS's setup program until it's complete */}
                  <SetupCard />
                  {/* how the docking test started in the settings went */}
                  <DockingTestRun styles={styles} state={current} />
                  {/* mowing by hand as a mode of its own, where the mower offers it: ending it, or the way to its page with no
                      row of buttons for it */}
                  {byHand === 'end' && <EndManualMowing styles={styles} />}
                  {byHand === 'start' && !handInRow && <ManualMowingEntry styles={styles} off={handOff} />}
                  {!handInRow && handOnlyAtHome}
                  {/* idle in the dock: what the last mow left, and mowing just that */}
                  {kept && hasAction(ACTION.startMowing) && !state.emergency && !hardwareOff && !wasLeftovers && (
                    <LeftoversCard
                      // (a start it's still waiting for is called off with the connection)
                      key={`${leftoverJob ?? ''} ${live}`}
                      jobId={leftoverJob}
                      map={map}
                      live={live && !justReset}
                      interrupted={hasAction(ACTION.resetJob)}
                      onStart={() => publishAction(ACTION.startMowing)}
                      styles={styles}
                    />
                  )}
                </div>
                {/* a mower without a map yet: how to make one */}
                {map && map.areas.length === 0 && (
                  <Link href="/guide" className={styles.firstMap}>
                    <strong>{tr('No map yet')}</strong>
                    <span>{tr('How to record it, step by step')}</span>
                  </Link>
                )}
              </div>
            </section>
          )}
        </div>

        {showMap && map && (
          <section ref={mapCard} className={[styles.map, stage ? styles.mapFits : ''].join(' ')}>
            <MapView
              map={map}
              mower={position}
              emergency={!!state?.emergency}
              track={track}
              beforeTrack={before}
              progress={progress ?? undefined}
              follow={driving}
              zoomable
              datum={datum}
              mapStyle={dashboard?.realMap ? 'real' : undefined}
              onReal={switchRealMap}
              obstacles={seen}
              obstaclePicked={seenPicked}
              onObstaclePick={setSeenPicked}
            />
            {picked && <ObstacleCard obstacle={picked} onClose={() => setSeenPicked(null)} />}
          </section>
        )}

        {/* a camera's picture, switched on in the status card or in the settings */}
        {settings.dashboard?.camera && cameras && (
          <section className={styles.cameraCard}>
            <CameraView onHide={() => saveDashboard({camera: false})} />
          </section>
        )}

        {(recent || planned || batteryWait || missed || due.length > 0) && (
          <section className={styles.today}>
            <div className={styles.todayHead}>
              <h2>{tr('Today')}</h2>
              <Link href="/activity">{tr('All mows')}</Link>
            </div>
            {missed && (
              <div className={styles.missed}>
                <WarningIcon size={16} />
                <Link href="/schedule">
                  <strong>
                    {/* the plan's time, older logs only have when it was logged */}
                    {dayKey(new Date(missed.t * 1000)) === dayKey(new Date())
                      ? tr('Scheduled start at {time}', {time: missed.at ?? clock(missed.t)})
                      : tr('Scheduled start yesterday at {time}', {time: missed.at ?? clock(missed.t)})}
                  </strong>
                  <span>{scheduleLogLine(missed)}</span>
                </Link>
                <button
                  title={tr('Close')}
                  aria-label={tr('Close')}
                  onClick={() => {
                    setMissedSeen(missed.t);
                    try {
                      localStorage.setItem(mowerKey(MISSED_SEEN_KEY), String(missed.t));
                    } catch {}
                  }}
                >
                  ×
                </button>
              </div>
            )}
            {due.length > 0 && (
              <div className={styles.missed}>
                <WarningIcon size={16} />
                <Link href="/activity">
                  <strong>{tr('Maintenance due')}</strong>
                  <span>
                    {due
                      .map((d) => `${tr(PARTS[d.key].label)}: ${hoursText(d)}`)
                      .join(' · ')}
                  </span>
                </Link>
              </div>
            )}
            {recent && (
            <div className={styles.todayNumbers}>
              <div>
                <strong>{mowed ? duration(mowed) : '0 min'}</strong>
                <span>{tr('mowed')}</span>
              </div>
              <div>
                <strong>{runs.length}</strong>
                <span>{runs.length === 1 ? tr('mow') : tr('mows')}</span>
              </div>
              <div className={problems ? styles.bad : undefined}>
                <strong>{problems}</strong>
                <span>{problems === 1 ? tr('problem') : tr('problems')}</span>
              </div>
            </div>
            )}
            {batteryWait && (
              <Link href="/schedule" className={styles.nextRun}>
                {tr('A start of the schedule waits for the battery ({detail} %)', {detail: batteryWait.detail ?? ''})}
              </Link>
            )}
            {planned && (
              <Link href="/schedule" className={styles.nextRun}>
                {tr(tzUnreadable(scheduleTz) ? "Next start: {when} in this phone's time, the schedule's time zone can't be read" : otherZone ? "Next start: {when}, in the schedule's time zone" : 'Next start: {when}', {
                  when: `${dayLabel(planned)}, ${clock(planned.getTime() / 1000)}`,
                })}
              </Link>
            )}
            {notReady && (
              <Link href="/schedule" className={styles.nextRun}>
                {readyText(notReady)}
              </Link>
            )}
            {/* the one under way is the status above */}
            {finished.length > 0 && (
              <>
                <span className={styles.label}>{finished.length > 1 ? tr('Recent mows') : tr('Last mow')}</span>
                <div className={styles.runList}>
                  {finished.slice(0, moreRuns ? 6 : 3).map((r) => (
                    <LastRun key={r.events[0].id} run={r} />
                  ))}
                  {finished.length > 3 && (
                    <button className={styles.moreRuns} data-flat onClick={() => setMoreRuns(!moreRuns)}>
                      {moreRuns ? tr('Show less') : tr('Show more')}
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
