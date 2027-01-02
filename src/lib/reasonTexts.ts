import {fmt} from './i18n';
import de from './i18n/de';

// The texts of the mower's events and their reasons as data, english with german from de.ts: the app says them from
// here (lib/events.ts) and MowBite for Home Assistant gets the same as src/lib/reasons.json (masterplan 3.1a, "Texte der
// OS-Events für HA"). A list of variants each, the first that fits is taken: when and unless compare the event's fields
// (all of them, exactly, {present: true} for one that's there). {field} is put in as it is, {field:n} with n decimals,
// "?" when it's missing. {X_clock} is a field X in unix s as the reader's own clock time (HH:MM), put in by the reader
// itself: a variant with it has when X_clock and one without the time after it, for a reader that doesn't. no_fix is
// put in the same way, true for an accuracy of 999 m and more (no position at all, not 999 m off). The severity is for
// events that don't bring their own (OpenMower, MowBite OS before E6).

export type Severity = 'error' | 'warning' | 'info';
type Value = string | number | boolean;
export type Cond = Record<string, Value | {present: boolean}>;
export interface Variant {
  when?: Cond;
  unless?: Cond;
  en: string;
  severity?: Severity;
  // false: the head alone, without the reason after it
  with_reason?: boolean;
  // the reason is the emergency's bits
  reason_is?: 'emergency_bits';
}
export interface EventText {
  severity: Severity;
  variants: Variant[];
  // how the head and the reason go together, else fallback.join
  join?: string;
  // worked out by whoever reads it, the variants are only its words: DOCKING (OpenMower's free text), GPS (lost only
  // counts while mowing), NAVIGATION_ERROR (the app sees whether it was sent home), AREA_RECORDED (its parts)
  reader_logic?: boolean;
  state_dependent?: boolean;
}

export const SCHEMA = 1;

const STATE_NAMES: [string, string][] = [
  ['IDLE', 'Idle'],
  ['MOWING', 'Mowing'],
  ['DOCKING', 'Heading home'],
  ['UNDOCKING', 'Leaving the dock'],
  ['PAUSED', 'Paused'],
  ['AREA_RECORDING', 'Recording an area'],
  ['MANUAL_MOWING', 'Mowing by hand'],
];

// why setup.ports.listen turned a port down, besides BUSY
export const PORT_REFUSALS = ['PORT_UNKNOWN', 'PORT_IN_USE', 'PORT_NOT_OPENED', 'LISTENING'];

// a step of recording an area the mower turned down (RECORDING_REFUSED, MowBite OS only), the recording stays open
export const REFUSED_STEPS: Record<string, string> = {
  start_area_recording: "Recording mode didn't start",
  start_recording: 'Line not started',
  stop_recording: 'Line not closed',
  finish_mowing_area: 'Mowing area not saved',
  finish_navigation_area: 'Navigation area not saved',
  record_dock: 'Dock not recorded',
  collect_point: 'Point not set',
  undo_points: 'Nothing taken back',
  // the position got too inaccurate while recording, sent once until it's good again
  point: 'No points recorded',
};

// why a recorded area wasn't driven in one go (AREA_RECORDED with driven false, MowBite OS only): mowed as usual, only
// without the exact edge
export const NOT_DRIVEN: Record<string, string> = {
  MANUAL_POINT: 'points set by hand',
  NO_HEADING: 'heading unknown',
  INTERRUPTED: 'recording interrupted',
  REVERSED: 'reversed',
  CLOSING: 'start not driven over',
  GAP: 'gap in the line',
  DIRECTION: 'not along the heading',
  SHARP_TURN: 'turn too sharp',
};

// the phases of the calibration drive (CALIBRATION, MowBite OS only)
const CALIBRATION_PHASES: Record<string, string> = {
  start: 'Calibration drive started',
  align: 'Calibration: lining up',
  stand: 'Calibration: standing still',
  line: 'Calibration: driving straight',
  spin_left: 'Calibration: turning left',
  spin_right: 'Calibration: turning right',
  evaluate: 'Calibration: evaluating',
  end: 'Calibration drive ended',
};

// WAITING_FOR_SIGHT with the reason short in brackets
const WAITING_SIGHT: Record<string, string> = {
  TOO_DARK: 'Waiting for a clear view to drive backward (too dark)',
  TOO_BRIGHT: 'Waiting for a clear view to drive backward (too bright)',
  COVERED: 'Waiting for a clear view to drive backward (lens covered)',
  NO_SIGNAL: 'Waiting for a clear view to drive backward (no picture)',
  NO_POSE: 'Waiting for a clear view to drive backward (heading not known yet)',
  TOO_HOT: 'Waiting for a clear view to drive backward (too hot)',
  SELF_TEST: 'Waiting for a clear view to drive backward (self-test)',
  LOCKED_AFTER_CRASH: 'Waiting for a clear view to drive backward (camera locked)',
};
// REVERSING_WITHOUT_SIGHT with the reason short in brackets
const REVERSING_SIGHT: Record<string, string> = {
  TOO_DARK: 'Driving backward, obstacle detection off (too dark)',
  TOO_BRIGHT: 'Driving backward, obstacle detection off (too bright)',
  COVERED: 'Driving backward, obstacle detection off (lens covered)',
  NO_SIGNAL: 'Driving backward, obstacle detection off (no picture)',
  NO_POSE: 'Driving backward, obstacle detection off (heading not known yet)',
  TOO_HOT: 'Driving backward, obstacle detection off (too hot)',
  SELF_TEST: 'Driving backward, obstacle detection off (self-test)',
  LOCKED_AFTER_CRASH: 'Driving backward, obstacle detection off (camera locked)',
};

// STUCK with OUTSIDE by the way it got free (escape_way)
const FREED: Record<string, string> = {
  ahead: 'No room to set off, moved forward to get free',
  left: 'No room to set off, moved forward left to get free',
  right: 'No room to set off, moved forward right to get free',
  back: 'No room to set off, moved back to get free',
};

const one = (en: string, severity?: Severity): EventText => ({severity: severity ?? 'info', variants: [{en}]});
const alone = (v: Variant): Variant => ({...v, with_reason: false});
const alone1 = (en: string): EventText => ({severity: 'info', variants: [alone({en})]});

// the ends of talking through the mower that are the one who talked letting go
export const TALK_LET_GO = ['STOPPED', 'CLOSED'];

// PIECE_LEFT_OUT by reason, in the words of MowBite OS's catalog; whether it's mowed later is said in between
export const LEFT_OUT: Record<string, {help: string; fix: string}> = {
  POSITION_UNSTABLE: {
    help: 'The mower lost its position twice at this spot. It skips the piece and mows the rest of the area.',
    fix: 'If it happens at the same spot often, check the reception there (e.g. by a house wall or under trees).',
  },
  NO_WAY: {
    help: 'The mower found no way to the spot where it wanted to go on mowing. It skips the piece and mows the rest of the area.',
    fix: 'If it happens at the same spot often, check whether something is in the way there or the area is very narrow.',
  },
};
// DOCKING with nobody at it, in the words of MowBite OS's catalog
export const UNATTENDED = {
  name: 'Going home on its own',
  help: "The mower sat in the garden and nobody came. It's now driving to the dock with the blade off.",
  fix: 'Check why it stopped, then start mowing again.',
};
// MAP_REFUSED of the map's backups (map.backup.*) by reason: what helps, unless the reason says so itself, and what it
// means for those that also show without it
export const BACKUP_REFUSED: Record<string, {help?: string; fix: string}> = {
  NO_MAP: {fix: 'Record or draw an area first.'},
  UNKNOWN_BACKUP: {help: 'This backup no longer exists.', fix: 'Choose a different one from the list.'},
  BACKUP_DATUM: {
    help: 'The backup belongs to a different reference point and would be in the wrong place.',
    fix: 'Choose a matching backup.',
  },
  BACKUP_FAILED: {fix: "Check the mower's free storage, then try again."},
};
// SETTING_CHANGED and its notice (lib/settingNotices) by reason, in the words of MowBite OS's catalog
export const SETTING_CHANGES: Record<string, {name: string; help: string; fix: string}> = {
  OBSTACLE_MODE_AVOID: {
    name: 'Drives around obstacles now',
    help: "Since the update the mower drives around objects its camera sees in the way. It stops for people and animals until the way is clear. While the camera can't see, as in the dark, or isn't set up, the mower drives slower.",
    fix: 'Nothing to do. You can change this in the settings of the mower.',
  },
  AUTO_CONTINUE_ON: {
    name: 'Goes on mowing by itself now',
    help: 'Since the update the mower goes on with an open job by itself once the battery is full, it has been dry long enough or the mower has cooled down. It announces the start for 10 seconds. After sunset it stays in the dock unless the schedule allows mowing in the dark.',
    fix: 'Nothing to do. You can turn this off in the settings of the mower.',
  },
};
// REMOTE_ACCESS by reason, in the words of MowBite OS's catalog: why the way from away doesn't run or isn't there
export const REMOTE_HELD: Record<string, {name: string; help: string; fix: string}> = {
  FAILED: {
    name: "Remote access won't start",
    help: "The remote access service isn't running. The mower tries again every minute.",
    fix: 'If this continues, create a support package.',
  },
  NO_BROKER: {
    name: 'Remote access is waiting',
    help: "The mower is still setting it up. This happens once it's idle.",
    fix: "You don't need to do anything.",
  },
  NO_FIREWALL: {
    name: 'Remote access paused',
    help: "The mower couldn't set up protection for remote access, so it stays off.",
    fix: "Restart the mower. If that doesn't help, create a support package.",
  },
  NO_TUN: {
    name: 'Remote access not available',
    help: "This mower's system doesn't support remote access.",
    fix: 'Install the latest kernel update if there is one.',
  },
  NOT_IN_OS: {
    name: 'Remote access not included',
    help: "This version of MowBite OS doesn't include remote access.",
    fix: 'Install the latest update.',
  },
};

// NTRIP_REFUSED by reason, in the words of MowBite OS's catalog, as the open form says it (lib/ntrip)
const BY_HAND = "Enter the mountpoint yourself. You'll find it in the login details from your provider.";
export const NO_MOUNTPOINTS: Record<string, {help: string; fix: string}> = {
  NO_LIST: {help: "This service doesn't offer a list of its mountpoints.", fix: BY_HAND},
  LOGIN: {help: 'This service only shows its list with a login.', fix: BY_HAND},
  UNREACHABLE: {help: "The correction service didn't respond in time.", fix: 'Check the host and port, and whether the mower has internet.'},
  BUSY: {help: 'The mower is already getting a list.', fix: 'Wait a moment, then try again.'},
};

export const EVENTS: Record<string, EventText> = {
  STATE: {
    severity: 'info',
    variants: [
      // MowBite OS says why it paused
      alone({when: {state: 'PAUSED', reason: 'MANUAL', client: 'button'}, en: 'Paused on the mower'}),
      alone({when: {state: 'PAUSED', reason: 'MANUAL'}, en: 'Paused'}),
      {when: {state: 'PAUSED', reason: 'SCHEDULE'}, en: 'Paused'},
      {when: {state: 'PAUSED', reason: {present: true}}, en: 'Paused', severity: 'warning'},
      // a step of the setup program that turns the wheels runs (api 44)
      alone({when: {state: 'IDLE', sub_state: 'SETUP'}, en: 'Setup step running'}),
      // straight ahead until the heading is known, then the command that waited for it (api 79)
      alone({when: {state: 'IDLE', sub_state: 'ALIGNING'}, en: 'Driving straight ahead to find its heading'}),
      // it runs as no mower yet (api 57)
      alone({when: {state: 'SETUP', sub_state: 'PLATFORM'}, en: 'Waiting for the mower to be chosen'}),
      ...STATE_NAMES.map(([state, en]) => alone({when: {state}, en})),
      alone({when: {state: {present: true}}, en: '{state}'}),
      {en: 'State changed'},
    ],
  },
  GPS: {
    severity: 'info',
    reader_logic: true,
    state_dependent: true,
    variants: [{when: {available: true}, en: 'GPS fix'}, {en: 'GPS lost', severity: 'warning'}, {en: 'GPS off'}],
  },
  BLADES: {severity: 'info', variants: [{when: {enabled: true}, en: 'Blade on'}, {en: 'Blade off'}]},
  AREA: {severity: 'info', variants: [{when: {area_name: {present: true}}, en: 'Mowing "{area_name}"'}, {en: 'Mowing "unnamed"'}]},
  // someone pressed skip, on MowBite OS also the schedule's end time or pause, or a plan the area can't be mowed by.
  // PLAN_TIMEOUT comes from MowBite Planner under OpenMower
  AREA_SKIPPED: {
    severity: 'info',
    variants: [
      {when: {reason: 'SCHEDULE'}, en: 'Area skipped'},
      ...['BODY_OUT', 'NO_PLAN', 'START_UNREACHABLE', 'BACKWARDS_REFUSED', 'PLAN_TIMEOUT'].map((reason) => ({when: {reason}, en: 'Area skipped', severity: 'warning' as const})),
      {when: {reason: 'OBSTACLES_COVER_REST'}, en: 'Rest of the area left out', severity: 'warning'},
      alone({en: 'Area skipped'}),
    ],
  },
  UNDOCKED: one('Left the dock'),
  UNDOCKING_FAILED: {severity: 'error', join: '{head} ({reason})', variants: [{en: 'Leaving the dock failed'}]},
  // OpenMower's free text is the reader's, MowBite OS's names are here
  DOCKING: {
    severity: 'info',
    reader_logic: true,
    variants: [
      alone({when: {reason: 'MANUAL', client: 'button'}, en: 'Sent home on the mower'}),
      alone({when: {reason: 'MANUAL'}, en: 'Sent home'}),
      {when: {reason: 'BATTERY_LOW'}, en: 'Heading home to charge'},
      {when: {reason: 'BATTERY_CRITICAL'}, en: 'Heading home to charge', severity: 'warning'},
      {when: {reason: 'BATTERY_HOT'}, en: 'Heading home', severity: 'warning'},
      {when: {reason: 'MOTOR_HOT'}, en: 'Heading home', severity: 'warning'},
      {when: {reason: 'PLANNER_TIMEOUT'}, en: 'Heading home', severity: 'warning'},
      {when: {reason: 'PLANNER_MISSING'}, en: 'Heading home', severity: 'warning'},
      alone({when: {reason: 'TEST'}, en: 'Docking test by camera'}),
      alone({when: {reason: 'UNATTENDED'}, en: UNATTENDED.name}),
      {en: 'Heading home'},
    ],
  },
  // MowBite OS: the planner gave no way home, it drives the straight one
  DOCKING_DIRECT: {
    severity: 'warning',
    variants: [
      {when: {cause: 'PLANNER_TIMEOUT'}, en: 'Heading straight home, no answer from the planner'},
      {when: {cause: 'PLANNER_MISSING'}, en: 'Heading straight home, the planner is not running'},
      {en: 'Heading straight home'},
    ],
  },
  // MowBite OS from api 33: the dock camera can't measure, this try docks by its position (cause and detail as at DOCKING_RETRY)
  DOCKING_WITHOUT_MARKER: one('Docking without the dock camera', 'warning'),
  DOCKING_RETRY: {
    severity: 'warning',
    join: '{head} ({reason})',
    variants: [{when: {attempts: {present: true}}, en: 'Docking attempt {attempts}'}, {en: 'Docking attempt'}],
  },
  // MowBite OS: without attempts when it couldn't set off for the dock (no position, no heading)
  DOCKING_FAILED: {
    severity: 'error',
    join: '{head} ({reason})',
    variants: [{when: {attempts: {present: true}}, en: 'Docking failed after {attempts} tries'}, {en: 'Docking failed'}],
  },
  // MowBite OS from api 37: a run of a docking test with several ended, a failed one with the reason of its DOCKING_FAILED
  DOCKING_TEST_RUN: {
    severity: 'error',
    variants: [
      alone({when: {ok: true}, en: 'Run {run} of {of}: docked', severity: 'info'}),
      {when: {reason: 'STOPPED'}, en: 'Run {run} of {of}', severity: 'info'},
      {en: 'Run {run} of {of}'},
    ],
  },
  // guide: what led it onto the contacts (MowBite OS from api 30), at a try that failed GUIDED
  DOCKED: {
    severity: 'info',
    variants: [{when: {guide: 'marker'}, en: 'Docked by the dock camera'}, {when: {guide: 'position'}, en: 'Docked by position'}, {en: 'Docked'}],
  },
  JOB_COMPLETE: one('All areas done'),
  JOB_RESET: one('Interrupted mow dropped, the next start mows from the beginning'),
  EMERGENCY: {
    severity: 'error',
    variants: [
      alone({when: {emergency: false, source: 'button'}, en: 'Emergency stop cleared on the mower', severity: 'info'}),
      alone({when: {emergency: false}, en: 'Emergency cleared', severity: 'info'}),
      {en: 'Emergency stop', reason_is: 'emergency_bits'},
    ],
  },
  // a stop on mowbite/stop, which needs no login, latched the emergency stop; once per latch (api 77). who sent it isn't
  // known (the client in it is the sender's own word, empty from the login on)
  REMOTE_STOP: {severity: 'warning', variants: [alone({en: 'Emergency stop sent over the network'})]},
  NAVIGATION_ERROR: {
    severity: 'error',
    reader_logic: true,
    variants: [{when: {sentHome: true}, en: 'Drive canceled, sent home', severity: 'info'}, {en: 'Navigation error'}],
  },
  MOW_MOTOR_SPINUP_FAILED: one("Mow motor didn't start", 'error'),
  FULLY_CHARGED: {
    severity: 'info',
    variants: [{when: {battery_voltage: {present: true}}, en: 'Fully charged ({battery_voltage:1} V)'}, {en: 'Fully charged'}],
  },
  // ros on the mower started or ended (also a restart or an update), not the mower switched on or off
  BOOTED: one('Mower software started'),
  SHUTDOWN: one('Mower software stopped'),
  // from here on MowBite OS only
  MOWING_REFUSED: one('Mowing not started', 'warning'),
  // a plan of MowBite OS's schedule announces its start (light and sound), then checks again and leaves the dock
  SCHEDULE_START: {severity: 'info', variants: [{when: {seconds: {present: true}}, en: 'Scheduled start in {seconds} s'}, {en: 'Scheduled start'}]},
  SCHEDULE_START_CANCELED: {
    severity: 'info',
    variants: [
      {when: {source: 'emergency'}, en: 'Scheduled start canceled, emergency stop'},
      {when: {source: 'rpc'}, en: 'Scheduled start canceled by hand'},
      {when: {source: 'undocked'}, en: 'Scheduled start canceled, the mower left the dock'},
      {when: {source: 'hold'}, en: 'Scheduled start canceled, an update is starting'},
      {en: 'Scheduled start canceled'},
    ],
  },
  // it goes on with the open job by itself, announced like a plan of the schedule, or why it doesn't
  CONTINUE_START: one('Continuing on its own in {seconds} s'),
  CONTINUE_CANCELED: {
    severity: 'info',
    variants: [
      {when: {source: 'emergency'}, en: "Won't continue on its own: emergency stop"},
      {when: {source: 'hold'}, en: "Won't continue on its own: an update is starting"},
      {when: {source: 'undocked'}, en: "Won't continue on its own: the mower left the dock"},
      {when: {source: 'end'}, en: "Won't continue on its own: not enough time left"},
      {when: {source: 'rain'}, en: "Won't continue on its own: it's raining"},
      {when: {source: 'setting'}, en: "Won't continue on its own: turned off"},
      {when: {source: 'rpc'}, en: "Won't continue on its own: canceled manually"},
      {when: {source: 'job'}, en: "Won't continue on its own: nothing left to mow"},
      {when: {source: 'schedule', resume: 'auto'}, en: "Won't continue on its own: a schedule is starting instead"},
      {when: {source: 'schedule'}, en: "Won't continue on its own: the schedule was stopped"},
      {en: "Won't continue on its own"},
    ],
  },
  // left standing on the lawn it drives home by itself, announced the same way
  HOME_START: one('Driving to the dock on its own in {seconds} s'),
  HOME_CANCELED: {
    severity: 'info',
    variants: [
      {when: {source: 'emergency'}, en: "Won't drive to the dock on its own: emergency stop"},
      {when: {source: 'hold'}, en: "Won't drive to the dock on its own: an update is starting"},
      {when: {source: 'rpc'}, en: "Won't drive to the dock on its own: canceled manually"},
      {when: {source: 'obstacle'}, en: "Won't drive to the dock on its own: an obstacle is in the way"},
      {when: {source: 'refused'}, en: "Won't drive to the dock on its own: poor position or no clear path"},
      {when: {source: 'moved'}, en: "Won't drive to the dock on its own: the mower was moved"},
      {en: "Won't drive to the dock on its own"},
    ],
  },
  DRIVE_REFUSED: one('Drive not started', 'warning'),
  // a command the mower turned down without an event of its own, only in the answer to its call
  COMMAND_REFUSED: one('Not done'),
  // a request over MQTT 5 it couldn't answer (its response topic or correlation data), only in the answer
  REQUEST_REFUSED: one('Request refused', 'error'),
  CALIBRATION_REFUSED: one('Calibration not started', 'warning'),
  CALIBRATION: {
    severity: 'info',
    variants: [...Object.entries(CALIBRATION_PHASES).map(([phase, en]) => alone({when: {phase}, en})), alone({en: 'Calibration drive'})],
  },
  CALIBRATED: {
    severity: 'info',
    variants: [
      {when: {status: 'done'}, en: 'Calibration done'},
      {when: {status: 'partial'}, en: 'Calibration drive done, only some values usable', severity: 'warning'},
      {when: {status: 'not_evaluated'}, en: 'Calibration drive done, not evaluated', severity: 'warning'},
      {en: 'Calibration drive done, the evaluation failed', severity: 'warning'},
    ],
  },
  CALIBRATION_FAILED: {
    severity: 'error',
    variants: [alone({when: {reason: 'STOPPED'}, en: 'Calibration stopped', severity: 'info'}), {en: 'Calibration failed'}],
  },
  // the RTK corrections from the NTRIP caster: gone, back, turned down or from another source than before
  CORRECTIONS: {
    severity: 'warning',
    variants: [
      {when: {reason: 'RESTORED'}, en: 'RTK corrections', severity: 'info'},
      {when: {reason: 'REJECTED'}, en: 'RTK corrections', severity: 'error'},
      {en: 'RTK corrections'},
    ],
  },
  // reset_emergency didn't let go, the emergency stop stays. one that does sends nothing of its own, the EMERGENCY with
  // emergency false says it's over
  EMERGENCY_RESET_REFUSED: {
    severity: 'error',
    variants: [
      {when: {reason: 'STILL_TILTED'}, en: 'Emergency stop not reset', severity: 'warning'},
      {when: {reason: 'STILL_ACTIVE'}, en: 'Emergency stop not reset', severity: 'warning'},
      {when: {reason: 'LATCH_CHANGED'}, en: 'Emergency stop not reset', severity: 'warning'},
      {en: 'Emergency stop not reset'},
    ],
  },
  // MowBite OS started again without its own stop; hold: it waits for reset_emergency, otherwise it goes on by itself
  UNEXPECTED_RESTART: {
    severity: 'error',
    variants: [{when: {hold: false}, en: 'Restarted unexpectedly', severity: 'warning'}, {en: 'Locked after an unexpected restart'}],
  },
  // MowBite OS kept the journal of its processes around a trigger (reason) for a closer look; safety: kept longest
  INCIDENT: {severity: 'info', variants: [{when: {safety: true}, en: 'Safety incident kept'}, {en: 'Incident recorded'}]},
  // a file of the mower's data can't be written, nothing starts until it can
  STORAGE: one('Storage problem', 'error'),
  // MowBite OS started on an older backup of its data (api 58), at every start until the map is confirmed
  DATA_ROLLBACK: {
    severity: 'info',
    variants: [
      alone({when: {what: 'confirmed'}, en: 'Map confirmed after the restore'}),
      alone({when: {confirm: true}, en: 'Older backup restored, the map waits to be confirmed', severity: 'warning'}),
      alone({en: 'Older backup restored'}),
    ],
  },
  // an update of MowBite OS took a setting to its new default, or its notice was confirmed (api 118)
  SETTING_CHANGED: {
    severity: 'info',
    variants: [
      alone({when: {what: 'confirmed'}, en: 'Notice about the changed setting confirmed'}),
      ...Object.entries(SETTING_CHANGES).map(([reason, {name}]) => alone({when: {reason}, en: name})),
      alone({en: 'Setting changed by an update'}),
    ],
  },
  // why MowBite OS stays down (mowbite/host/status), and its updates: why one waits or isn't installed (update.status),
  // update.* turned down. no events, their reasons come in those answers
  // a piece of the plan left out and mowed after the rest of the area (api 105)
  PIECE_LEFT_OUT: {severity: 'warning', variants: [alone({when: {reason: 'MANUAL'}, en: 'Piece left out', severity: 'info'}), {en: 'Piece left out'}]},
  PIECE_MOWED: one('Left-out piece mowed'),
  HOST_OS: one("MowBite OS doesn't start", 'error'),
  // not an event: the reasons of the extender in the host's status
  HOTSPOT: {severity: 'info', variants: [{when: {reason: 'LOGIN'}, en: 'Wi-Fi extender off'}, {en: 'Wi-Fi extender paused'}]},
  UPDATE: one('Update on the mower'),
  // the kernel the app installed on a Tron didn't stay (api 115); KERNEL_FALLBACK is no event, the reasons in update.status
  KERNEL_FELL_BACK: one('Kernel went back', 'warning'),
  BASE_FELL_BACK: one('Base system rolled back', 'warning'),
  KERNEL_FALLBACK: one('Kernel went back', 'warning'),
  UPDATE_REFUSED: one('Update request refused', 'warning'),
  // the firmware of a Tron's boards (api 140); FIRMWARE is no event, the reasons in mowbite/host/firmware
  FIRMWARE: one('Firmware update'),
  FIRMWARE_UPDATED: one('Firmware updated'),
  FIRMWARE_FAILED: one('Firmware update failed', 'error'),
  // sound.* turned down, only in its answer: playing, uploading, or another upload busy
  SOUND_REFUSED: {
    severity: 'info',
    variants: [
      {when: {reason: 'EMERGENCY'}, en: 'Sound not played'},
      {when: {reason: 'NO_FILE'}, en: 'Sound not played'},
      {when: {reason: 'NO_SPEAKER'}, en: 'Sound not played'},
      {when: {reason: 'NOT_READY'}, en: 'Sound not played'},
      {when: {reason: 'BUSY'}, en: 'Sound not changed'},
      {en: 'Sound not uploaded'},
    ],
  },
  // mowing by hand (MowBite OS on a Tron): a call of the mode turned down, only in its answer, and its blade on and off
  MANUAL_MOWING_REFUSED: {
    severity: 'warning',
    variants: [
      {when: {reason: 'BLADE_NOT_ALLOWED'}, en: 'Blade not turned on'},
      {when: {reason: 'BLADE_HELD'}, en: 'Blade not turned on'},
      {when: {reason: 'BUSY'}, en: 'Mowing by hand not started'},
      {when: {reason: 'ALREADY_THERE'}, en: 'Mowing by hand not started', severity: 'info'},
      {en: 'Not done'},
    ],
  },
  MANUAL_BLADE_ON: one('Blade on, mowing by hand'),
  MANUAL_BLADE_OFF: {severity: 'info', variants: [{en: 'Blade off, mowing by hand'}]},
  // camera.stream turned down, only in its answer: the camera can't show a picture now, or two watch already
  CAMERA_REFUSED: one('No camera picture'),
  // a camera can show a picture again or no longer, camera.list then says why
  CAMERA_CHANGED: {severity: 'info', variants: [alone({when: {available: true}, en: 'Camera picture available'}), {en: 'No camera picture'}]},
  // camera.unlock turned down, only in its answer
  CAMERA_UNLOCK_REFUSED: one('Camera not unlocked', 'warning'),
  // talk.start turned down, only in its answer: each reason is a sentence of its own for the one holding the button
  TALK_REFUSED: {
    severity: 'info',
    join: '{head} ({reason}).',
    variants: [
      alone({when: {reason: 'LOGIN_OPEN'}, en: 'Talking through the mower needs the login. Turn it on in Settings › Mower › Login.'}),
      alone({when: {reason: 'EMERGENCY'}, en: "The emergency stop is on. Talking works again once it's reset."}),
      alone({when: {reason: 'BUSY'}, en: 'Someone else is talking through the mower right now.'}),
      alone({when: {reason: 'NO_SPEAKER'}, en: "The mower's speaker hasn't been checked yet. Check it in Settings › Mower › Sounds."}),
      alone({when: {reason: 'MUTED'}, en: 'The talk volume is at 0. Turn it up in Settings › Mower › Sounds.'}),
      alone({
        when: {reason: 'NO_MEDIA_SERVER'},
        en: "The service for picture and sound isn't running on the mower. If it stays like this, restart the mower.",
      }),
      alone({
        when: {reason: 'CELLULAR'},
        en: 'The mower is on mobile data, where talking is off to save data. It goes with the live view: Settings › Mower › Mobile data.',
      }),
      alone({when: {reason: 'NOT_READY'}, en: "The mower's speaker isn't ready yet. Try again in a moment."}),
      {en: "Talking isn't possible right now"},
    ],
  },
  // talk.start answered: someone talks through the mower until TALK_ENDED
  TALK_STARTED: one('Someone is talking through the mower'),
  // the end of talking through the mower by what ended it
  TALK_ENDED: {
    severity: 'info',
    variants: [
      alone({when: {reason: 'TIME'}, en: 'Ended after 10 minutes. Tap the button again to continue.'}),
      alone({when: {reason: 'LOST'}, en: 'The connection to the mower broke off.'}),
      alone({when: {reason: 'WARNING'}, en: 'Ended: the mower played a warning sound, it comes first.'}),
      alone({when: {reason: 'EMERGENCY'}, en: 'Ended by the emergency stop.'}),
      alone({when: {reason: 'REVOKED'}, en: 'Ended: this device was signed out or the login was turned off.'}),
      alone({when: {reason: 'OFFLINE'}, en: 'Ended: the mower went offline.'}),
      alone({when: {reason: 'FAILED'}, en: "Talking didn't work. Try again."}),
      ...TALK_LET_GO.map((reason) => alone({when: {reason}, en: 'Ended'})),
      alone({en: 'Ended'}),
    ],
  },
  // a new entry in the list of what the obstacle sensors saw (vision.obstacles.list), by what it is
  OBSTACLE_SEEN: {
    severity: 'info',
    variants: [
      alone({when: {kind: 'PERSON'}, en: 'Person seen'}),
      alone({when: {kind: 'ANIMAL'}, en: 'Animal seen'}),
      alone({when: {kind: 'OBJECT'}, en: 'Obstacle seen'}),
      alone({en: 'Something seen'}),
    ],
  },
  // driven around an entry of the list, once per circle it keeps out of (api 52)
  OBSTACLE_AVOIDED: {
    severity: 'info',
    variants: [alone({when: {area_name: {present: true}}, en: 'Drove around an obstacle in "{area_name}"'}), alone({en: 'Drove around an obstacle'})],
  },
  OBSTACLES_CLEARED: {
    severity: 'info',
    variants: [alone({when: {obstacle_id: {present: false}}, en: 'All seen obstacles deleted'}), alone({en: 'A seen obstacle deleted'})],
  },
  // the bumper stopped it, from now on it keeps out of a circle (keep_out_r) around the spot; once per hit (api 79)
  OBSTACLE_BUMPED: one('Bumped into something, it drives around the spot from now on'),
  // the photo of the camera facing the way it drove, from just before an emergency, kept on the mower (api 103)
  EMERGENCY_PHOTO: one('Photo of the emergency stop kept'),
  // emergency.image turned down, only in its answer
  EMERGENCY_IMAGE_REFUSED: {severity: 'info', variants: [{when: {reason: 'PHOTO_GONE'}, en: 'Photo gone'}, {en: 'Photo not loaded'}]},
  // no obstacles/status for 3 s during a job, the sensors count as without sight; once per loss, ok when it's back (api 101)
  OBSTACLE_STATUS_MISSING: {
    severity: 'info',
    variants: [alone({when: {ok: true}, en: 'Obstacle detection reports again'}), alone({en: 'Obstacle detection not reporting', severity: 'warning'})],
  },
  // the obstacle sensors see again, or no longer and why, once more with at_start as a mowing job starts without sight
  OBSTACLE_SIGHT: {
    severity: 'info',
    variants: [
      alone({when: {ok: true}, en: 'Obstacle detection sees again'}),
      {when: {at_start: true}, en: "Mowing started while obstacle detection can't see", severity: 'warning'},
      {en: "Obstacle detection can't see"},
    ],
  },
  // docking or backing out of a stuck path drives backwards while a sensor watching behind can't see, a reminder only (api 80, 81)
  REVERSING_WITHOUT_SIGHT: {
    severity: 'warning',
    variants: [
      ...Object.entries(REVERSING_SIGHT).map(([reason, en]) => alone({when: {reason}, en})),
      alone({en: 'Driving backward, obstacle detection off'}),
    ],
  },
  // a path backwards of a strip waits until the sensors behind see, and goes on by itself (api 111)
  WAITING_FOR_SIGHT: {
    severity: 'warning',
    variants: [
      ...Object.entries(WAITING_SIGHT).map(([reason, en]) => alone({when: {reason}, en})),
      alone({en: 'Waiting for a clear view to drive backward'}),
    ],
  },
  // the warning before a path backwards of a strip, on a mower that sees behind (api 111)
  BACKWARDS_START: one('Driving backward in {seconds} s'),
  // the warning before it drives on while mowing, after it stood for a minute or more (api 139)
  DRIVE_ON_START: one('Moving again in {seconds} s'),
  // a mow path got stuck, it gets free back or on an arc ahead (escape_way, api 114) and tries again (api 81); OUTSIDE:
  // no room at the start of a way, it moved up to 0.5 m with the blade off to get free and goes on (api 85)
  STUCK: {
    severity: 'info',
    variants: [
      ...Object.entries(FREED).map(([escape_way, en]) => alone({when: {reason: 'OUTSIDE', escape_result: 'freed', escape_way}, en})),
      alone({when: {reason: 'OUTSIDE', escape_result: 'freed'}, en: 'No room to set off, moved to get free'}),
      alone({when: {reason: 'OUTSIDE'}, en: 'No room to set off'}),
      {when: {escape_way: 'left'}, en: 'Stuck, moving forward left to get free ({try}/{tries})'},
      {when: {escape_way: 'right'}, en: 'Stuck, moving forward right to get free ({try}/{tries})'},
      {when: {escape_way: 'ahead'}, en: 'Stuck, moving forward to get free ({try}/{tries})'},
      {en: 'Stuck, backing out ({try}/{tries})'},
    ],
  },
  // the methods MowBite OS offers changed (a camera came up or its process ended), the app asks for them again
  METHODS_CHANGED: one("The mower's functions changed"),
  DRIVE: {
    severity: 'warning',
    variants: [
      alone({unless: {phase: 'end'}, en: 'Driving to a point', severity: 'info'}),
      alone({when: {reason: 'ALREADY_THERE'}, en: 'Already there', severity: 'info'}),
      alone({when: {arrived: true}, en: 'Arrived', severity: 'info'}),
      alone({when: {reason: 'DONE'}, en: 'Arrived', severity: 'info'}),
      {when: {reason: 'CANCELED'}, en: 'Drive ended', severity: 'info'},
      {when: {reason: 'STOPPED'}, en: 'Drive ended', severity: 'info'},
      {en: 'Drive ended'},
    ],
  },
  POSITION_JUMP: {severity: 'warning', variants: [{when: {distance: {present: true}}, en: 'Position jumped {distance:2} m'}, {en: 'Position jumped'}]},
  // only when it can't go home (no docking station, no contacts at the back), else it's a DOCKING
  BATTERY_LOW: {
    severity: 'warning',
    variants: [
      alone({when: {battery_voltage: {present: true}}, en: "Battery low ({battery_voltage:1} V), it can't go home and stays where it is"}),
      alone({en: "Battery low, it can't go home and stays where it is"}),
    ],
  },
  // charging stopped while it stood in the dock, it stays there
  CHARGING_LOST: {
    severity: 'warning',
    variants: [{when: {battery_percentage: {present: true}}, en: 'Not charging ({battery_percentage} %)'}, {en: 'Not charging'}],
  },
  // only a small current in the dock so far, the battery is charged gently (api 112); DOCKED follows once it's normal
  CHARGING_SLOW: one('Charging slowly ({current:1} A)'),
  MAP_DATUM: one('No mowing', 'error'),
  // the mobile connection of a mower with a modem (api 94), its state in the card of mobile data
  CELLULAR: one('Mobile connection changed'),
  // why the modem can't run on this mower; CELLULAR_HELD is no event, the reasons in host.cellular_get
  CELLULAR_HELD: one('Mobile data', 'warning'),
  // what became of an SMS (api 152)
  SMS: {severity: 'warning', variants: [{when: {result: 'sent'}, en: 'SMS sent'}, {when: {result: 'held'}, en: 'SMS held back'}, {en: 'SMS not sent'}]},
  // the data of the month over the modem at 80 % of the limit, or at the limit: then they stop until the next month
  CELLULAR_LIMIT: {
    severity: 'info',
    variants: [
      alone({when: {percent: 100}, en: 'Data limit used up, mobile data blocked', severity: 'warning'}),
      alone({en: '{percent} % of the data limit used'}),
    ],
  },
  // the theft alarm (api 94): the reason says why, its own severity how bad
  ALARM: {
    severity: 'warning',
    variants: [alone({when: {reason: 'CLEARED'}, en: 'Alarm cleared', severity: 'info'}), {en: 'Alarm'}],
  },
  // someone set the alarm, paused it or ended the pause (api 151)
  ALARM_SETTINGS: {
    severity: 'info',
    variants: [
      alone({when: {what: 'off'}, en: 'Alarm turned off'}),
      alone({when: {what: 'on'}, en: 'Alarm turned on'}),
      alone({when: {what: 'paused'}, en: 'Alarm paused'}),
      alone({when: {what: 'resumed'}, en: 'Alarm turned back on'}),
      alone({when: {what: 'code_set'}, en: 'Button code set'}),
      alone({when: {what: 'code_removed'}, en: 'Button code removed'}),
      alone({when: {what: 'code_locked'}, en: 'Button code locked: too many wrong entries'}),
      alone({en: 'Alarm settings changed'}),
    ],
  },
  // its photos on the mower (api 157), ALARM_PHOTO_REFUSED and TELEGRAM_REFUSED (api 158) only in an answer: the catalog's names
  ALARM_PHOTOS: {
    severity: 'info',
    variants: [alone({when: {what: 'deleted'}, en: 'Photos from the alarm deleted'}), alone({en: 'First photo from the alarm'})],
  },
  ALARM_PHOTO_REFUSED: {severity: 'info', variants: [{when: {reason: 'PHOTO_GONE'}, en: 'Photo gone'}, {en: 'Photo not loaded'}]},
  TELEGRAM_REFUSED: {
    severity: 'info',
    variants: [{when: {reason: 'TELEGRAM_TOKEN'}, en: 'Bot not found'}, {when: {reason: 'TELEGRAM_BUSY'}, en: 'Bot already in use'}, {en: "Can't reach Telegram"}],
  },
  RECORDING_REFUSED: {
    severity: 'warning',
    variants: [...Object.entries(REFUSED_STEPS).map(([action, en]) => ({when: {action}, en})), {en: 'Recording step refused'}],
  },
  AREA_RECORDED: {
    severity: 'info',
    reader_logic: true,
    variants: [{when: {area_type: 'nav'}, en: 'Navigation area recorded'}, {en: 'Mowing area recorded'}],
  },
  DOCK_RECORDED: one('Dock recorded'),
  // docking by the position (api 96): lined up once more instead of a failed try, what it learned looks off, the contacts
  DOCKING_REALIGN: {
    severity: 'info',
    variants: [
      alone({when: {cause: 'gate'}, en: 'Docking: lining up again ({correction} of {of}), it came off the line in front of the dock'}),
      alone({when: {cause: 'runup'}, en: 'Docking: lining up again ({correction} of {of}), it ran into something before the contacts'}),
      alone({en: 'Docking: lining up again ({correction} of {of})'}),
    ],
  },
  DOCK_MOVED: one('Dock moved?', 'warning'),
  DOCK_CONTACTS_CHECK: one('Check the charging contacts', 'warning'),
  // the way back to OpenMower (api 97): the updater took it, or the OS turned it down
  OPENMOWER_SWITCH: alone1('Going back to OpenMower'),
  OPENMOWER_REFUSED: one('Way back to OpenMower refused'),
  // the docking station or the point in front of it outside the drivable areas, once when the map or the station change so
  DOCK_OUTSIDE_AREAS: one('No way to the dock', 'warning'),
  // after robot.geometry.set, the sizes it's about the app names itself (changed, below_default)
  GEOMETRY_CHANGED: {
    severity: 'info',
    variants: [
      {when: {reason: 'BELOW_DEFAULT'}, en: 'Dimensions changed', severity: 'warning'},
      {when: {reason: 'SHAPE_OUTSIDE'}, en: 'Dimensions changed', severity: 'warning'},
      {en: 'Dimensions changed'},
    ],
  },
  // the setup program (setup.*): a step ended, a mark reached, a call turned down, a step that can't go on right now
  SETUP_STEP: {
    severity: 'warning',
    variants: [
      alone({when: {state: 'ok'}, en: 'Setup step passed', severity: 'info'}),
      {when: {state: 'skipped'}, en: 'Setup step skipped', severity: 'info'},
      {en: 'Setup step failed'},
    ],
  },
  SETUP: {
    severity: 'info',
    variants: [
      alone({when: {what: 'complete'}, en: 'Setup complete'}),
      alone({when: {what: 'reset'}, en: 'Setup started over'}),
      // a safety step failed and closed the lock of autonomous driving, or the lock is open again (api 45)
      alone({when: {what: 'safety_closed'}, en: 'Safety step failed, the mower drives only while you watch', severity: 'warning'}),
      alone({when: {what: 'safety_opened'}, en: 'Safety measured, the mower drives by itself again'}),
      // setup.platform.set chose another mower, MowBite OS starts again as it (api 57)
      alone({when: {what: 'platform'}, en: 'Mower chosen: {platform}'}),
      // the first start of a step blade wrote allow_blade, MowBite OS restarts for it
      alone({when: {what: 'blade_allowed'}, en: 'Blade allowed by the setup, MowBite OS restarts'}),
      // the owner's measurement released its firmware on this mower, or a failed run took it back (api 73)
      alone({when: {what: 'firmware_measured'}, en: 'Firmware released for this mower'}),
      alone({when: {what: 'firmware_revoked'}, en: 'Firmware release taken back, a run failed', severity: 'warning'}),
      alone({en: 'Setup stage done'}),
    ],
  },
  SETUP_REFUSED: {
    severity: 'info',
    variants: [
      // setup.ports.listen turned down (api 71)
      ...PORT_REFUSALS.map((reason) => ({when: {reason}, en: 'Port not listened to'})),
      // BUSY carries no port, listenPort adds it
      {when: {reason: 'BUSY', port: {present: true}}, en: 'Port not listened to'},
      {en: 'Setup step refused'},
    ],
  },
  SETUP_BLOCKED: one('Setup step waiting'),
  // the boards report other firmware than the safety steps and the summary passed with (api 90)
  SETUP_NOTE: one('Firmware changed since the safety measurement', 'warning'),
  // robot.geometry.set changed the sizes, the areas recorded on this mower couldn't take them
  RECORDED_BODY_KEPT: one('Dimensions not saved with the areas', 'warning'),
  // the planner has the leftovers of a finished mow ready, whether they're mowed the schedule decides (leftovers_skip)
  LEFTOVERS_ARMED: {
    severity: 'info',
    variants: [{when: {area_m2: {present: true}}, en: 'Leftovers ready to mow ({area_m2:0} m²)'}, {en: 'Leftovers ready to mow'}],
  },
  // the login of MowBite OS (FP56): the mower asked for a press of On/OK and its time ran out, a press opened the window
  // for a password, another one closed it, a new password, turned off, a device or Home Assistant signed in or out (name
  // as given)
  AUTH_WINDOW_REQUESTED: one('Login: confirmation requested at the mower'),
  AUTH_REQUEST_EXPIRED: one('Login: not confirmed, time ran out'),
  AUTH_WINDOW_OPENED: one('Login: confirmed at the mower', 'warning'),
  AUTH_WINDOW_CLOSED: one('Login: canceled at the mower'),
  AUTH_PASSWORD_SET: one('New password for the login', 'warning'),
  AUTH_DISARMED: one('Login turned off', 'warning'),
  AUTH_DEVICE_ADDED: one('Signed in: {name}'),
  AUTH_DEVICE_REVOKED: one('Signed out: {name}'),
  // a call of the login turned down, only in its answer
  AUTH_REFUSED: one('Login request refused', 'warning'),
  // map.replace, map.frame.confirm and map.backup.* turned down, only in the answer
  MAP_REFUSED: {
    severity: 'info',
    variants: [...['NO_MAP', 'BACKUPS_FULL'].map((reason) => ({when: {reason}, en: 'Backup not created'})), {en: 'Map not changed'}],
  },
  // ntrip.mountpoints turned down, only in the answer
  NTRIP_REFUSED: one('List not loaded'),
  // the way from away (api 120): a command that sets the mower going is announced first, and may be called off
  REMOTE_START: alone1('Remote command received'),
  REMOTE_CANCELED: alone1('Remote command canceled'),
  REMOTE_ACCESS_ON: {
    severity: 'info',
    variants: [alone({when: {name: {present: true}}, en: 'Remote access set up: {name}'}), alone({en: 'Remote access set up'})],
  },
  REMOTE_ACCESS_EXPIRES: {
    severity: 'warning',
    variants: [alone({when: {days: 0}, en: 'Remote access expires in less than a day'}), alone({when: {days: 1}, en: 'Remote access expires in 1 day'}), alone({en: 'Remote access expires in {days} days'})],
  },
  REMOTE_ACCESS: one('No remote access', 'warning'),
};

const r = (en: string, extra: Omit<Variant, 'en'> = {}): Variant => ({en, ...extra});
// no room at the start of a way, by how getting free ended
const noRoom = (when: Cond) => [
  r("no room to set off, couldn't get free", {when: {...when, escape_result: 'failed'}}),
  r('no room to set off, no way to get free', {when: {...when, escape_result: 'none'}}),
];
// the answer and the event of mowing by hand that name why the blade may not turn
const HAND_TYPES = ['MANUAL_MOWING_REFUSED', 'MANUAL_BLADE_OFF'];

// MowBite OS's fixed names (mowbite_logic/src/reasons.cpp) and OpenMower's own (lower case, for undocking and docking)
// why the Wi-Fi extender is held, or off for the login (the host's status, api 113)
export const HOTSPOT_HELD: Record<string, Variant[]> = {
  NO_FIREWALL: [
    r("the mower couldn't set up the protection for its Wi-Fi, so it stays off. Restart the mower; if that doesn't help, create a support package."),
  ],
  NO_UPLINK: [r("the mower itself is offline right now. Once it's back online, the Wi-Fi comes back on.")],
  SETUP_AP: [r("the mower's setup Wi-Fi is on and comes first. The extender comes back once the mower is on your home Wi-Fi again.")],
  MOWING: [r('off while the mower mows. It comes back on afterward.')],
  HOT: [r('the mower is too warm. The Wi-Fi comes back once it has cooled down.')],
  RADAR_CHANNEL: [
    r("your home Wi-Fi is on a radar channel, where the mower may not send Wi-Fi, and the mower can't pick it up on 2.4 GHz. Set your router to a channel from 36 to 48, or switch on 2.4 GHz there."),
  ],
  AP_FAILED: [r("the mower couldn't open its Wi-Fi. It tries again in a few minutes; if it keeps failing, restart the mower.")],
  ROUTER_SILENT: [r("your router isn't responding to the mower. The extender comes back on after 10 minutes, once the router responds. If this happens twice in a day, it stays off until you turn it back on.")],
  HELPER_FAILED: [r("the mower couldn't connect the devices on its Wi-Fi to your home network. It tries again shortly; if it keeps failing, restart the mower.")],
  KEY_UNSUPPORTED: [
    r('your home Wi-Fi is open, uses WPA3 only or an enterprise sign-in. The extender only works with WPA2 or WPA2/WPA3. Set your router to WPA2 or WPA2/WPA3, or leave the extender off.'),
  ],
  LOGIN: [r('the login was turned off, so the extender is off. Turn the login back on in Settings › Mower › Login.')],
};

export const REASONS: Record<string, Variant[]> = {
  path_failed: [r("couldn't follow the path")],
  // cause OUTSIDE: too close to an obstacle or an edge at the start of the way home (api 85)
  approach_failed: [...noRoom({cause: 'OUTSIDE'}), r('no room to set off', {when: {cause: 'OUTSIDE'}}), r('approach failed')],
  // cause: the dock camera didn't lead it in (MowBite OS from api 30); without one MowBite OS's message says why, the
  // charger only on OpenMower
  dock_failed: [
    r('marker lost', {when: {cause: 'MARKER_LOST'}}),
    r('marker not found', {when: {cause: 'MARKER_NOT_SEEN'}}),
    r('dock camera not measuring', {when: {cause: 'MARKER_UNAVAILABLE'}}),
    r('marker does not match the map', {when: {cause: 'MARKER_MISMATCH'}}),
    r('no room to set off', {when: {cause: 'OUTSIDE'}}),
    // the message says why the test was refused
    r('docking test refused', {when: {cause: 'TEST_START'}, unless: {message: {present: true}}}),
    r('no contact with the charger', {unless: {message: {present: true}}}),
  ],
  no_gps: [r('no GPS fix')],
  BUSY: [
    r('the mower is already doing that', {when: {type: 'AUTH_REFUSED'}}),
    ...['SETUP_REFUSED', 'SETUP_BLOCKED'].flatMap((type) => [
      r('the mower is driving, stop it first', {when: {type, state: 'DRIVING'}}),
      r('a calibration is running', {when: {type, state: 'CALIBRATING'}}),
      r('an update is pausing the mower right now', {when: {type, state: 'HOLD'}}),
      r('another step is running or the mower is on its way', {when: {type}}),
    ]),
    r('another sound is being uploaded or checked', {when: {type: 'SOUND_REFUSED'}}),
    r('the mower is already getting a list', {when: {type: 'NTRIP_REFUSED'}}),
    r('the mower is working right now', {when: {type: 'UPDATE'}}),
    r('the modem was busy', {when: {type: 'SMS'}}),
    r('busy: Idle', {when: {state: 'IDLE'}}),
    r('busy: Mowing', {when: {state: 'MOWING'}}),
    r('busy: Recording an area', {when: {state: 'AREA_RECORDING'}}),
    r('busy: driving', {when: {state: 'driving'}}),
    r('busy: calibration drive', {when: {state: 'calibrating'}}),
    r('busy: a setup step', {when: {state: 'setup'}}),
    r('busy: checking its position on the dock', {when: {state: 'checking'}}),
    r('busy: {state}', {when: {state: {present: true}}}),
    r('busy with something else'),
  ],
  STILL_STOPPING: [
    r('the last calibration drive is still stopping, try again in a moment', {when: {type: 'CALIBRATION_REFUSED'}}),
    r('the last drive is still stopping, try again in a moment', {when: {type: 'DRIVE_REFUSED'}}),
    r('the last mow is still stopping, try again in a moment'),
  ],
  // COMMAND_REFUSED: the command doesn't fit the state (its action wouldn't be offered), no job to drop, the mower
  // already on another area or path than the one seen when it was tapped
  WRONG_STATE: [r("doesn't fit what the mower is doing now")],
  NO_JOB: [r('there is no interrupted mow')],
  CHANGED: [
    r('the mower was already on the next part, nothing was skipped', {when: {path: {present: true}}}),
    r('the mower was already on the next area, nothing was skipped'),
  ],
  STILL_SAVING: [r('the last change of the map is still being saved')],
  // the MowBite Updater updates MowBite OS (system.hold), a start or a change of its data waits: in a *_REFUSED and in
  // the data of an error -32004, with until (unix s)
  HOLD: [r('update running until {until_clock}', {when: {until_clock: {present: true}}}), r('update running')],
  EMERGENCY: [
    r('emergency stop', {when: {type: 'INCIDENT'}}),
    r('emergency stop', {when: {type: 'MANUAL_BLADE_OFF'}}),
    r('emergency stop, reset it first'),
  ],
  // what an incident was kept for (INCIDENT), the ones not named elsewhere
  UNEXPECTED_RESTART: [r('restarted without being stopped')],
  CRASH: [r('a process of MowBite OS ended by itself')],
  CALIBRATION_FAILED: [r('calibration drive failed')],
  DOCKING_FAILED: [r('docking failed')],
  MOW_MOTOR_SPINUP_FAILED: [r("the blade didn't come up to speed")],
  UNDOCKING_FAILED: [r('leaving the dock failed')],
  POSITION_JUMP: [r('position jumped {distance:2} m', {when: {distance: {present: true}}}), r('position jumped')],
  MARK: [r('marked by you')],
  STOP: [r('mowing by hand ended', {when: {type: 'MANUAL_BLADE_OFF'}}), r('stopped without a command, no event gave the reason')],
  NO_SAFETY_MEASUREMENT: [r('safety not yet verified on this platform, mowing and driving are blocked')],
  ON_DOCK: [
    ...['SETUP_REFUSED', 'SETUP_BLOCKED'].map((type) => r('on the dock, take the mower off first', {when: {type}})),
    r('on the docking station, drive it off by remote control first'),
  ],
  RAIN: [r('rain')],
  DARK: [r('the sun has set')],
  // MowBite OS's schedule: the plan's end time came or its areas are paused
  SCHEDULE: [
    r("the plan's end time has come", {when: {detail: 'end'}}),
    r("the plan's areas are paused", {when: {detail: 'pause'}}),
    r('the schedule'),
  ],
  NOT_DOCKED: [
    r('only in the dock', {when: {type: 'OPENMOWER_REFUSED'}}),
    r('not in the dock, a scheduled start only works from there'),
  ],
  // DOCKING (api 96): it lost the contact on the station and drives onto it once more, slowly
  CONTACT_LOST: [r('contact lost in the dock, it drives onto the contacts once more')],
  // DOCK_MOVED and DOCK_CONTACTS_CHECK (api 96)
  STATION_MOVED: [r('it docked clearly off the recorded dock several times in a row')],
  CONTACTS_CHECK: [r('charging often starts late, the contact drops, or it has to drive onto the contacts again')],
  // OPENMOWER_SWITCH and OPENMOWER_REFUSED (api 97)
  BACK: [r('the MowBite Updater took over the way back')],
  UPDATER: [r("the MowBite Updater doesn't answer or can't do it right now")],
  SWITCHING: [r('a switch is running already')],
  BLADE_ON: [r('only with the blade off')],
  ALARM: [r('the alarm is still on, clear it first')],
  // CAMERA_REFUSED and CAMERA_CHANGED (api 98): over the modem without live_cellular
  CELLULAR: [r('to save data, the live view over mobile data is off. You can turn it on under Settings › Mower › Mobile data.')],
  // UPDATE_REFUSED of the modem and the eSIM (api 98): the catalog's help and fix
  MODEM_FAILED: [r("the mobile modem didn't answer, or not as expected. Wait a moment and try again. If it still doesn't work, restart the modem in Settings › Mower › Mobile data.")],
  ESIM_FAILED: [r("the eSIM refused the step, or it failed. Try again, and check the activation code when downloading a profile. If it still doesn't work, ask your provider whether the code is still valid.")],
  NOT_FOUND: [r("this eSIM profile isn't on the mower. Reload the list of profiles.")],
  PROTECTED: [r("the maker's profile stays on the eSIM. This profile can be turned off, but not deleted.")],
  // AREA_SKIPPED on MowBite OS (api 54, OBSTACLES_COVER_REST api 68, BACKWARDS_REFUSED api 111)
  BODY_OUT: [r("on its plan the mower would stick out past the area's edges")],
  NO_PLAN: [r("the planner can't make a plan for this area")],
  START_UNREACHABLE: [r('no part of the plan can be reached from the mower')],
  BACKWARDS_REFUSED: [r("its plan drives backward where the mower isn't allowed to")],
  // AREA_SKIPPED of MowBite Planner under OpenMower, called_home: sent home while it planned
  PLAN_TIMEOUT: [r('the mower was sent home before the plan was ready', {when: {called_home: true}}), r('the planner took too long on this area')],
  OBSTACLES_COVER_REST: [
    r('remembered obstacles cover the rest of the area, {left_out:0} m of lanes left out', {when: {left_out: {present: true}}}),
    r('remembered obstacles cover the rest of the area'),
  ],
  // MOWING_REFUSED of a scheduled start, clock_reason as schedule.get has it
  CLOCK_UNSAFE: [
    r("the mower's clock was never set", {when: {clock_reason: 'never_synced'}}),
    r("the mower's clock jumped", {when: {clock_reason: 'clock_jump'}}),
    r("the mower's clock doesn't match the GPS time", {when: {clock_reason: 'gnss_mismatch'}}),
    r("the mower's clock isn't confirmed"),
  ],
  BATTERY_LOW: [
    // before a calibration drive the charge counts, limit in % there
    r('battery at {battery_percentage} %, the calibration drive needs {limit:0} %', {
      when: {type: 'CALIBRATION_REFUSED', battery_percentage: {present: true}, limit: {present: true}},
    }),
    r('battery at {battery_percentage} %, the update needs {limit} %', {when: {type: 'UPDATE', battery_percentage: {present: true}, limit: {present: true}}}),
    r('battery low ({battery_voltage:1} V)', {when: {type: 'DOCKING', battery_voltage: {present: true}}}),
    r('battery low ({battery_voltage:1} V, at least {limit:1} V needed)', {when: {battery_voltage: {present: true}, limit: {present: true}}}),
    r('battery low ({battery_voltage:1} V)', {when: {battery_voltage: {present: true}}}),
    r('battery low'),
  ],
  BATTERY_CRITICAL: [
    r('battery critically low ({battery_voltage:1} V)', {when: {battery_voltage: {present: true}}}),
    r('battery critically low'),
  ],
  BATTERY_HOT: [
    r('battery too hot ({temperature:0} °C, the limit is {limit:0} °C)', {when: {temperature: {present: true}, limit: {present: true}}}),
    r('battery too hot ({temperature:0} °C)', {when: {temperature: {present: true}}}),
    r('battery too hot'),
  ],
  // a start turned down: limit is motor_cold_temperature there
  MOTOR_HOT: [
    r('mow motor still too hot ({temperature:0} °C, it has to cool down to {limit:0} °C)', {
      when: {type: 'MOWING_REFUSED', temperature: {present: true}, limit: {present: true}},
    }),
    r('mow motor too hot ({temperature:0} °C, the limit is {limit:0} °C)', {when: {temperature: {present: true}, limit: {present: true}}}),
    r('mow motor too hot ({temperature:0} °C)', {when: {temperature: {present: true}}}),
    r('mow motor too hot'),
  ],
  // in the dock: the contacts left for 10 s without a drive of its own, or no current coming. current and limit in A
  NO_CHARGE_CURRENT: [
    r('in the dock, but no charge current ({current:2} A, at least {limit:2} A expected)', {
      when: {type: 'CHARGING_LOST', current: {present: true}, limit: {present: true}},
    }),
    r('in the dock, but no charge current', {when: {type: 'CHARGING_LOST'}}),
    r('on the contacts but not charging'),
  ],
  NO_DOCK: [r('no dock on the map')],
  DOCK_UNREACHABLE: [r('the dock is outside the areas it may drive in')],
  // DOCK_OUTSIDE_AREAS (api 79)
  STATION_OUTSIDE: [r('the dock is outside the areas it may drive in')],
  APPROACH_OUTSIDE: [r('the point in front of the dock is outside the areas it may drive in')],
  REFERENCE_MISMATCH: [
    r('the dock is {distance:2} m from where the map has it, at most {limit:2} m allowed', {
      when: {distance: {present: true}, limit: {present: true}},
    }),
    r('the dock is not where the map has it'),
  ],
  NO_DOCK_CONTACT: [r('off the charging contacts', {when: {type: 'CHARGING_LOST'}}), r('no contact with the docking station')],
  // the theft alarm's (api 94)
  LIFTED: [r('lifted in the dock')],
  // (too briefly for an emergency stop)
  LIFTED_BRIEFLY: [r('lifted briefly while mowing')],
  LEFT_DOCK: [r('off the charging contacts without a command')],
  FAR_FROM_DOCK: [
    r('more than {limit:0} m from the dock, maybe carried off', {when: {type: 'ALARM', limit: {present: true}}}),
    r('far from the dock, maybe carried off'),
  ],
  OUTSIDE_AREAS: [
    r('more than {limit:0} m outside the areas it may drive in, maybe carried off', {when: {type: 'ALARM', limit: {present: true}}}),
    r('outside the areas it may drive in, maybe carried off'),
  ],
  RAISED: [r('triggered manually')],
  CLEARED: [r('alarm cleared')],
  // TELEGRAM_REFUSED: the catalog's help and fix
  TELEGRAM_TOKEN: [r("Telegram doesn't know this token. Copy the token from BotFather's message again.")],
  TELEGRAM_OFFLINE: [r('the mower got no answer from Telegram. Check that the mower is online, then try again.')],
  TELEGRAM_BUSY: [r('another program is already using this bot. Create a separate bot for the mower with BotFather.')],
  NO_POSITION: [
    ...['FIRMWARE', 'FIRMWARE_FAILED'].map((type) =>
      r('the test needs GPS positions, but none are coming in. Carry the mower outdoors. If time has run out, start the test again.', {when: {type}}),
    ),
    r('no position'),
  ],
  POSE_LOST: [r('position lost')],
  POSITION_ACCURACY: [
    r('no position', {when: {no_fix: true}}),
    r('position accurate to {accuracy:2} m, points need {limit:2} m or better', {when: {action: 'point'}}),
    r('position accurate to {accuracy:2} m, points need {limit:2} m or better', {when: {action: 'collect_point'}}),
    r('position accurate to {accuracy:2} m, the dock needs {limit:2} m or better', {when: {action: 'record_dock'}}),
    r('position not accurate enough', {unless: {accuracy: {present: true}}}),
    r('position accurate to {accuracy:2} m, {limit:2} m or better needed', {when: {limit: {present: true}}}),
    r('position accurate to {accuracy:2} m'),
  ],
  // align: why the drive straight ahead that would find it can't run or brought none (api 79)
  NO_HEADING: [
    r('heading not known yet, finding it needs an RTK fix (accurate to {accuracy:2} m, {limit:2} m needed): wait for it or drive the mower 1 to 2 m straight ahead by remote control', {
      when: {align: 'ACCURACY', accuracy: {present: true}, limit: {present: true}},
    }),
    r('heading not known yet, the position got worse than an RTK fix while finding it: drive the mower 1 to 2 m straight ahead by remote control', {
      when: {align: 'ACCURACY'},
    }),
    r("heading not known yet, the mower's dimensions aren't loaded yet: drive it 1 to 2 m straight ahead by remote control", {when: {align: 'BODY'}}),
    r('heading not known yet, too little room here to find it ({needed:1} m all around needed): drive the mower 1 to 2 m straight ahead by remote control', {
      when: {align: 'ROOM', needed: {present: true}},
    }),
    r("heading not known yet, {driven:1} m straight ahead didn't find it: drive the mower 1 to 2 m straight ahead by remote control", {
      when: {align: 'FAILED', driven: {present: true}},
    }),
    r('heading not known yet, drive the mower 1 to 2 m straight ahead by remote control', {when: {align: {present: true}}}),
    r('heading not known yet'),
  ],
  HEADING: [r('heading not good enough')],
  MAP_MISMATCH: [
    r('the map has no reference point recorded', {when: {datum_state: 'unbound'}}),
    r("the map doesn't fit the reference point in use"),
  ],
  MAP_UNREADABLE: [r("the map can't be read")],
  MAP_UNKNOWN: [r("the GPS reference point isn't known yet")],
  NO_MOWING_AREA: [r('no active mowing area on the map')],
  PLANNER_MISSING: [r('the planner is not running')],
  FOLLOWER_MISSING: [r('the path follower is not running')],
  MARKER_UNAVAILABLE: [r('the camera facing the dock cannot measure the marker right now')],
  NO_CHARGE_CONTACTS: [r('no charging contacts are set for this mower, it cannot dock')],
  MANUAL: [r('by hand')],
  TEST: [r('docking test by camera')],
  CROSS_TRACK: [r('too far off its path')],
  // too close to an obstacle or an edge at the start of a way, with escape_result how getting free ended (api 85)
  OUTSIDE: [...noRoom({}), r('no room to set off')],
  TIMEOUT: [
    r('took too long', {when: {type: 'CALIBRATION_FAILED'}}),
    r("the camera didn't answer in time, the camera list shows whether it worked", {when: {type: 'CAMERA_UNLOCK_REFUSED'}}),
    // a stuck mow path by how getting free ended (api 114)
    r('not making progress, found no way out', {when: {escape_result: 'none'}}),
    r("not making progress, backing out didn't help", {when: {escape_result: 'failed', escape_way: 'back'}}),
    r("not making progress, couldn't get free", {when: {escape_result: 'failed'}}),
    r('not making progress, maybe stuck'),
  ],
  INVALID: [...['UPDATE_REFUSED', 'AUTH_REFUSED'].map((type) => r("the mower didn't accept this request", {when: {type}})), r('the path is not valid')],
  NOT_ALLOWED: [r('driving not allowed')],
  PLANNING_FAILED: [r("the planner couldn't make the plan")],
  APPROACH_FAILED: [r("couldn't get to the start of the lane")],
  BLADE_REFUSED: [r("the blade didn't switch on")],
  BLADE_SPINUP_FAILED: [r("the blade didn't reach its speed")],
  DONE: [r('arrived')],
  CANCELED: [r('canceled')],
  STOPPED: [r('stopped')],
  // DRIVE: cause what the planner found (api 79)
  TRANSIT_FAILED: [
    r('no way there on which the whole mower stays in the areas', {when: {cause: 'NO_WAY'}}),
    r('the mower stands outside the areas it may drive in', {when: {cause: 'START_OUTSIDE'}}),
    r('the goal is outside the areas it may drive in', {when: {cause: 'GOAL_OUTSIDE'}}),
    r("the planner isn't ready yet", {when: {cause: 'NOT_READY'}}),
    r("the planner didn't accept the request", {when: {cause: 'BAD_REQUEST'}}),
    r('the search for a way reached its limit', {when: {cause: 'SEARCH_LIMIT'}}),
    r('an error in the planner', {when: {cause: 'INTERNAL'}}),
    r('no way there could be planned'),
  ],
  FOLLOWER_REFUSED: [r("the path follower didn't accept the path")],
  ALREADY_THERE: [r("it's already running", {when: {type: 'MANUAL_MOWING_REFUSED'}}), r('already there')],
  PLANNER_TIMEOUT: [r('no answer from the planner')],
  WHEELS_SLIPPING: [
    r('wheels slipping, found no way out', {when: {escape_result: 'none'}}),
    r("wheels slipping, backing out didn't help", {when: {escape_result: 'failed', escape_way: 'back'}}),
    r("wheels slipping, couldn't get free", {when: {escape_result: 'failed'}}),
    r('wheels slipping'),
  ],
  RING_FEW_POINTS: [r('a line needs at least {limit} points, it has {points}')],
  RING_CROSSES_ITSELF: [r('the line crosses itself')],
  RING_TOO_SMALL: [r('it encloses only {area:2} m², at least {limit:2} m² needed')],
  NO_OUTLINE: [r('no outline recorded yet')],
  TOO_MANY_POINTS: [r('the line has {limit} points, the maximum: close it')],
  POINT_TOO_CLOSE: [r('only {distance:2} m from the last point, more than {limit:2} m needed')],
  DOCK_TOO_CLOSE: [r('only {distance:2} m from the first point, the direction needs at least {limit:2} m')],
  DOCK_WAY_IN: [r("the mower didn't drive far enough in a straight line onto the contacts with an accurate position. Drive out about one meter, then straight back onto the contacts, and record the dock again.")],
  REVERSING: [r('reversing takes back the points ahead of it, drive forward to record')],
  // one with a code not known here says the mower's text (fallback)
  SAVE_FAILED: [
    r('saving failed: the change is not a valid map', {when: {code: 'INVALID'}}),
    r("saving failed: the map doesn't fit the reference point in use", {when: {code: 'DATUM'}}),
    r('saving failed: the map got too large', {when: {code: 'TOO_LARGE'}}),
    r("saving failed: the map couldn't be written", {when: {code: 'STORAGE'}}),
    r('saving failed: no answer from the map service', {when: {code: 'NO_ANSWER'}}),
    r('saving failed', {unless: {message: {present: true}}}),
  ],
  SHAPE_OUTSIDE: [r('the outline leaves out parts of the mower, it may touch things with them')],
  BELOW_DEFAULT: [r("smaller than from the factory, the planner's body check works with the smaller outline")],
  OUTLIERS: [r('back on GPS after outliers')],
  GAP: [r('back on GPS after a gap')],
  // why reset_emergency didn't let go (EMERGENCY_RESET_REFUSED): angle and limit in degrees, seconds since the IMU's last
  // data, when the driver knows them
  STILL_TILTED: [
    r('still tilted ({angle:0}°, less than {limit:0}° needed)', {when: {angle: {present: true}, limit: {present: true}}}),
    r('still tilted'),
  ],
  TILT_UNKNOWN: [
    r('tilt unknown, no data from the IMU for {seconds:1} s', {when: {seconds: {present: true}}}),
    r('tilt unknown, no data from the IMU'),
  ],
  // taken, but the emergency didn't end within 2 s (bits: what still holds), or another reason latched since STOP
  STILL_ACTIVE: [r('still active')],
  LATCH_CHANGED: [r('a new emergency stop reason came up')],
  // only while the setup's safety measurement has the driver go quiet
  SILENT: [r('the mower is checking that it stops by itself without its controller, wait a moment and reset again')],
  LEARNING: [r('the mower is assigning its inputs, finish or cancel that in the setup')],
  FOREIGN_HOST: [r('another computer is talking to the board')],
  DRIVER_MISSING: [
    ...['CAMERA_REFUSED', 'CAMERA_CHANGED'].map((type) => r('the hardware driver is not reporting, the camera waits for it', {when: {type}})),
    r('the hardware driver is not running'),
  ],
  SAFETY_MISSING: [r('the safety filter is not running')],
  NO_ANSWER: [r('no answer in time')],
  // SOUND_REFUSED: the situation has no sound file, or an upload (sound.upload) the mower didn't take
  NO_FILE: [r('the mower has no sound for this situation')],
  NOT_MP3: [r('the file is not an MP3 the mower can play')],
  // sound.play and sound.test without a confirmed speaker, or before the sound reached it (api 89)
  NO_SPEAKER: [r('no speaker is confirmed for this mower')],
  NOT_READY: [r("the sound isn't at the mower's speaker yet, or the speaker doesn't answer yet. Wait a moment and try again.")],
  TOO_LONG: [
    r('the sound is {seconds:1} s long, at most {limit} s', {when: {seconds: {present: true}, limit: {present: true}}}),
    r('the sound is longer than {limit} s', {when: {limit: {present: true}}}),
    r('the sound is too long'),
  ],
  TOO_SHORT: [
    r('the sound is only {seconds:1} s long, at least {limit:1} s', {when: {seconds: {present: true}, limit: {present: true}}}),
    r('the sound is too short'),
  ],
  // limit in bytes, the whole file's is MAX_SOUND_BYTES (lib/soundLimits)
  TOO_LARGE: [r('the file is larger than 2 MB', {when: {limit: 2 << 20}}), r('the file is too large')],
  CHECKSUM: [r('the file arrived damaged, upload it again')],
  NO_SPACE: [r('no space left on the mower, delete another sound of your own or choose a smaller file')],
  PART_ORDER: [r('a part of the file arrived out of order, upload it again')],
  RESTART_HOLD_STAYS: [r("the lock after the unexpected restart couldn't be removed")],
  // CAMERA_REFUSED, CAMERA_CHANGED and camera.list: why a camera shows no picture now (DRIVER_MISSING above)
  CAMERA_BUSY: [r('two are watching already, at most two at a time')],
  LOCKED_AFTER_CRASH: [r("the mower's system crashed while this camera ran, it stays off until it's unlocked")],
  NOT_SET_UP: [r('the camera is not set up on the mower')],
  // CAMERA_UNLOCK_REFUSED (TIMEOUT and UNSUPPORTED with the others)
  NOT_LOCKED: [r("this camera isn't locked after a crash")],
  NOT_AT_REST: [
    r('only while the mower does nothing and no emergency stop is on', {when: {type: 'OPENMOWER_REFUSED'}}),
    r('only while the mower stands, does nothing and the blade is still'),
  ],
  FAILED: [
    r("the service isn't running. The mower tries again every minute.", {when: {type: 'REMOTE_ACCESS'}}),
    r("the mower couldn't make the change, try again", {when: {type: 'UPDATE_REFUSED'}}),
    r("the lock of the camera couldn't be deleted: {detail}", {when: {detail: {present: true}}}),
    r("the lock of the camera couldn't be deleted"),
  ],
  BLADE_RUNNING: [r('not while the blade is running')],
  TOO_HOT: [r("the mower's computer is too hot, the camera pauses")],
  NO_SIGNAL: [r('the camera gives no picture right now')],
  // nothing they see can be put into the map, the heading comes as the mower sets off (api 85)
  NO_POSE: [r("the mower doesn't know its position or heading yet")],
  // OBSTACLE_SIGHT, also the camera reasons above
  TOO_DARK: [r('too dark to see')],
  TOO_BRIGHT: [r('too bright, glare or a low sun')],
  COVERED: [r('the lens is covered or dirty')],
  // STATE PAUSED (api 53)
  MAP_CHANGED: [r('the mowing areas changed while mowing, Continue makes a new plan')],
  // PIECE_LEFT_OUT: after a pause no way led back to the piece (api 118)
  NO_WAY: [r('no way to this spot')],
  // the bumper hit something without a way around, the spot isn't kept in mind (api 79)
  NO_WAY_AROUND: [r('no way past the obstacle it bumped into')],
  DOCK_CONTACT: [r("on the dock's contacts", {when: {type: 'MANUAL_BLADE_OFF'}}), r('touched the dock while mowing')],
  POSITION_UNSTABLE: [
    r('position unreliable here', {when: {type: 'PIECE_LEFT_OUT'}}),
    r('lost the position {times} times in a row without making progress', {when: {times: {present: true}}}),
    r('lost the position again and again without making progress'),
  ],
  // STATE PAUSED and a start turned down where obstacle_mode stops for them (api 51, drives api 79), kind the most serious
  // one that holds it
  OBSTACLE: [
    ...['MOWING_REFUSED', 'DRIVE_REFUSED', 'CALIBRATION_REFUSED'].flatMap((type) => [
      r('the camera still sees a person in the way', {when: {type, kind: 'PERSON'}}),
      r('the camera still sees an animal in the way', {when: {type, kind: 'ANIMAL'}}),
      r('the camera still sees an obstacle in the way', {when: {type}}),
    ]),
    r('a person in the way', {when: {kind: 'PERSON'}}),
    r('an animal in the way', {when: {kind: 'ANIMAL'}}),
    r('an obstacle in the way'),
  ],
  // MOWING_REFUSED with mow_with_blade while the driver doesn't let the blade turn (api 79)
  BLADE_NOT_RELEASED: [r("the blade isn't released on this mower yet, finish the blade step of the setup")],
  // MOWING_REFUSED while the map of an older backup isn't confirmed (data.rollback.confirm)
  DATA_ROLLBACK: [r("the map of the restored backup isn't confirmed yet")],
  SELF_TEST: [r('the camera is still testing itself after the start, for that the mower has to stand with the blade off')],
  // UNEXPECTED_RESTART: what ended MowBite OS before
  KERNEL_CRASH: [r('the kernel crashed')],
  OS_CRASH: [r('MowBite OS crashed')],
  POWER_LOSS: [r('interrupted while working', {when: {hold: true}}), r('power cut or reset')],
  NODE_STALLED: [r('a part of MowBite OS stopped responding')],
  STORAGE_NOT_WRITABLE: [
    ...['SETUP_REFUSED', 'SETUP_BLOCKED'].map((type) => r("the mower can't save the state of the setup", {when: {type}})),
    r("the mower can't write to its storage, starting is blocked until it can"),
  ],
  // why MowBite OS doesn't start (mowbite/host/status)
  CRASH_LOOP: [r('it crashed {restarts} times and stays off', {when: {restarts: {present: true}}}), r('it crashed several times and stays off')],
  DATA_DIR_LOCKED: [r("another MowBite OS is using the mower's data right now")],
  DATA_ERROR: [r("it can't read or prepare its data")],
  DATA_NO_SPACE: [r('no space on the mower to back up its data before starting')],
  DDS_PROFILE: [r('the profile its parts use to talk to each other is missing or unreadable')],
  SCHEMA_NEWER: [r("the mower's data is from a newer version of it")],
  // MowBite OS's updates (update.status): why one waits, isn't installed or was taken back
  APP_TOO_OLD: [r('this version of the app is too old for the MowBite OS on the mower')],
  OS_TOO_OLD: [
    r('this kernel update needs a newer version of MowBite OS', {when: {type: 'UPDATE', component: 'kernel'}}),
    r('this base system update needs a newer version of MowBite OS', {when: {type: 'UPDATE', component: 'base'}}),
    // (only firmware.update is turned down with it)
    ...['FIRMWARE', 'UPDATE_REFUSED'].map((type) => r('this firmware update needs a newer version of MowBite OS', {when: {type}})),
    r('this version of the app needs a newer version of MowBite OS'),
  ],
  APP_API_BREAK: [r('this version of the app was built for another major version of the interface than the MowBite OS on the mower')],
  PLANNER_INTERFACE: [r("this version of the planner doesn't match the interface of the MowBite OS on the mower")],
  PLANNER_DATA: [r('this version of the planner stores its data differently from how the MowBite OS on the mower reads it')],
  JOB_OPEN: [r('waiting until the started mow is finished or reset')],
  SCHEDULED_START: [
    r('the schedule starts mowing at {at_clock}', {when: {at_clock: {present: true}}}),
    r('the schedule starts mowing soon'),
  ],
  BAD_BUNDLE: [r('the update file is damaged')],
  BAD_ORIGIN: [r("the update isn't from a source set up on the mower")],
  BAD_SIGNATURE: [r("the update isn't signed with a known key")],
  PLATFORM_MISMATCH: [r('the update is built for another mower model')],
  PLATFORM_CONFIG: [r('values of this mower model are missing')],
  BASE_TOO_OLD: [r("needs a newer base system on the mower, it isn't installed by itself")],
  BLOCKED: [r("skipped by the automatic update: it failed before, was taken back or doesn't fit this mower")],
  INTERNAL: [r('an error in the updater of MowBite OS')],
  INTERRUPTED: [
    r('MowBite OS restarted while the step was running', {when: {type: 'SETUP_STEP'}}),
    r('the switch was interrupted', {when: {type: 'UPDATE', component: 'kernel'}}),
    r('the switch was interrupted, the mower stays on the previous version'),
  ],
  LIBRARY_MISSING: [r('a library it needs is missing on the mower')],
  NO_HOLD: [r("MowBite OS couldn't stop the mower for the update")],
  OLD_SERIAL: [r('not newer than the version running')],
  ROLLED_BACK_BY_HAND: [r("rolled back by hand, it isn't installed again by itself")],
  UNFINISHED: [r("an earlier update didn't finish")],
  UNHEALTHY: [
    r("the mower didn't run properly with the new base system, so it went back to the previous one. Create a support package.", {when: {type: 'BASE_FELL_BACK'}}),
    ...['KERNEL_FALLBACK', 'KERNEL_FELL_BACK'].map((type) =>
      r("the mower didn't run properly with the new kernel, so it went back to the previous kernel. Create a support package.", {when: {type}}),
    ),
    // (it ended so with the new kernel still running)
    r("the mower doesn't run properly with the new kernel", {when: {type: 'UPDATE', component: 'kernel'}}),
    r("the mower didn't run properly after the update"),
  ],
  // the kernel of a Tron (api 115): why the last one didn't stay (KERNEL_FALLBACK, KERNEL_FELL_BACK), its update held
  // up or turned down, the catalog's help and fix
  COUNT_EXHAUSTED: [
    r("the new base system didn't start properly, so the previous one is running again. Create a support package.", {when: {type: 'BASE_FELL_BACK'}}),
    r("the new kernel didn't start properly, so the previous kernel runs again. Create a support package."),
  ],
  NOT_BOOT_KERNEL: [r("the mower started differently than expected, so it didn't start the new kernel. Install the kernel update again.")],
  NO_MODULES: [r('parts of the new kernel were missing on the mower, so the previous kernel runs again. Install the kernel update again.')],
  SELECTION_DAMAGED: [r("the mower couldn't read which kernel to start, so it started the previous one. Install the kernel update again.")],
  SHA_MISMATCH: [r('the stored kernel was damaged, so the mower started the previous kernel. Install the kernel update again.')],
  STARTER_DEVICE: [r("the mower didn't find the storage of the new kernel and started the previous kernel. Install the kernel update again. If this continues, create a support package.")],
  STARTER_ERROR: [r('something went wrong when the new kernel was started, so the previous kernel runs again. Install the kernel update again. If this continues, create a support package.')],
  STARTER_IO: [r("the mower couldn't read the new kernel and started the previous one. Install the kernel update again. If this continues, create a support package.")],
  KERNEL_FELL_BACK: [r("the new kernel didn't run properly, so the mower went back to the previous kernel")],
  KERNEL_WRITE_FAILED: [r("the new kernel couldn't be stored. The mower keeps running unchanged. Try again later. If this continues, create a support package.")],
  KERNEL_NOT_APPROVED: [r("This kernel hasn't been tested with your mower's hardware yet and won't be installed. The mower will keep running on its current kernel.")],
  KERNEL_CONFIRM_NEEDED: [r('a kernel update restarts the mower, so it needs a confirmation in the app. Start the kernel update in the MowBite app.')],
  // the base system under it (api 126), its update held up or turned down
  BASE_FELL_BACK: [r("the new base system didn't run properly, so the mower went back to the previous one")],
  BASE_WRITE_FAILED: [r("the new base system couldn't be saved. The mower keeps running as before. Try again later. If this continues, create a support package.")],
  BASE_CONFIRM_NEEDED: [r('a base system update restarts the mower, so it needs confirmation. Start it in the MowBite app.')],
  BASE_STILL_NEEDED: [r('an installed update or the running kernel needs the newer base system. Roll that back first, then the base system.')],
  // the firmware of a Tron's boards: why it waits, failed or was turned down, and a start held until it is tested
  FIRMWARE_LOCKED: [r("the new firmware isn't fully tested yet, so the mower stays stopped. Finish the test under Updates.")],
  BOARD_SILENT: [
    r("this board isn't reporting its firmware, so there's no update for it. Restart the mower. If that doesn't help, create a support package.", {when: {type: 'UPDATE_REFUSED'}}),
    r("a board isn't reporting its firmware. Write the firmware again. If that doesn't help, create a support package."),
  ],
  NO_FIRMWARE: [r("the new firmware is missing on the mower or doesn't match. Update MowBite OS, then try again.")],
  STOP_TEST: [r("STOP on the mower wasn't pressed and released in time. Start the test again, then press STOP and release it.")],
  WRITE_FAILED: [r("the firmware wasn't written properly, or the board doesn't work right with it. Write it again. If that doesn't help, create a support package.")],
  ABORTED: [r('aborted before anything was written')],
  FIRMWARE_CONFIRM_NEEDED: [r('the mower stays stopped while the firmware is being written. Confirm the update in the app first.')],
  FIRMWARE_NEWEST: [r('this board already has the latest firmware')],
  FIRMWARE_NOT_LOCKED: [r('no firmware is waiting to be tested')],
  HOST_TOO_OLD: [r('this update needs a newer version of MowBite Host. Update MowBite Host first.')],
  NOT_CHARGING: [r("the mower isn't charging")],
  UPDATE_NO_SPACE: [r('not enough space on the mower to unpack the update')],
  // SMS (api 152)
  SMS_REJECTED: [r("the mobile provider didn't accept it")],
  SMS_NO_NETWORK: [r("the mower couldn't find a mobile network")],
  SMS_COOLDOWN: [r('an SMS of this kind was sent to this number a short while ago')],
  SMS_LIMIT: [r('the mower has already sent a lot of SMS messages in the last 24 hours')],
  ...HOTSPOT_HELD,
  NO_FIREWALL: [
    ...['REMOTE_ACCESS', 'UPDATE_REFUSED'].map((type) =>
      r("the mower couldn't set up protection for it. Restart the mower. If that doesn't help, create a support package.", {when: {type}}),
    ),
    ...['CELLULAR_HELD', 'SMS'].map((type) => r("This mower's kernel doesn't have the protection needed for mobile data. Install the latest MowBite Kernel.", {when: {type}})),
    ...HOTSPOT_HELD.NO_FIREWALL,
  ],
  // the list of a caster (NTRIP_REFUSED), BUSY with the others
  LOGIN: [r('this service only shows its list with a login', {when: {type: 'NTRIP_REFUSED'}}), ...HOTSPOT_HELD.LOGIN],
  NO_LIST: [r("this service doesn't offer a list")],
  UNREACHABLE: [r("the service didn't respond in time")],
  // the way from away
  NOT_IN_OS: [r("this version of MowBite OS doesn't support it yet. Install the latest update.")],
  NO_BROKER: [r("the mower will set it up once it's idle")],
  NO_TUN: [r("the mower's system doesn't support it. Install the latest kernel update if there is one.")],
  NO_INTERNET: [r("the mower didn't get a sign-in page. Check its Wi-Fi and try again.")],
  // turned down over the way from away; an emergency with STOP or a lift in it is one of them
  HOME_ONLY: [
    r('STOP was pressed on the mower, or the mower was lifted. You can only reset this emergency stop at home.', {when: {type: 'EMERGENCY_RESET_REFUSED'}}),
    r("This only works while you're connected to the mower at home."),
  ],
  // parts of the map wait for the answer how they came about (lib/frameOpen)
  MAP_FRAME_OPEN: [r('some areas or the dock still need your answer. Open the map and answer how each remaining area and the dock were created.')],
  MAP_FRAME: [r('the map is from a different version or another program')],
  // map.backup.* turned down (api 122), what helps: BACKUP_REFUSED
  NO_MAP: [r('there is no map yet')],
  BACKUPS_FULL: [r('no space left. Delete an old backup first.')],
  UNKNOWN_BACKUP: [r('this backup no longer exists')],
  BACKUP_DATUM: [r('the backup belongs to a different reference point')],
  BACKUP_FAILED: [r("the current map couldn't be backed up")],
  UNKNOWN_AREA: [r('this no longer exists on the mower')],
  NOT_OPEN: [r('the question has already been answered')],
  // host.hotspot_set turned down (UPDATE_REFUSED, api 104)
  LOGIN_OPEN: [r('the Wi-Fi extender only works with the login on. Turn it on in Settings › Mower › Login.')],
  NOT_APP: [r("this mower or its system can't do this")],
  NOT_YET: [r("this mower or its system can't do this")],
  // host.* turned down
  START_NOT_OK: [
    r("the newly installed mower isn't fully up yet: {message}", {when: {message: {present: true}}}),
    r("the newly installed mower isn't fully up yet: a service failed, the Wi-Fi is missing or MowBite OS isn't running yet"),
  ],
  UNSUPPORTED: [r("this camera can't be unlocked from the app", {when: {type: 'CAMERA_UNLOCK_REFUSED'}}), r("this mower or its system can't do this")],
  WIFI_FAILED: [r("the mower couldn't join this Wi-Fi, the previous connection stays")],
  // EMERGENCY_IMAGE_REFUSED (api 103) and ALARM_PHOTO_REFUSED (api 157): the catalog's help
  PHOTO_GONE: [
    r('the mower no longer has this photo. It only keeps photos for a limited time and deletes the oldest ones when their space is full.', {
      when: {type: 'ALARM_PHOTO_REFUSED'},
    }),
    r('the mower no longer has this photo. It keeps only the latest emergency photos for a limited time, and turning emergency photos off deletes them all.'),
  ],
  // host.kernel_probe without a kernel for a test in recovery (api 100), the installer offers it
  NO_TRIAL_KERNEL: [r("there's no kernel on the mower that the installer wrote for a test. Write the kernel again with the installer.")],
  // host.ssh on without a password where root has none yet
  NO_PASSWORD: [r('root has no password yet, set one to turn SSH on')],
  // update.* turned down
  NOT_UPDATING: [r('no update is running')],
  NO_NEWER: [r('MowBite OS is up to date')],
  NO_PREVIOUS: [r('there is no previous version to go back to')],
  UNKNOWN_REVISION: [r("the mower doesn't know this version")],
  // the calibration drive (CALIBRATION_REFUSED, CALIBRATION_FAILED): rate and limit in reports a second
  NO_RTK: [r('the exact position (RTK fix) was lost on the way', {when: {type: 'SETUP_STEP'}}), r('no RTK fix')],
  // blocked_by: what ends the strip short (api 79)
  NO_ROOM: [
    r('not enough room here, the drive needs {length:1} m and has {free_length:1} m, the dock is in the way: drive the mower away from it', {
      when: {blocked_by: 'station', length: {present: true}, free_length: {present: true}},
    }),
    r('not enough room here, the drive needs {length:1} m and has {free_length:1} m, an obstacle is in the way: drive the mower away from it', {
      when: {blocked_by: 'obstacle', length: {present: true}, free_length: {present: true}},
    }),
    r('not enough room here, the drive needs {length:1} m and has {free_length:1} m, the area ends: drive the mower further into the area', {
      when: {blocked_by: 'edge', length: {present: true}, free_length: {present: true}},
    }),
    r('not enough room here, the drive needs {length:1} m and has {free_length:1} m', {
      when: {length: {present: true}, free_length: {present: true}},
    }),
    r('not enough room here for the calibration drive'),
  ],
  SLOPE: [
    r('the ground is too steep ({slope:0}°, at most {limit:0}°)', {when: {slope: {present: true}, limit: {present: true}}}),
    r('the ground is too steep'),
  ],
  GNSS_RATE: [
    r('the GPS reports {rate:1} times a second, {limit:1} needed', {when: {rate: {present: true}, limit: {present: true}}}),
    r('the GPS reports too rarely'),
  ],
  SENSOR_MISSING: [
    r('a sensor it needs reports {rate:1} times a second, {limit:1} needed', {when: {rate: {present: true}, limit: {present: true}}}),
    r("a sensor it needs doesn't report"),
  ],
  CALIBRATION_MISSING: [
    r('no sign from the calibration program for {seconds:0} s', {when: {seconds: {present: true}}}),
    r('the calibration program is not running'),
  ],
  IMU_GRAVITY: [
    r("the IMU measures {gravity:1} m/s² of gravity, that's not right", {when: {gravity: {present: true}}}),
    r("the IMU doesn't measure gravity as it should"),
  ],
  GYRO_SIGN: [r('the gyro measures the turn in the opposite direction to the wheels')],
  GYRO_OFFSET: [r('the gyro measures turning while the mower is standing still')],
  NOT_STANDING: [r('the mower moved when it should have stood still')],
  NOT_MOVING: [r("doesn't move")],
  NOT_TURNING: [r("doesn't turn")],
  TURN_SLIDE: [r('slid away while turning on the spot')],
  OVERSPEED: [r('drove faster than allowed')],
  LEFT_LANE: [r('left its lane')],
  // CORRECTIONS: limit in s, code the caster's HTTP status
  LOST: [r('none from the NTRIP caster for {limit:0} s', {when: {limit: {present: true}}}), r('none from the NTRIP caster')],
  RESTORED: [r('coming back')],
  REJECTED: [
    r('the NTRIP caster turned the login down (HTTP {code})', {when: {code: {present: true}}}),
    r('the NTRIP caster turned the login down'),
  ],
  SOURCE_CHANGED: [r('from another caster or mountpoint than before')],
  // REQUEST_REFUSED: limit in bytes
  CORRELATION_DATA: [
    r('its correlation data is longer than {limit} bytes', {when: {limit: {present: true}}}),
    r('its correlation data is too long'),
  ],
  RESPONSE_TOPIC: [r('its response topic is not rpc/response/ and a token')],
  // the setup program: why a step failed (SETUP_STEP), can't go on now (SETUP_BLOCKED) or a call was turned down (SETUP_REFUSED)
  NOT_STARTER: [r('this step was started on a different device, or the app has been reopened since then. Continue on the other device, or cancel the step and start it again here.')],
  OTHER_FIRMWARE: [
    r('the board reports firmware {firmware}, the safety measurement ran with {measured}', {when: {firmware: {present: true}, measured: {present: true}}}),
    r('the board reports other firmware than the safety measurement ran with'),
  ],
  NOT_SEEN: [r("the mower didn't notice the action")],
  WRONG_INPUT: [r('input {seen} switched instead of the one expected', {when: {seen: {present: true}}}), r('an input other than the one expected switched')],
  NO_EMERGENCY: [r('the input switched, but no emergency stop came in time')],
  STOPPED_EARLY: [r('even a short trigger brought the emergency stop')],
  WRONG_SIGN: [r('the motion sensor reported the move the other way around')],
  LIMIT: [r('a value is out of its bounds')],
  NO_DATA: [
    r('no data from the inputs of the board', {when: {source: 'hw/inputs'}}),
    r('no link counts from the driver of the board', {when: {source: 'hw/link_stats'}}),
    r("the mower didn't report its firmware after the restart", {when: {source: 'hw/capabilities'}}),
    r('no data from board, motion sensor or GPS'),
  ],
  INPUT_ACTIVE: [r('the input is still triggered, let go of it first')],
  // the step that assigns the lines of the inputs (inputs_assign) and the lines of a step input
  LINE_SILENT: [r('line {lines} did not switch with any action', {when: {lines: {present: true}}}), r('a line of this input did not switch')],
  NO_LINE: [r('none of the lines watched changed')],
  AMBIGUOUS: [r('more than one line changed at once ({lines})', {when: {lines: {present: true}}}), r('more than one line changed at once')],
  FLUTTER: [r('line {lines} changed while nothing was touched', {when: {lines: {present: true}}}), r('a line changed while nothing was touched')],
  // the table of inputs_assign or the date and stand time of summary, after the restart
  NOT_APPLIED: [
    r('the mower does not use what the step wrote, {key} is set by hand in the device file', {when: {key: {present: true}}}),
    r('the drivers are not running yet after the restart', {when: {check: 'hardware'}}),
    r("the mower doesn't use the release after the restart", {when: {check: 'firmware'}}),
    r('the mower does not use what the step wrote after the restart'),
  ],
  RESTART_FAILED: [r('MowBite OS was not back within {limit:0} s', {when: {limit: {present: true}}}), r('MowBite OS was not back in time')],
  CONFIRM_MISSING: [r('not every point is confirmed')],
  INVALID_VALUE: [r("the value doesn't fit this step")],
  LOCKED: [r('another step has to pass first')],
  NOT_SKIPPABLE: [r("this step can't be skipped")],
  UNKNOWN_STEP: [r('the mower has no such step')],
  // setup.platform.set turned down (api 57)
  PLATFORM_FIXED: [r('the installation sets which mower this is')],
  UNKNOWN_PLATFORM: [r("this version of MowBite OS doesn't know the mower")],
  VERSION: [r('the setup changed in the meantime, try again')],
  // setup.ports.listen turned down (api 71): by the node of the platform or another program that holds the port, the
  // error of opening it
  PORT_UNKNOWN: [r('the mower has no such port, reload the list')],
  PORT_IN_USE: [r('{node} uses the port', {when: {node: {present: true}}}), r('{by} uses the port', {when: {by: {present: true}}}), r('a driver or another program uses the port')],
  PORT_NOT_OPENED: [r("the port couldn't be opened ({error})", {when: {error: {present: true}}}), r("the port couldn't be opened")],
  LISTENING: [r('another port is being listened to, wait for its result')],
  WRONG_METHOD: [r('this step works differently')],
  // the steps that turn the wheels (kind drive) and the lock of the safety
  NOT_OFFERED: [r("the board of this mower doesn't offer this check")],
  RESTARTS_LOW: [r('the driver has restarted several times recently, restart MowBite OS first')],
  SAFETY_INPUTS: [r('STOP button, lifting and bumper have to pass at a standstill first')],
  BLADE_NOT_ALLOWED: [
    // mowing by hand: by cause
    ...(
      [
        ['safety_measurement', "the setup's safety check is missing or didn't pass, do it in the setup"],
        ['telemetry', 'no data from the mow motor'],
        ['dock_contact', "it stands on the dock's contacts, drive it off first"],
        ['mow_with_blade', 'mowing with the blade is turned off on this mower'],
        ['emergency', 'emergency stop, reset it first'],
        ['not_released', "the blade wasn't released in the setup"],
      ] as const
    ).flatMap(([cause, en]) => HAND_TYPES.map((type) => r(en, {when: {type, cause}}))),
    ...HAND_TYPES.map((type) => r("the blade isn't allowed now", {when: {type}})),
    r("the driver doesn't let the blade turn ({key} is false)", {when: {key: {present: true}}}),
    r("the driver doesn't let the blade turn"),
  ],
  // a call of the login turned down (AUTH_REFUSED); AUTH_CONFIRM_NEEDED also for a call that takes the password again
  AUTH_FAILED: [r("the password isn't right")],
  AUTH_NOT_SET: [r('no password yet')],
  AUTH_NOT_ARMED: [r('the login is off')],
  AUTH_ARMED: [r('the login is already on')],
  AUTH_NO_WINDOW: [r('the confirmation at the mower no longer applies')],
  AUTH_NOT_YOURS: [r('another device asked at the mower, only that one can set the password')],
  AUTH_REQUEST_CONFLICT: [r('two devices asked at the same time, ask again')],
  AUTH_EXPIRED: [r('that took too long')],
  AUTH_THROTTLED: [r('too many tries')],
  AUTH_FULL: [r('no room for another device, sign one out first')],
  AUTH_NOT_AT_REST: [r('the mower is on the move, it has to stand still for this')],
  AUTH_QUIET_HOURS: [r("it's quiet time, the mower should stay quiet")],
  AUTH_REPLAY: [r('the request was out of date')],
  AUTH_CONFIRM_NEEDED: [r('the password is needed again for this')],
  ARMING_FAILED: [r("the login couldn't be turned on, it is off again")],
  DISARMING_FAILED: [r("the login couldn't be turned off, it stays on")],
  LOGIN_NEEDS_NEWER: [r("the mower's software is too old for the login")],
  // mowing by hand turned down (MANUAL_MOWING_REFUSED)
  NOT_MANUAL: [r("the mower isn't mowing by hand")],
  BLADE_HELD: [r('the blade is on already, turn it off first, then on again here')],
  BLADE_TOKEN_EXPIRED: [r('the blade went off in the meantime, turn it on again')],
  // why the blade of mowing by hand went off (MANUAL_BLADE_OFF), the others above
  REQUESTED: [r('turned off')],
  ALIVE_TIMEOUT: [r('no sign of life from the phone that turned it on')],
  IDLE_TIMEOUT: [r('not driven for a while')],
  STATE: [r('the mower left mowing by hand')],
  TELEMETRY: [r('no data from the mow motor')],
  PAUSE: [r('paused')],
  ABORT: [r('stopped')],
  REFUSED: [r('the mower refused the blade (mow motor)')],
  SAFETY_AIR: [r('every other safety check has to pass first, including the blade check')],
  SAFETY_STEPS: [r("every safety check has to pass first, skipped ones don't count")],
  NO_STANDSTILL: [r("the mower didn't come to a standstill after the stop")],
  DRIVER_REFUSED: [r('the board refused the check, the mower charges or the blade runs')],
  LOGIC_REFUSED: [r("the mower didn't take the step: it is on its way, charging or in an emergency stop")],
  NOT_DONE: [r("the action wasn't done, the check doesn't count")],
  OUTDATED: [r('since then a new calibration drive ran or its values were changed', {when: {step: 'calibration'}}), r('what the step checked no longer applies')],
  NOT_RELEASED: [r("the emergency stop of the step couldn't be cleared")],
  // values less strict than from the factory (api 128)
  STOP_NEEDED: [r('values less strict than factory settings only work if you pressed STOP on the mower shortly beforehand. Press STOP, reset the emergency stop, and save again.')],
  // step position: the map didn't take the reference point it measured (api 79)
  DATUM: [r("the position was exact, but the mower couldn't store the reference point of the garden")],
  NO_START: [r("the wheels or the blade didn't turn on command")],
  NO_RESTART: [r("after the release the wheels didn't turn again")],
  NO_RETURN: [r("the driver of the board wasn't back within {limit:0} s", {when: {limit: {present: true}}}), r("the driver of the board wasn't back in time")],
  RELEASED: [r('the app stopped following the step, the mower stopped')],
  STARTED_AGAIN: [r('a wheel or the blade turned while it had to stand still')],
  WRONG_DIRECTION: [r('a wheel turned the opposite way from what was asked')],
  WRONG_WHEEL: [r('a wheel other than the right one turned, the motors are swapped')],
  // the owner's measurement of firmware the driver doesn't list (api 73)
  NOT_OPENED: [r("the driver didn't let the measurement run or ended it")],
  RUN_AGAIN: [r('the run passed, {passed} of {needed} in a row so far', {when: {needed: {present: true}}}), r('the run passed, another one in a row has to pass')],
  FIRMWARE_CHANGED: [r("the firmware changed during the run, it doesn't count")],
  FIRMWARE_OLDER: [r("a board's firmware is older than every known one, update it through the manufacturer first")],
  NO_DEVICE_ID: [r("the mower can't identify itself clearly, the measurement isn't possible on it")],
};

// what led it in on a try that failed (guide at DOCKING_RETRY and DOCKING_FAILED), put before the rest
export const GUIDED: Record<string, string> = {marker: 'Led by the dock camera.', position: 'Led by its position.'};

// what the dock camera's cause and detail at DOCKING_RETRY and DOCKING_FAILED mean and what helps, the catalog's texts
// (x-texts in the OS's schema); the cause's name is a variant of dock_failed
export const DOCK_CAUSES: Record<string, {help: string; fix: string}> = {
  MARKER_LOST: {
    help: 'The marker of the dock was out of sight for too long on the way in. The mower stopped and ended the attempt.',
    fix: 'Clear the view between the mower and the dock.',
  },
  MARKER_NOT_SEEN: {
    help: 'The camera is running but does not see the marker of the dock. The mower does not dock by its position then.',
    fix: 'Clear and clean the marker; in the dark check that the dock has power and the marker light is on; check that the dock stands where it was recorded.',
  },
  MARKER_UNAVAILABLE: {
    help: 'The dock camera cannot measure the marker right now.',
    fix: 'Check the camera and its setup; the detail names the cause.',
  },
  MARKER_MISMATCH: {
    help: 'The marker is not where the dock was recorded in the map. The mower then docks neither by camera nor by its position.',
    fix: "Record the dock again, with an exact position (RTK fixed). If that doesn't help, check the calibration of the camera.",
  },
};
// a try that couldn't start where the mower stands (cause at DOCKING_RETRY and DOCKING_FAILED), the catalog's texts: a
// docking test, its name a variant of dock_failed where no message names what's wrong, and the way home without room
// to set off (with approach_failed)
export const DOCK_TEST_CAUSES: Record<string, {help: string; fix: string}> = {
  TEST_START: {
    help: 'The mower does not stand right in front of the dock for the docking test; the message names the reason. This is no fault of the hardware.',
    fix: 'Place the mower closer, straight and centered in front of the dock and start the test again.',
  },
  OUTSIDE: {
    help: 'At the start of the way to the dock the mower stood too close to an obstacle or the edge.',
    fix: 'Push the mower a little way onto open lawn.',
  },
};
export const DOCK_DETAILS: Record<string, {name: string; help?: string; fix?: string}> = {
  BLADE_RUNNING: {
    name: 'Blade running',
    help: 'This camera shows no picture while the blade runs.',
    fix: 'Wait until the blade has stopped.',
  },
  BLURRED: {name: 'The image is blurred', fix: 'Clean the lens.'},
  CELLULAR: {
    name: 'Live view over Wi-Fi only',
    help: 'The mower is connected over mobile data. The live view is off to save data.',
    fix: 'Wait until the mower is back on Wi-Fi, or turn on the live view in Settings › Mower › Mobile data.',
  },
  DRIVER_MISSING: {
    name: 'Mower not reporting',
    help: "The camera doesn't know the state of the mower and so shows no picture.",
    fix: 'Wait a moment. If it stays so, restart MowBite OS.',
  },
  FIT_REJECTED: {name: 'The marker was found, but its position could not be measured reliably'},
  LOCKED_AFTER_CRASH: {
    name: 'Camera locked',
    help: 'The operating system of the mower crashed while this camera ran. It stays off until the lock on the mower is deleted.',
    fix: "Create a support package. Unlock it in the app only once it is clear the crash didn't come from the camera.",
  },
  MARKER_AMBIGUOUS: {name: 'More than one marker in the image', fix: 'Leave only one marker in view of the camera.'},
  MARKER_CLIPPED: {name: 'The marker touches the edge of the image'},
  NOT_SET_UP: {
    name: 'Camera not set up',
    help: 'Something this camera needs is missing on the mower, for example a model or the service for the live view.',
    fix: 'Set the camera up as the guide says.',
  },
  NO_MARKER: {name: 'No marker in the image'},
  NO_SIGNAL: {
    name: 'No picture',
    help: 'The camera gives no picture right now.',
    fix: 'Wait a moment. If it stays so, restart MowBite OS.',
  },
  SELF_TEST: {
    name: 'Self-test',
    help: 'The camera tests itself once after the start. That only works while the mower stands with the blade off.',
    fix: 'Wait until the test is done.',
  },
  TOO_BRIGHT: {name: 'The image is too bright', fix: 'Avoid glare, such as a low sun or a lamp behind the dock.'},
  TOO_DARK: {
    name: 'The image is too dark',
    fix: 'Check that the dock has power and the marker light is on; otherwise provide light at the dock.',
  },
  TOO_HOT: {name: 'Too hot', help: 'The computer of the mower is too hot, so the camera pauses.', fix: 'Wait until it has cooled down.'},
};

// put round the finished reason, by the start of its name (the longest that fits, at most one)
export const WRAPPERS: Record<string, {unless?: Cond; when?: Cond; en: string}> = {
};

// the emergency stop's reasons, one bit each of 32 (EmergencyReason in open_mower_ros services/emergency_service.json),
// MowBite OS's own from bit 13 on (HardwareStatus.msg). one gets its name here once a node sets it, a bit without one is
// said as "bit N" next to the others, never left out (fallback.emergency_bit)
export const EMERGENCY_BITS: (string | null)[] = [
  'LATCH',
  'TIMEOUT_INPUTS',
  'STOP',
  'LIFT',
  'LIFT_MULTIPLE',
  'COLLISION',
  'TIMEOUT_HIGH_LEVEL',
  'HIGH_LEVEL',
  'SERVICE_NOT_READY',
  'COLLISION_MULTIPLE',
  'MOWER_RPM_TIMEOUT',
  'MOWER_RPM_LIMIT',
  'FIRMWARE_INCOMPATIBLE',
  'TILT',
  'FENCE',
  'STUCK',
  'IMU_TIMEOUT',
  'MOWER_NOT_STOPPED',
  'WHEEL_RUNAWAY',
  'FOREIGN_HOST',
  'DRIVER_STALL',
  'UNEXPECTED_RESTART',
  'INPUTS_LEARNING',
  'BOARD_NOT_HEARD',
  'REMOTE_STOP',
];

// what the firmware means by them (fw-openmower-v2): a single lift sensor or bumper, or two and more at once. one not
// here comes readable
export const EMERGENCY_TEXT: Record<string, string> = {
  STOP: 'stop button',
  LIFT: 'lifted',
  LIFT_MULTIPLE: 'lifted (several sensors)',
  COLLISION: 'bumper',
  COLLISION_MULTIPLE: 'bumper (several at once)',
  TIMEOUT_INPUTS: 'sensors not answering',
  TIMEOUT_HIGH_LEVEL: "no contact with the mower's software",
  HIGH_LEVEL: "triggered by the mower's software",
  SERVICE_NOT_READY: 'firmware still starting',
  MOWER_RPM_TIMEOUT: "mow motor didn't reach its speed",
  MOWER_RPM_LIMIT: 'mow motor outside its speed limits',
  FIRMWARE_INCOMPATIBLE: "firmware doesn't fit the mower's software",
  // MowBite OS's own bits. UNKNOWN is what its log line says for a bit it has no name for
  TILT: 'tilted too far',
  FENCE: 'outside the area it may drive in',
  STUCK: "wheels turning, but it doesn't move",
  IMU_TIMEOUT: 'no data from the IMU',
  MOWER_NOT_STOPPED: "blade didn't stop",
  WHEEL_RUNAWAY: 'wheel turning against the command',
  FOREIGN_HOST: 'another computer is talking to the board',
  DRIVER_STALL: 'hardware driver hung',
  UNEXPECTED_RESTART: 'unexpected restart',
  INPUTS_LEARNING: 'assigning its inputs',
  BOARD_NOT_HEARD: 'board not answering',
  REMOTE_STOP: 'stopped over the network',
  UNKNOWN: 'unknown reason',
};
// what set it off, for the reasons someone or something at the mower did
export const SET_OFF_AT: Record<string, 'stop' | 'lift' | 'bumper'> = {STOP: 'stop', LIFT: 'lift', LIFT_MULTIPLE: 'lift', COLLISION: 'bumper', COLLISION_MULTIPLE: 'bumper'};
// LATCH only holds it until it's reset, and of two that say the same the more telling one
export const EMERGENCY_HIDE = ['LATCH'];
export const EMERGENCY_HIDE_WITH: Record<string, string> = {LIFT: 'LIFT_MULTIPLE', COLLISION: 'COLLISION_MULTIPLE', HIGH_LEVEL: 'MOWER_RPM_TIMEOUT'};

export const FALLBACK = {
  // a name not in the list: the mower's english text, else the name itself readable (lower case, spaces)
  unknown: 'message',
  else: 'name_readable',
  join: '{head}: {reason}',
  emergency_code: 'Emergency stop (code {n})',
  // a bit set without a name in emergency_bits, said with the others: "bumper, bit 21"
  emergency_bit: 'bit {n}',
} as const;

// an event, read field by field
type Fields = object;
const at = (e: Fields, k: string) => (e as Record<string, unknown>)[k];
const present = (v: unknown) => v !== undefined && v !== null && v !== '';
function holds(c: Cond, e: Fields): boolean {
  return Object.entries(c).every(([k, want]) =>
    typeof want === 'object' && want !== null ? present(at(e, k)) === want.present : at(e, k) === want,
  );
}
export const fits = (v: {when?: Cond; unless?: Cond}, e: Fields) => (!v.when || holds(v.when, e)) && (!v.unless || !holds(v.unless, e));
export const pick = <T extends {when?: Cond; unless?: Cond}>(list: readonly T[] | undefined, e: Fields): T | undefined =>
  list?.find((v) => fits(v, e));

// the fields put in: {field} as it is, {field:n} with n decimals the way the language writes them, ? when it's missing
export function fill(text: string, e: Fields): string {
  return text.replace(/\{(\w+)(?::(\d))?\}/g, (_, k: string, n?: string) => {
    const v = at(e, k);
    if (n !== undefined) return typeof v === 'number' && Number.isFinite(v) ? fmt(v, Number(n)) : '?';
    if (Array.isArray(v)) return v.join(', ');
    return v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v)) ? '?' : String(v);
  });
}

// src/lib/reasons.json: the same as data for MowBite for Home Assistant, german where de.ts has it
export function reasonsFile() {
  const both = <T extends {en: string}>(v: T) => (de[v.en] ? {...v, de: de[v.en]} : v);
  const texts = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).map(([k, en]) => [k, both({en})]));
  return {
    schema: SCHEMA,
    // who makes this file and from what
    owner: 'mowbite-app',
    source: 'src/lib/reasonTexts.ts',
    langs: ['en', 'de'],
    events: Object.fromEntries(
      Object.entries(EVENTS).map(([k, t]) => [k, {...t, ...(t.join ? {join: both({en: t.join})} : {}), variants: t.variants.map(both)}]),
    ),
    reasons: Object.fromEntries(Object.entries(REASONS).map(([k, list]) => [k, list.map(both)])),
    wrappers: Object.fromEntries(Object.entries(WRAPPERS).map(([k, w]) => [k, both(w)])),
    not_driven: texts(NOT_DRIVEN),
    emergency_bits: Object.fromEntries(EMERGENCY_BITS.flatMap((b, i) => (b ? [[String(i), b]] : []))),
    emergency_text: texts(EMERGENCY_TEXT),
    emergency_hide: EMERGENCY_HIDE,
    emergency_hide_with: EMERGENCY_HIDE_WITH,
    fallback: {
      unknown: FALLBACK.unknown,
      else: FALLBACK.else,
      join: both({en: FALLBACK.join}),
      emergency_code: both({en: FALLBACK.emergency_code}),
      emergency_bit: both({en: FALLBACK.emergency_bit}),
    },
  };
}
