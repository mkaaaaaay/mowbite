#!/bin/sh
# starts mowing at the times from the schedule page (/data/schedule.txt, written by schedule.cgi).
# a plan can name the areas to mow, the others get skipped when the mower gets to them.
# it only starts an idle mower without emergency, optionally not when its rain sensor is wet, rain
# is forecast or it's too cold, and waits up to two hours for the battery. not in the dark (sun times of the day at the garden,
# 6 pm to 6 am without a position) unless the plan says so. a run it started goes home at the plan's end time,
# and at sunset if the plan wants that. a plan can drop an interrupted job first so it begins with the first area,
# and it can be paused for some days, for all areas or some. a plan can have its own mowing direction (angle=<deg>),
# set on the mower before the start. no start while the MowBite Updater restarts OpenMower (its hold, retained), and it
# tells the updater when it may start next and the app whether that start would go now. a plan's start whose undocking
# fails is started again while the mower is still in the dock, twice at most. starts by hand are logged too, and with a
# time set for them (handstop HH:MM) one before it goes home then. what happened goes to /data/schedule.log for the
# page, a start that didn't go to notify.sh too. on MowBite OS, which has a schedule of its own, it rests with its
# leftovers and the starts by hand: no start, nothing told
. /broker.sh
. /openmower.sh
F=/data/schedule.txt
LOG=/data/schedule.log
# the mower's mowing direction before a start turned it, for the starts without their own
NORMAL=/data/angle.normal
WAIT=7200
# between a failed undocking and the next start of the plan, seconds, and the starts of a plan in all
RETRY=${RETRY_WAIT:-180}
TRIES=3

# one line at a time, the runs in the background log too
log() {
  (
    flock 9
    echo "$(date +%s) $*" >> "$LOG"
    tail -n 100 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
  ) 9> /tmp/schedule.lock
  # a start that didn't go is a push message, what's told notify.awk decides
  /notify.sh schedule "$@" > /dev/null 2>&1 &
}
# a plain value from compact or spaced out json, e.g. field "$state" current_state
field() { printf '%s' "$1" | grep -o "\"$2\" *: *[^,}]*" | head -n1 | sed 's/^[^:]*: *//' | tr -d '" '; }
conf() { sed -n "s/^$1 //p" "$F" | head -n1; }
# the robot state as the mower sends it next (several times a second), waiting $1 seconds (10) at most
robot_state() { mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_ROBOT_STATE" -C 1 -W "${1:-10}" 2>/dev/null; }
# the next event, waiting $1 seconds at most
next_event() { mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_EVENTS" -C 1 -W "$1" 2>/dev/null; }
# whether the action $2 is enabled in the list $1 (actions/json)
action_enabled() {
  printf '%s' "$1" | tr -d ' \n' | tr '}' '\n' | grep "\"$2\"" | grep -q -e '"enabled":1' -e '"enabled":true'
}
# how full the battery is in %: battery.awk's while it's fresh, else OpenMower's from the robot state $1. at Done it
# counts as full, in the dock it goes down until the charger tops it up
battery() {
  lvl=$(cat /dev/shm/battery.level 2>/dev/null)
  case "$lvl" in
    [0-9]*' '[0-9]*' full') [ "$(($(date +%s) - ${lvl%% *}))" -le 120 ] && { echo 100; return; } ;;
    [0-9]*' '[0-9]*' '[a-z]*) [ "$(($(date +%s) - ${lvl%% *}))" -le 120 ] && { echo "$lvl" | cut -d' ' -f2; return; } ;;
  esac
  field "$1" battery_percentage | awk '{printf "%d", $1 * 100}'
}
# the clock set by time sync: the kernel says so once timesyncd or chrony set it (without a clock of its own the mower
# boots with the time it was switched off at). the kernel takes it back after about 9 hours without a sync, so a clock
# that was synced since the boot, at most 3 days ago, still counts (/tmp/clock.synced: boot id and time of the last
# good look), and a line in the log says once that it isn't synced
CLOCK_SYNCED=/tmp/clock.synced
clock_ok() {
  _boot=$(cat /proc/sys/kernel/random/boot_id 2>/dev/null)
  if adjtimex 2>/dev/null | grep -q 'return value: [0-4] '; then
    echo "$_boot $(date +%s)" > "$CLOCK_SYNCED" 2>/dev/null
    rm -f /tmp/clock.warned
    return 0
  fi
  _b="" _t=""
  [ -r "$CLOCK_SYNCED" ] && read -r _b _t < "$CLOCK_SYNCED"
  [ -n "$_t" ] && [ "$_b" = "$_boot" ] && [ $(($(date +%s) - _t)) -le 259200 ] || return 1
  [ -f /tmp/clock.warned ] || { : > /tmp/clock.warned; log clock_unsynced; }
  return 0
}
# on the charge contacts: their voltage like OpenMower's idle takes for docked
docked() {
  v=$(mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_CHARGE_VOLTAGE" -C 1 -W 10 2>/dev/null)
  awk -v v="$v" -v min="$DOCKED_VOLTAGE" 'BEGIN { exit !(v != "" && v + 0 > min) }'
}
# the areas of the map the mower has now (retained), nothing when it didn't come
map_now() { mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_MAP" -C 1 -W 5 2>/dev/null | map_areas; }
# the areas of a map/json, one "id":"...","properties":{...} a line. objects in the properties (an area's planner
# settings) become null, so the properties end at their own brace. braces in strings (a name) are put aside meanwhile
map_areas() {
  tr -d ' \n' | awk 'BEGIN { FS = OFS = "\"" } {
    s = 0
    for (i = 2; i <= NF; i++) {
      # (a quote after an odd number of backslashes is part of the string)
      if (!s || !match($(i - 1), /\\+$/) || RLENGTH % 2 == 0) s = !s
      if (s && $i ~ /[{}]/) { gsub(/[{]/, "\001", $i); gsub(/[}]/, "\002", $i) }
    }
    print
  }' | sed -e 's/"properties":[{]/"properties":(/g' -e ':a' -e 's/\("[^"]*":\)[{][^{}]*[}]/\1null/g' -e 'ta' \
    -e 's/"properties":(/"properties":{/g' | grep -o '"id":"[^"]*","properties":{[^}]*}' | tr '\001\002' '{}'
}

# the pause of the day $1 (YYYY-MM-DD) as the file has it now: all, a list of area ids or nothing
paused_on() { awk -v day="$1" '$1 == "pause" && day <= $2 { print $3; exit }' "$F" 2>/dev/null; }
paused_today() { paused_on "$(TZ="$tz" date +%F)"; }

# the run going on is the one begun at $1 (run.state): the next plan or a start by hand begin another
run_is() { read -r _b _ 2>/dev/null < "$RUN" && [ "$_b" = "$1" ]; }

# the areas as the mower gets to them and the job's end. OpenMower before 1.3.0 sends no events (its version doesn't
# name them): there from its state, the area by its number among the mowing areas. a lower one than before is a new job
area_events() {
  if mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_VERSION" -C 1 -W 5 2>/dev/null | grep -q '"events"'; then
    timeout "$SKIP_FOR" mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_EVENTS"
    return
  fi
  timeout "$SKIP_FOR" mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_ROBOT_STATE" | awk '
    BEGIN { was = last = -1 }
    {
      n = -1
      if (/"current_state": *"(MOWING|PAUSED)"/ && match($0, /"current_area": *[0-9]+/)) {
        n = substr($0, RSTART, RLENGTH)
        sub(/.*: */, "", n)
        n += 0
      }
      if (n == was) next
      was = n
      if (n < 0) next
      print n < last ? "{\"type\":\"JOB_RESET\"}" : "{\"type\":\"AREA\",\"area_index\":" n "}"
      fflush()
      last = n
    }'
}

# during a run this script started ($2: when it began): skip every area the plan doesn't pick ($1: all or a list) and the
# ones paused for today (read again at every area, a pause set while it runs counts too), until the job is done (also
# across breaks for charging and a restart of OpenMower) or another run begins. a run sent home at its end time keeps
# its job open, without stopping then this would go on skipping the areas of the next plan or of a start by hand
SKIP_FOR=${SKIP_FOR:-86400}
skip_others() {
  area_events | while read -r e; do
    run_is "$2" || break
    type=$(field "$e" type)
    case "$type" in
      # not on DOCKED: a run that docks to charge carries on afterwards, and it's still this run
      JOB_COMPLETE | JOB_RESET)
        run_done "$2"
        break
        ;;
      AREA)
        a=$(field "$e" area_id)
        p=$(paused_today)
        # the map as the mower has it now (retained), only its areas are skipped. a job resumed from
        # before a map change can name an area that isn't in it any more, that one is left alone.
        # inactive ones too (and ones it doesn't mow), the mower passes them by itself, and a skip
        # sent while it does would hit the next area instead
        areas=$(map_now)
        [ -n "$areas" ] || areas=$(map_now)
        i=$(field "$e" area_index)
        [ -z "$i" ] || a=$(printf '%s\n' "$areas" | grep '"type":"mow"' | sed -n "$((i + 1))s/^\"id\":\"\([^\"]*\)\".*/\1/p")
        props=$(printf '%s\n' "$areas" | grep "^\"id\":\"$a\"," | head -n1)
        # skipped when the plan doesn't pick it (all or a list) or it's paused for today
        keep=1
        case ",$1," in ,all, | *",$a,"*) ;; *) keep=0 ;; esac
        case ",$p," in ,all, | *",$a,"*) keep=0 ;; esac
        [ "$keep" = 1 ] && continue
        if [ -z "$areas" ]; then
          # (no map to tell by: skipping is the safe side, the area was to be left out)
          mosquitto_pub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_ACTION" -m "$ACTION_SKIP_AREA"
          log map_unread "$a"
          continue
        fi
        if [ -z "$props" ]; then
          log unknown_area "$a"
          continue
        fi
        case "$props" in *'"active":false'* | *'"mowable":false'*) continue ;; esac
        mosquitto_pub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_ACTION" -m "$ACTION_SKIP_AREA"
        case ",$p," in ,all, | *",$a,"*) log paused_area "$a" ;; *) log skipped_area "$a" ;; esac
        ;;
    esac
  done
}

# today's sunrise and sunset at the garden as minutes after local midnight, the NOAA formulas like
# src/lib/sun.ts. nothing without a position or when the sun doesn't rise or set
sun_today() {
  # shellcheck disable=SC2046
  set -- $(conf pos)
  # shellcheck disable=SC2086
  [ -n "$2" ] || set -- $where
  [ -n "$2" ] || return 1
  noon=$(date -u -d "$(TZ="$tz" date +%F) 12:00:00" +%s 2>/dev/null) || return 1
  awk -v lat="$1" -v lon="$2" -v noon="$noon" -v off="$(TZ="$tz" date +%z)" '
    function rad(d) { return d * 3.14159265358979 / 180 }
    function deg(r) { return r * 180 / 3.14159265358979 }
    function clock(m) { m = int(m + 0.5) % 1440; return m < 0 ? m + 1440 : m }
    BEGIN {
      t = (noon / 86400 + 2440587.5 - 2451545) / 36525
      L = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360
      M = 357.52911 + t * (35999.05029 - 0.0001537 * t)
      e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t)
      C = sin(rad(M)) * (1.914602 - t * (0.004817 + 0.000014 * t)) + sin(rad(2 * M)) * (0.019993 - 0.000101 * t) + sin(rad(3 * M)) * 0.000289
      om = 125.04 - 1934.136 * t
      lam = L + C - 0.00569 - 0.00478 * sin(rad(om))
      eps = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * cos(rad(om))
      x = sin(rad(eps)) * sin(rad(lam)); decl = deg(atan2(x, sqrt(1 - x * x)))
      y = (sin(rad(eps / 2)) / cos(rad(eps / 2))) ^ 2
      eq = 4 * deg(y * sin(2 * rad(L)) - 2 * e * sin(rad(M)) + 4 * e * y * sin(rad(M)) * cos(2 * rad(L)) - 0.5 * y * y * sin(4 * rad(L)) - 1.25 * e * e * sin(2 * rad(M)))
      c = (cos(rad(90.833)) - sin(rad(lat)) * sin(rad(decl))) / (cos(rad(lat)) * cos(rad(decl)))
      if (c < -1 || c > 1) exit 1
      ha = deg(atan2(sqrt(1 - c * c), c))
      o = (substr(off, 1, 1) == "-" ? -1 : 1) * (substr(off, 2, 2) * 60 + substr(off, 4, 2))
      n = 720 - 4 * lon - eq + o
      print clock(n - 4 * ha), clock(n + 4 * ha)
    }'
}

# minutes after local midnight, now
minutes() { TZ="$tz" date +%H:%M | awk -F: '{ print $1 * 60 + $2 }'; }

# dark at this minute of the day: between sunset and sunrise, or 6 pm to 6 am without the sun times. a sunset after
# midnight comes before sunrise by the clock, then it's dark only between the two
is_dark() {
  # shellcheck disable=SC2046
  set -- "$1" $(sun_today) 360 1080
  if [ "$3" -le "$2" ]; then [ "$1" -ge "$3" ] && [ "$1" -lt "$2" ]; else [ "$1" -ge "$3" ] || [ "$1" -lt "$2" ]; fi
}

# HH:MM ($2) on the day $1 (YYYY-MM-DD) in the schedule's time zone as a unix time, a switch of summer time counted
local_time() { TZ="$tz" date -d "$1 $2" +%s; }

# the time a run started now has to be home by, as a unix time: the plan's end time (next one coming
# up, or $4 when it's known already), or the first sunset after the start when that comes earlier and the plan
# wants it or doesn't allow mowing in the dark. empty when neither
stop_time() {
  now=$(date +%s)
  midnight=$((now - $(minutes) * 60 - $(date +%S | sed 's/^0//')))
  stop=""
  if [ -n "$4" ]; then
    stop=$4
    why=end
  elif [ "$1" != - ]; then
    # by date and clock, a switch of summer time before it counts (tomorrow: the date 36 hours after midnight)
    stop=$(local_time "$(TZ="$tz" date +%F)" "$1")
    [ "$stop" -gt "$now" ] || stop=$(local_time "$(TZ="$tz" date -d "@$((midnight + 129600))" +%F)" "$1")
    why=end
  fi
  if [ "$2" = 1 ] || [ "$3" != 1 ]; then
    # shellcheck disable=SC2046
    set -- $(sun_today) 360 1080
    # (sun_today counts by the clock as it is now, like midnight: right also on the day of a switch)
    dusk=$((midnight + $2 * 60))
    # a sunset after midnight (by the clock before sunrise) that's past: the next one is tomorrow's
    [ "$dusk" -gt "$now" ] || [ "$2" -gt "$1" ] || dusk=$((dusk + 86400))
    if [ "$dusk" -gt "$now" ] && { [ -z "$stop" ] || [ "$dusk" -lt "$stop" ]; }; then
      stop=$dusk
      why=dark
    fi
  fi
  [ -n "$stop" ] && echo "$stop $why"
}

# the stop time of the run started at $1 isn't to come any more (carried out, or a start ended the run)
stop_done() { rm -f "$DUE.$1"; }
# the job of the run started at $1 is done or dropped: the run is over, its line kept for the leftovers after it
run_done() {
  if run_is "$1"; then
    cp "$RUN" "$LAST" 2>/dev/null
    rm -f "$RUN"
  fi
  stop_done "$1"
}

# a run this script started: send it home at the stop time, and set OpenMower's own pause like going home does in its
# semi-automatic mode (manual_pause_mowing, params.set): a job still open (charging at the stop time, or in automatic
# mode) doesn't carry on by itself once the battery is full. the next start, by hand or by schedule, takes the pause
# off again. an OpenMower without params.set: for 12 hours it's sent home again whenever it starts mowing, until
# someone starts it by hand or the job is done, also after a restart of the container. another run begun before the stop time ends it too (the next plan, or by
# hand after this one was sent home), with its own end, but not the plan's start again after a failed undocking. a
# restart of OpenMower in between doesn't
send_home_at() {
  echo "$1" > "$STOP"
  while run_is "$3" && [ "$(date +%s)" -lt "$1" ]; do
    # waits for a message until the stop time at most, so it goes home on time. a broker that isn't there
    # fails right away, then it waits a bit instead of trying over and over
    w=$(($1 - $(date +%s)))
    [ "$w" -gt 60 ] && w=60
    [ "$w" -lt 1 ] && w=1
    t=$(date +%s)
    e=$(next_event "$w") || { [ $(($(date +%s) - t)) -lt 1 ] && sleep 5; }
    case "$(field "$e" type)" in JOB_COMPLETE | JOB_RESET) run_done "$3"; return ;; esac
  done
  run_is "$3" || { stop_done "$3"; return; }
  logged=""
  s=$(robot_state)
  if [ "$(field "$s" current_state)" = MOWING ]; then
    mosquitto_pub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_ACTION" -m "$ACTION_HOME" && log "stopped_$2" && logged=1
  fi
  pause_set=""
  rpc_call "$RPC_SET_PARAMS" "{\"params\":{\"$PARAM_MANUAL_PAUSE\":true}}" 10 | grep -q '"result"' && pause_set=1
  # carried out only with the pause set: a container that ends before this does it after its restart, and without the
  # pause the watch below goes on after one
  if [ -n "$pause_set" ]; then
    stop_done "$3"
    [ -n "$logged" ] || log "stopped_$2"
    return
  fi
  while [ "$(date +%s)" -lt "$(($1 + 43200))" ] && run_is "$3"; do
    s=$(robot_state)
    if [ "$(field "$s" current_state)" = MOWING ]; then
      mosquitto_pub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_ACTION" -m "$ACTION_HOME" &&
        log "$([ -z "$logged" ] && echo "stopped_$2" || echo stopped_again)"
      logged=1
    fi
    m=$(next_event 30) || sleep 5
    case "$(field "$m" type)" in JOB_COMPLETE | JOB_RESET) run_done "$3"; return ;; esac
  done
  stop_done "$3"
}

# what happened to the start that's due, with its time from the plan (at=HH:MM): logged later than that, after the
# wait for the battery say
slog() { log "$@" "at=$dtime"; }

# the mower's answer to a start, listened for before it goes out: MowBite OS says why it turns one down right away
# (MOWING_REFUSED, its reason a fixed name), undocking from the dock ends with UNDOCKED or UNDOCKING_FAILED (path or
# gps, back in IDLE then). the first of them, within 10 minutes
ANSWER=/tmp/start.answer
refused() { grep -q MOWING_REFUSED "$ANSWER" 2>/dev/null; }

# the reason and the value it's about in the log: the battery, the position's accuracy or what it was busy with ($1: the
# start's time from the plan)
log_refused() {
  m=$(cat "$ANSWER" 2>/dev/null)
  why=$(field "$m" reason)
  case "$why" in '' | *[!A-Z0-9_]*) why="" ;; esac
  case "$why" in
    BATTERY_LOW) v=$(field "$m" battery_voltage) ;;
    POSITION_ACCURACY) v=$(field "$m" accuracy) ;;
    BUSY) v=$(field "$m" state) ;;
    *) v="" ;;
  esac
  # shellcheck disable=SC2086
  log start_refused $why $v ${1:+"at=$1"}
}

# the starts this script sends are marked right before they go out (the time), so the one listening on the actions
# tells them from a start by hand. fresh for 10 s, and as long as the start is on its way ($OWN.busy)
OWN=/tmp/start.own
own_start() {
  [ -f "$OWN.busy" ] && return 0
  t=$(cat "$OWN" 2>/dev/null)
  [ -n "$t" ] && [ $(($(date +%s) - t)) -le 10 ]
}
# false when the broker didn't take it, 2 when its mark couldn't be written (a full /tmp: the start would pass for one by
# hand, which ends the run). the listener goes once the answer is there
# what keeps a start from going as it goes out, the mower may have been taken out of the dock meanwhile (weather, the
# planner, the direction take a while): offline, emergency, busy <state> or undocked, nothing when it may go
not_ready() {
  _s=$(robot_state)
  if [ -z "$_s" ]; then echo offline
  elif [ "$(field "$_s" emergency)" != 0 ]; then echo emergency
  elif [ "$(field "$_s" current_state)" != IDLE ]; then echo "busy $(field "$_s" current_state)"
  elif ! docked; then echo undocked
  fi
}

send_start() {
  NOT_READY=$(not_ready)
  [ -z "$NOT_READY" ] || return 3
  date +%s > "$OWN" 2>/dev/null && [ -s "$OWN" ] || return 2
  : > "$OWN.busy" 2>/dev/null
  rm -f "$ANSWER" "$ANSWER.fifo"
  mkfifo "$ANSWER.fifo"
  timeout 600 mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_EVENTS" > "$ANSWER.fifo" 2>/dev/null &
  listener=$!
  { grep -m1 -e MOWING_REFUSED -e '"UNDOCKING_FAILED"' -e '"UNDOCKED"' < "$ANSWER.fifo" > "$ANSWER"; kill "$listener" 2>/dev/null; } &
  sleep 1
  date +%s > "$OWN" 2>/dev/null && [ -s "$OWN" ] || { rm -f "$OWN.busy"; return 2; }
  mosquitto_pub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_ACTION" -m "$ACTION_START_MOWING"
  r=$?
  date +%s > "$OWN" 2>/dev/null
  rm -f "$OWN.busy"
  return $r
}

# why a start didn't go out ($1: what send_start returned), in the log
start_skipped() {
  case $1 in
  2) slog start_failed storage ;;
  3) case $NOT_READY in undocked) slog skip_not_docked ;; busy*) slog skip_busy "${NOT_READY#busy }" ;; *) slog "skip_$NOT_READY" ;; esac ;;
  *) slog skip_offline ;;
  esac
}

# why a plan's start isn't tried again after a failed undocking ($1: when its run began, $2: 1 when it may start in the
# dark), false when it is: someone started it meanwhile (another run then), the schedule switched off, the run's stop
# time come, its start time taken out or moved, its plan changed since ($planned: as it started), the mower not there, in
# an emergency, not idle, off the charge contacts (out of the dock), the updater about to restart OpenMower, or what keeps
# a first start from going: the clock, a pause, none of its areas left, rain, the dark, the battery, the weather
no_retry() {
  run_is "$1" || { echo started; return; }
  [ "$(conf enabled)" = 1 ] || { echo off; return; }
  p=$(plan_at "$dday" "$dtime")
  [ -n "$p" ] || { echo gone; return; }
  [ "$p" = "$planned" ] || { echo changed; return; }
  stop=$(cut -d' ' -f2 "$RUN" 2>/dev/null)
  case "$stop" in '' | -) ;; *) [ "$(date +%s)" -lt "$stop" ] || { echo end; return; } ;; esac
  s=$(robot_state)
  [ -n "$s" ] || { echo offline; return; }
  [ "$(field "$s" emergency)" = 0 ] || { echo emergency; return; }
  [ "$(field "$s" current_state)" = IDLE ] || { echo busy; return; }
  docked || { echo undocked; return; }
  held && { echo hold; return; }
  clock_ok || { echo clock; return; }
  p=$(paused_today)
  [ "$p" = all ] && { echo paused; return; }
  w=$(area_why "$areas" "$p")
  [ -n "$w" ] && { echo "$w"; return; }
  [ "$(conf skiprain)" = 1 ] && [ "$(field "$s" rain_detected)" != 0 ] && { echo rain; return; }
  [ "$2" != 1 ] && is_dark "$(minutes)" && { echo dark; return; }
  bat=$(battery "$s")
  [ "${bat:-0}" -lt "$(conf minbattery)" ] 2>/dev/null && { echo "battery $bat"; return; }
  w=$(weather_skip log)
  [ -n "$w" ] && { echo "$w"; return; }
  return 1
}

# a start that went out only says the broker took it ($1: its time from the plan, none for the leftovers'; $2: when the
# plan's run began; $3: which start of it this is). the mower answers by leaving IDLE, when it doesn't within a minute
# that's logged, the page would say started otherwise. from the dock it undocks first (send_start's answer, a quick
# one is over before the state is looked at). after a failed undocking a plan's start goes out again RETRY seconds
# later, up to TRIES starts, the leftovers' doesn't ($4: 1 when it may start in the dark). a restart of the container
# while it waits drops that start
check_started() {
  at=$1
  t=$(($(date +%s) + 60))
  st=""
  while [ "$(date +%s)" -lt "$t" ] && [ ! -s "$ANSWER" ]; do
    st=$(field "$(robot_state)" current_state)
    case "$st" in '' | IDLE) sleep 2 ;; *) break ;; esac
  done
  if [ ! -s "$ANSWER" ]; then
    case "$st" in
      '' | IDLE) log start_failed ${at:+"at=$at"}; return ;;
      UNDOCKING) ;;
      *) return ;;
    esac
    # until it's out, gave up or was stopped (idle without UNDOCKING_FAILED, which comes right before IDLE)
    t=$(($(date +%s) + 600))
    while [ ! -s "$ANSWER" ] && [ "$(date +%s)" -lt "$t" ]; do
      case "$(field "$(robot_state)" current_state)" in
        UNDOCKING) sleep 2 ;;
        IDLE) sleep 3; break ;;
        *) return ;;
      esac
    done
  fi
  refused && { log_refused "$at"; return; }
  m=$(cat "$ANSWER" 2>/dev/null)
  [ "$(field "$m" type)" = UNDOCKING_FAILED ] || return
  why=$(field "$m" reason)
  case "$why" in '' | *[!a-z_]*) why=unknown ;; esac
  n=${3:-1}
  if [ -z "$at" ] || [ "$n" -ge "$TRIES" ]; then
    log start_failed undock "$why" ${at:+"at=$at"}
    return
  fi
  # (in minutes for the page)
  log undock_failed "$why" $(((RETRY + 59) / 60)) "at=$at"
  sleep "$RETRY"
  if no=$(no_retry "$2" "$4"); then
    # shellcheck disable=SC2086
    log retry_skip $no "at=$at"
  elif send_start; then
    log start_retry $((n + 1)) "$TRIES" "at=$at"
    check_started "$at" "$2" $((n + 1)) "$4"
  else
    case $? in
    2) log retry_skip storage "at=$at" ;;
    3) log retry_skip "${NOT_READY%% *}" "at=$at" ;;
    *) log retry_skip offline "at=$at" ;;
    esac
  fi
}

# does the run have an area left: mowed ones in the map (retained) the plan picks ($1: all or a list) and
# that aren't paused ($2). when the map can't be read it's left to the run
area_left() {
  m=$(mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_MAP" -C 1 -W 5 2>/dev/null | tr -d ' \n')
  [ -n "$m" ] || return 0
  printf '%s' "$m" | map_areas | grep '"type":"mow"' |
    grep -v '"active":false' | grep -v '"mowable":false' | sed 's/^"id":"\([^"]*\)".*/\1/' | {
    while read -r a; do
      case ",$1," in ,all, | *",$a,"*) ;; *) continue ;; esac
      case ",$2," in *",$a,"*) continue ;; esac
      exit 0
    done
    exit 1
  }
}

# why the run ($1, $2 as above) has none left: paused, or no_area. nothing when it has one
area_why() {
  if [ "$1" = all ] && [ -z "$2" ] || area_left "$1" "$2"; then return 0; fi
  if [ -n "$2" ] && area_left "$1" ""; then echo paused; else echo no_area; fi
}

# rain right now or in the next hour(s) at the garden (open-meteo, position rounded to ~1 km). 2 when it can't be told
# (no answer or no position)
rain_forecast() {
  # shellcheck disable=SC2046
  set -- $(conf pos)
  [ -n "$2" ] || return 2
  hours=$(conf forecasthours)
  case "$hours" in 1 | 2 | 3) ;; *) hours=1 ;; esac
  # quarter hours from now on, 4 per hour
  w=$(wget -q -T 15 -O- "https://api.open-meteo.com/v1/forecast?latitude=$1&longitude=$2&current=precipitation&minutely_15=precipitation&forecast_minutely_15=$((hours * 4))" 2>/dev/null)
  [ -n "$w" ] || return 2
  cur=$(printf '%s' "$w" | grep -o '"current":{[^}]*}' | grep -o '"precipitation":[0-9.]*' | cut -d: -f2)
  soon=$(printf '%s' "$w" | grep -o '"minutely_15":{.*' | grep -o '"precipitation":\[[^]]*\]' | sed 's/.*\[//; s/\].*//')
  # raining now, or at least 0.2 mm in one of the coming hours
  echo "${cur:-0} ${soon}" | awk -v per=4 '{ if ($1 >= 0.05) r = 1; n = split($2, q, ","); for (i = 1; i <= n; i++) { h[int((i - 1) / per)] += q[i] } for (k in h) if (h[k] >= 0.2) r = 1 } END { exit !r }'
}

# colder at the garden right now than mintemp (open-meteo, like the rain): says the temperature. 2 when it can't be told
too_cold() {
  # shellcheck disable=SC2046
  set -- $(conf pos)
  [ -n "$2" ] || return 2
  w=$(wget -q -T 15 -O- "https://api.open-meteo.com/v1/forecast?latitude=$1&longitude=$2&current=temperature_2m" 2>/dev/null)
  temp=$(printf '%s' "$w" | grep -o '"current":{[^}]*}' | grep -o '"temperature_2m":-\{0,1\}[0-9.]*' | cut -d: -f2)
  [ -n "$temp" ] || return 2
  min=$(conf mintemp)
  awk -v t="$temp" -v m="${min:-5}" 'BEGIN { exit !(t < m) }' && echo "$temp"
}

# the weather a start waits for when the schedule asks: why it doesn't go (forecast, or cold and the temperature),
# nothing when it may. weather that couldn't be told is logged by $1 (log or slog) and the start goes without it
weather_skip() {
  if [ "$(conf skipforecast)" = 1 ]; then
    rain_forecast
    case $? in 0) echo forecast; return ;; 2) $1 weather_unknown forecast ;; esac
  fi
  if [ "$(conf skipcold)" = 1 ]; then
    cold=$(too_cold)
    case $? in 0) echo "cold $cold"; return ;; 2) $1 weather_unknown cold ;; esac
  fi
}

# a json-rpc call over mqtt ($1 method, $2 params as json, $3 seconds to wait): the answer as one line, nothing without
# one
rpc_call() { mower_rpc "$host" "$1" "$2" "$3" | tr -d '\n'; }

# whether the MowBite Updater holds the starts right now (it's about to restart OpenMower): its hold's end is still to
# come and at most 30 minutes away, a later one is none of its own. its hold ends by itself when the updater stops
held() {
  [ -n "$host" ] || return 1
  hold=$(mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_HOLD" -C 1 -W 2 2>/dev/null |
    grep -o '"until": *[0-9]*' | grep -o '[0-9]*$')
  [ -n "$hold" ] && [ "$hold" -gt "$(date +%s)" ] && [ "$hold" -le "$(($(date +%s) + 1800))" ]
}

# the next start of the schedule from now as "<unix time> <day 1-7> <HH:MM>", by day and time only (a start in this
# minute is the one after it): the rest is only known when it's due
next_start() {
  # shellcheck disable=SC2046
  set -- $(TZ="$tz" date '+%u %H %M %S %s')
  awk -v now="$((($1 - 1) * 1440 + ${2#0} * 60 + ${3#0}))" -v at="$(($5 - ${4#0}))" '$1 == "plan" {
    split($3, hm, ":"); n = split($2, d, ",")
    for (i = 1; i <= n; i++) {
      m = ((d[i] - 1) * 1440 + hm[1] * 60 + hm[2] - now + 10080) % 10080
      if (m == 0) m = 10080
      if (best == "" || m < best) { best = m; bd = d[i]; bt = $3 }
    }
  } END { if (best != "") print at + best * 60, bd, bt }' "$F"
}
# when the schedule may start next, for the MowBite Updater (no OpenMower update in the 30 minutes before): a start
# waiting for the battery from when it was due until its wait is over, else the next start time. nothing without a
# schedule on. sent when it changed, and every 10 minutes for a broker started anew
told=""
told_at=0
tell_next() {
  if [ "$until" -gt 0 ]; then
    n="{\"from\":$due_at,\"to\":$until}"
  elif [ -f "$F" ] && [ "$(conf enabled)" = 1 ] && t=$(next_start) && [ -n "$t" ]; then
    t=${t%% *}
    n="{\"from\":$t,\"to\":$t}"
  else
    n=""
  fi
  [ "$n" = "$told" ] && [ $(($(date +%s) - told_at)) -lt 600 ] && return
  host=$(find_broker)
  [ -n "$host" ] || return
  os_does "$host" schedule && return
  if [ -n "$n" ]; then
    mosquitto_pub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_SCHEDULE_NEXT" -r -m "$n" 2>/dev/null || return
  else
    mosquitto_pub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_SCHEDULE_NEXT" -r -n 2>/dev/null || return
  fi
  told=$n told_at=$(date +%s)
}

# why the start at $1 (unix time, day $2, HH:MM $3) wouldn't go as things are now, in the order a start checks it: the
# word its log would write, ok when it would go. the weather isn't asked
ready_for() {
  rp=$(plan_at "$2" "$3")
  [ -n "$rp" ] || { echo skip_gone; return; }
  # shellcheck disable=SC2086
  set -- "$1" $rp
  rpaused=$(paused_on "$(TZ="$tz" date -d "@$1" +%F)")
  [ "$rpaused" = all ] && { echo skip_paused; return; }
  host=$(find_broker)
  why=$([ -n "$host" ] && area_why "$2" "$rpaused")
  [ -n "$why" ] && { echo "skip_$why"; return; }
  rs=$([ -n "$host" ] && robot_state)
  if ! clock_ok; then echo skip_clock
  elif [ -z "$rs" ]; then echo skip_offline
  elif [ "$(field "$rs" emergency)" != 0 ]; then echo skip_emergency
  elif [ "$(field "$rs" current_state)" != IDLE ]; then echo skip_busy
  elif ! docked; then echo skip_not_docked
  elif [ "$(conf skiprain)" = 1 ] && [ "$(field "$rs" rain_detected)" != 0 ]; then echo skip_rain
  # the sun at the time of the plan, today's sun times
  elif [ "$4" != 1 ] && is_dark "$(TZ="$tz" date -d "@$1" +%H:%M | awk -F: '{ print $1 * 60 + $2 }')"; then echo skip_dark
  elif [ "$(battery "$rs")" -lt "$(conf minbattery)" ]; then echo waiting_battery
  elif held; then echo waiting_hold
  else echo ok
  fi
}

# whether the next start would go as things are now, retained for the app like MowBite OS's (schedule_ready of its
# contract): a start waiting says what for. nothing without a start to come. only shown, the start checks again; looked
# at once a minute, sent when it changed and every 10 minutes
readied=""
readied_at=0
ready_at=0
tell_ready() {
  [ $(($(date +%s) - ready_at)) -ge 60 ] || return
  ready_at=$(date +%s)
  if [ "$until" -gt 0 ]; then
    if [ -n "$hwaited" ]; then r=waiting_hold; elif [ -n "$waited" ]; then r=waiting_battery; else r=ok; fi
  elif [ -f "$F" ] && [ "$(conf enabled)" = 1 ] && t=$(next_start) && [ -n "$t" ]; then
    # shellcheck disable=SC2086
    r=$(ready_for $t)
  else
    r=""
  fi
  case "$r" in
    "") n="" ;;
    ok) n='{"ok":true,"reason":null}' ;;
    *) n="{\"ok\":false,\"reason\":\"$r\"}" ;;
  esac
  [ "$n" = "$readied" ] && [ $(($(date +%s) - readied_at)) -lt 600 ] && return
  host=$(find_broker)
  [ -n "$host" ] || return
  os_does "$host" schedule && return
  if [ -n "$n" ]; then
    mosquitto_pub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_SCHEDULE_READY" -r -m "$n" 2>/dev/null || return
  else
    mosquitto_pub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_SCHEDULE_READY" -r -n 2>/dev/null || return
  fi
  readied=$n readied_at=$(date +%s)
}

# the leftovers setting from the app's settings (settings.cgi): "leftovers":{"auto":true,"min":0.5}
leftovers_conf() { grep -o '"leftovers":{[^}]*}' /data/settings.json 2>/dev/null | head -n1; }

# after a finished mow ($1: its job id): what its real track left unmowed, by the MowBite Planner on the mower
# (planner.leftovers), and when that's at least the m² set, the planner is armed and the mower started again once
# it's back in the dock and its battery full again (the schedule's least battery when set, else 90 %, at most 6 hours
# later): it drives only the passes over the leftovers then. not in the dark, the rain or the cold, with an emergency
# stop, on a day paused, after the end time of the run or switched off meanwhile, like a start by schedule. it goes home
# at the run's end time or at sunset, whichever comes first. the run for the leftovers doesn't get looked at itself
leftovers_after() {
  c=$(leftovers_conf)
  [ "$(field "$c" auto)" = true ] || return
  os_does "$host" schedule && return
  min=$(field "$c" min)
  # a planner that sends the mower out for the leftovers itself (its setting leftovers_auto on): not twice
  printf '%s' "$(rpc_call "$RPC_PLANNER_SETTINGS" '{}' 20)" | grep -o '"leftovers_auto": *{[^}]*}' | grep -q '"value": *true' && return
  if [ -f "$LEFT" ]; then
    # the run that just finished was the one for the leftovers (a flag older than 6 h is a leftover itself)
    age=$(($(date +%s) - $(cat "$LEFT")))
    rm -f "$LEFT"
    [ "$age" -lt 21600 ] && return
  fi
  tz=$(conf tz)
  # without a schedule saved the time zone and the place come with the setting (the app adds them)
  [ -n "$tz" ] || tz=$(printf '%s' "$c" | grep -o '"tz":"[A-Za-z0-9<>+:,./-]*"' | cut -d'"' -f4)
  where=$(printf '%s' "$c" | grep -o '"pos":"-\{0,1\}[0-9.]* -\{0,1\}[0-9.]*"' | cut -d'"' -f4)
  # home first: the mower docks after the job, a start only works while it stands idle there
  t=$(($(date +%s) + 900))
  s=""
  while [ "$(date +%s)" -lt "$t" ]; do
    s=$(robot_state)
    [ "$(field "$s" current_state)" = IDLE ] && break
    sleep 10
  done
  if [ "$(field "$s" current_state)" != IDLE ]; then log leftovers_skip "$(field "$s" current_state)"; return; fi
  if [ "$(field "$s" emergency)" != 0 ]; then log leftovers_skip emergency; return; fi
  if [ "$(conf skiprain)" = 1 ] && [ "$(field "$s" rain_detected)" != 0 ]; then log leftovers_skip rain; return; fi
  if is_dark "$(minutes)"; then log leftovers_skip dark; return; fi
  # the areas of the run that ended (a run of the schedule's within the day), the others stay left out
  areas=all
  read -r lb _ lw la 2>/dev/null < "$LAST" && [ "$lw" != hand ] && [ $(($(date +%s) - ${lb:-0})) -lt 86400 ] && areas=${la:-all}
  r=$(rpc_call "$RPC_PLANNER_LEFTOVERS" "{\"job_id\":\"$1\"}" 240)
  if [ -z "$r" ] || printf '%s' "$r" | grep -q '"error"'; then log leftovers_failed; return; fi
  # m² left over all areas, from each area's stats.leftovers
  left=$(printf '%s' "$r" | grep -o '"leftovers": *{[^}]*}' | grep -o '"left_m2": *[0-9.eE+-]*' | cut -d: -f2 | awk '{ s += $1 } END { printf "%.2f", s }')
  if [ "$(echo "${left:-0} ${min:-0.5}" | awk '{ print ($1 >= $2 && $1 > 0) ? 1 : 0 }')" != 1 ]; then log leftovers_little "$left"; return; fi
  # a start by hand doesn't wait for the battery in OpenMower: waited for here, still in the dock and without anyone
  # starting it meanwhile
  need=$(conf minbattery)
  case "$need" in '' | 0 | *[!0-9]*) need=90 ;; esac
  t=$(($(date +%s) + 21600))
  waited=""
  while :; do
    s=$(robot_state)
    # (no answer, OpenMower restarting: waited on)
    if [ -n "$s" ] && [ "$(field "$s" current_state)" != IDLE ]; then log leftovers_skip "$(field "$s" current_state)"; return; fi
    bat=$(battery "$s")
    [ -n "$s" ] && [ "${bat:-0}" -ge "$need" ] && break
    if [ "$(date +%s)" -ge "$t" ]; then log leftovers_skip battery "$bat"; return; fi
    [ -n "$waited" ] || [ -z "$s" ] || { log leftovers_waiting_battery "$bat"; waited=1; }
    sleep 60
  done
  # what counts for a start by schedule, now that it would start
  [ "$(field "$(leftovers_conf)" auto)" = true ] || { log leftovers_skip off; return; }
  if [ "$(field "$s" emergency)" != 0 ]; then log leftovers_skip emergency; return; fi
  if ! docked; then log leftovers_skip undocked; return; fi
  if ! clock_ok; then log leftovers_skip clock; return; fi
  if [ "$(conf skiprain)" = 1 ] && [ "$(field "$s" rain_detected)" != 0 ]; then log leftovers_skip rain; return; fi
  if is_dark "$(minutes)"; then log leftovers_skip dark; return; fi
  stop=$(cat "$STOP" 2>/dev/null)
  if [ -n "$stop" ] && [ "$(date +%s)" -ge "$stop" ] && [ "$(($(date +%s) - stop))" -lt 43200 ]; then log leftovers_skip end; return; fi
  [ -n "$stop" ] && [ "$stop" -gt "$(date +%s)" ] || stop=
  # paused today: all, or every area of the run (when the map can't be read that's left to skip_others)
  p=$(paused_today)
  if [ "$p" = all ] || { [ -n "$p" ] && [ -n "$host" ] && ! area_left "$areas" "$p"; }; then
    log leftovers_skip paused
    return
  fi
  w=$(weather_skip log)
  # shellcheck disable=SC2086
  if [ -n "$w" ]; then log leftovers_skip $w; return; fi
  if held; then log leftovers_skip hold; return; fi
  r=$(rpc_call "$RPC_PLANNER_LEFTOVERS" "{\"job_id\":\"$1\",\"arm\":true}" 240)
  if [ "$(echo "$(field "$r" armed)" | awk '{ print ($1 > 0) ? 1 : 0 }')" != 1 ]; then log leftovers_failed; return; fi
  # (the updater's hold once more after the planner's answer, which may take minutes. what's armed runs out by itself)
  if held; then log leftovers_skip hold; return; fi
  # (the mower may have been sent out meanwhile: the line of that run isn't touched then)
  NOT_READY=$(not_ready)
  if [ -n "$NOT_READY" ]; then log leftovers_skip "${NOT_READY#busy }"; return; fi
  # home at the run's end time or at sunset, like a run of the schedule. kept before the start goes out
  began=$(date +%s)
  end=$(stop_time - 1 - "$stop")
  if ! { run_begin "$began" "${end% *}" "${end#* }" "$areas" && echo "$began" > "$LEFT"; } 2>/dev/null; then
    rm -f "$RUN" "$DUE.$began"
    log leftovers_skip storage
    return
  fi
  if send_start; then
    log leftovers_started "$left"
    check_started &
    # always: a pause set while it runs counts too
    skip_others "$areas" "$began" &
    worker $! "$began" skip
    # shellcheck disable=SC2086
    [ -n "$end" ] && { send_home_at $end "$began" & worker $! "$began" home; }
  else
    r=$?
    rm -f "$RUN" "$DUE.$began" "$LEFT"
    if [ $r = 2 ]; then log leftovers_skip storage; else log leftovers_failed; fi
  fi
}

# every finished mow (JOB_COMPLETE, with the job's id) gets its leftovers looked at, while that's switched on
leftovers_watch() {
  while :; do
    host=$(find_broker)
    if [ -n "$host" ] && [ "$(field "$(leftovers_conf)" auto)" = true ]; then
      timeout 86400 mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_EVENTS" | while read -r e; do
        [ "$(field "$e" type)" = JOB_COMPLETE ] || continue
        leftovers_after "$(field "$e" job_id)"
      done
    fi
    sleep 60
  done
}
LEFT=/tmp/leftovers.started
# the stop time of the run this script started last (send_home_at), for the leftovers after it
STOP=/tmp/run.stop
# kept over a restart of the container (an update while the mower charges in the middle of a run): the run this script
# started or a start by hand with a stop time ("<started> <stop>|- <why>|- <areas>", why hand), and a start waiting for
# the battery ("<until> <day> <HH:MM> <date> <end>|-"). both go when they're over. only the main loop and a start by
# hand write them, and run.due.<started> (empty): there while that run's stop time is to come
RUN=/data/run.state
WAITING=/data/run.wait
DUE=/data/run.due
# the line of the run that ended last, the leftovers after it keep its areas
LAST=/tmp/run.last

# a run begins ($1: when, $2: its stop time or nothing, $3: why, $4: its areas): kept for a restart of the container,
# with its stop time as still to come. false when that couldn't be written (a full /data), nothing kept then: written
# before the start goes out, which doesn't go without it
run_begin() {
  rm -f "$DUE".*
  l="$1 ${2:--} ${3:--} $4"
  if echo "$l" > "$RUN" 2>/dev/null && [ "$(cat "$RUN" 2>/dev/null)" = "$l" ] && { [ -z "$2" ] || : > "$DUE.$1"; } 2>/dev/null; then
    return 0
  fi
  rm -f "$RUN" "$DUE.$1"
  return 1
}

# the helpers of a run in the background ($1: pid, $2: when the run began, $3: skip or home), so one that died before its
# time (out of memory) is noticed: workers_ok
WORKERS=/tmp/run.workers
worker() { echo "$1 $2 $3" >> "$WORKERS"; }
# false when a helper is gone while its run still needs it: skipping the areas while the run goes on (up to its 24 h),
# going home while its stop time is to come. the ones that ended as they should are dropped from the list
workers_ok() {
  [ -s "$WORKERS" ] || return 0
  _ok=0
  _keep=""
  while read -r _p _b _k; do
    if kill -0 "$_p" 2>/dev/null; then _keep="$_keep$_p $_b $_k
"
    elif run_is "$_b"; then
      case $_k in
      skip) [ $(($(date +%s) - _b)) -ge "$SKIP_FOR" ] || _ok=1 ;;
      *) [ ! -f "$DUE.$_b" ] || _ok=1 ;;
      esac
    fi
  done < "$WORKERS"
  printf '%s' "$_keep" > "$WORKERS"
  return $_ok
}

# a start by hand, once the mower is seen going: the run before is over, logged with the time it goes home at when a
# time is set for those (handstop HH:MM) and the start comes before it. sent home then like a plan at its end time.
# looked at while the schedule or the time for these is on, or a run of before is to end
hand_started() {
  os_does "$host" schedule && return
  if [ ! -f "$RUN" ]; then
    [ -f "$F" ] || return
    [ "$(conf enabled)" = 1 ] || [ -n "$(conf handstop)" ] || return
  fi
  t=$(($(date +%s) + 60))
  while :; do
    case "$(field "$(robot_state)" current_state)" in '' | IDLE) ;; *) break ;; esac
    [ "$(date +%s)" -lt "$t" ] || return
    sleep 2
  done
  tz=$(conf tz)
  hs=$(conf handstop)
  began=$(date +%s)
  stop=""
  if [ -n "$hs" ]; then
    stop=$(local_time "$(TZ="$tz" date +%F)" "$hs")
    [ "$stop" -gt "$began" ] || stop=""
  fi
  if [ -n "$stop" ] && run_begin "$began" "$stop" hand all; then
    log started_by_hand "$hs"
    send_home_at "$stop" hand "$began" &
    worker $! "$began" home
    wait
  else
    rm -f "$RUN" "$DUE".* "$STOP"
    log started_by_hand
  fi
}

# starts that aren't this script's (the app, Home Assistant, OpenMower's page: all over the actions, the mower's own
# button not). a start counts sent to an idle mower (start_mowing does nothing else), by actions/json before it: its
# start_mowing is enabled in idle only, and it's retained. out of the dock it goes straight to MOWING. one within a
# minute of the last is the same (tapped twice). subscribed for good, a new subscription would miss a start meanwhile
hand_watch() {
  while :; do
    host=$(find_broker)
    [ -n "$host" ] || { sleep 60; continue; }
    since=$(date +%s)
    mosquitto_sub -h "$host" -p "$PORT" -v -t "${MOWER_MQTT_PREFIX}$TOPIC_ACTION" -t "${MOWER_MQTT_PREFIX}$TOPIC_ACTIONS" 2>/dev/null | {
      idle=""
      last=0
      while read -r topic m; do
        if [ "$topic" != "${MOWER_MQTT_PREFIX}$TOPIC_ACTION" ]; then
          idle=$(action_enabled "$m" "$ACTION_START_MOWING" && echo 1)
          continue
        fi
        [ "$m" = "$ACTION_START_MOWING" ] && [ -n "$idle" ] && [ $(($(date +%s) - last)) -ge 60 ] && ! own_start || continue
        last=$(date +%s)
        hand_started &
      done
    }
    # (a broker that turns it away right away: not over and over)
    [ $(($(date +%s) - since)) -ge 5 ] || sleep 60
  done
}
rm -f "$WORKERS" "$OWN.busy"
hand_watch &
watchers=$!
# after run_begin: a shell in the background only has the functions defined before it
leftovers_watch &
watchers="$watchers $!"

# the mowing direction the app keeps for the mower (params.sh), while keeping is on
kept_angle() { grep -q '^enabled 1' /data/params.txt 2>/dev/null && sed -n "s|^$PARAM_MOW_ANGLE_OFFSET ||p" /data/params.txt | head -n1; }

# a job still open: the mower out (or charging in the middle of it), or idle with one left unfinished. 1 for none, 2
# when it can't be told (no robot state, no actions with the idle ones). after a start the actions come group by group
# (from []), the list is read again until it has the idle ones, a few seconds at most
run_open() {
  s=$(robot_state)
  [ -n "$s" ] || return 2
  [ "$(field "$s" current_state)" != IDLE ] && return 0
  for _ in 1 2 3 4 5; do
    a=$(mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_ACTIONS" -C 1 -W 5 2>/dev/null | tr -d ' \n')
    case "$a" in *"\"${ACTION_RESET_JOB%/*}/"*) action_enabled "$a" "$ACTION_RESET_JOB"; return ;; esac
    sleep 1
  done
  return 2
}

# the run of before a restart: its areas skipped again and sent home at its time, while its job is still open. a stop
# time that passed meanwhile is carried out now, if its run.due is still there. over only when the mower says its job
# is (idle without one): until it answers it's waited for, OpenMower may come up long after the broker
restore_run() {
  # shellcheck disable=SC2034
  read -r at stop why areas < "$RUN" || return
  tz=$(conf tz)
  while :; do
    # a start since then is another run, with its own: its file stays
    run_is "$at" || return
    # (a day old by the clock: a mower switched on after months may set its clock only meanwhile)
    [ $(($(date +%s) - ${at:-0})) -ge 86400 ] && { rm -f "$RUN"; return; }
    host=$(find_broker)
    if [ -n "$host" ]; then
      run_open
      case $? in
        0) break ;;
        1) run_is "$at" && rm -f "$RUN"; return ;;
      esac
    fi
    sleep 10
  done
  # (a start by hand skips nothing)
  [ "$why" = hand ] || { skip_others "$areas" "$at" & worker $! "$at" skip; }
  [ "$stop" != - ] && { [ "$stop" -gt "$(date +%s)" ] || [ -f "$DUE.$at" ]; } && { send_home_at "$stop" "$why" "$at" & worker $! "$at" home; }
}
[ -f "$RUN" ] && restore_run &

# a mowing direction of its own taken out of every plan, or the schedule switched off: the usual one back once the
# mower is idle without a job open, not only at the next start. tried every ten minutes
angle_tried=0
angle_back() {
  [ $(($(date +%s) - angle_tried)) -ge 600 ] || return
  angle_tried=$(date +%s)
  host=$(find_broker)
  [ -n "$host" ] || return
  run_open
  [ $? = 1 ] || return
  turn=$(kept_angle)
  turn=${turn:-$(cat "$NORMAL" 2>/dev/null)}
  rpc_call "$RPC_SET_PARAMS" "{\"params\":{\"$PARAM_MOW_ANGLE_OFFSET\":${turn:-0}}}" 10 | grep -q '"result"' && rm -f "$NORMAL"
}

# the plan of a start (day 1-7, HH:MM) as the file has it: "areas end dark sunset fresh angle", - for what's not set.
# nothing when there's none then. plan <days> <HH:MM> [areas] [end=HH:MM] [dark=1] [sunset=1] [fresh=1] [angle=<deg>]
plan_at() {
  awk -v d="$1" -v t="$2" '$1 == "plan" && $3 == t {
    n = split($2, a, ","); for (i = 1; i <= n; i++) if (a[i] == d) {
      ar = "all"; en = "-"; dk = "-"; ss = "-"; fr = "-"; an = "-"
      for (j = 4; j <= NF; j++) {
        if ($j ~ /^end=/) en = substr($j, 5); else if ($j == "dark=1") dk = 1
        else if ($j == "sunset=1") ss = 1; else if ($j == "fresh=1") fr = 1
        else if ($j ~ /^angle=/) an = substr($j, 7); else ar = $j
      }
      print ar, en, dk, ss, fr, an; exit } }' "$F"
}

# the clock jumped ahead since the last look (summer time, offset $4 to $5): the earliest start time on day $1 after
# $2 and before $3 (HH:MM), the hour it skipped. nothing otherwise
skipped_at() {
  awk -v d="$1" -v from="$2" -v to="$3" -v z0="$4" -v z1="$5" '
    function mins(hm,   p) { split(hm, p, ":"); return p[1] * 60 + p[2] }
    function off(z) { return (substr(z, 1, 1) == "-" ? -1 : 1) * (substr(z, 2, 2) * 60 + substr(z, 4, 2)) }
    BEGIN { if (off(z1) <= off(z0)) exit; a = mins(from) + 1; b = mins(to); if (a > b) a = 0 }
    $1 == "plan" {
      m = mins($3); n = split($2, x, ",")
      for (i = 1; i <= n; i++) if (x[i] == d && m >= a && m < b && (best == "" || m < bm)) { best = $3; bm = m }
    } END { if (best != "") print best }' "$F"
}

# the starts that went (or were looked at) lately, "<date>T<HH:MM>": a clock going back (summer time ending, time sync)
# doesn't start one twice
fired=""
fired_before() { case " $fired " in *" $1 "*) return 0 ;; esac; return 1; }
# minutes since monday 0:00 for day $1 (1-7) and HH:MM $2
wmin() { echo "$1 $2" | awk '{ split($2, t, ":"); print ($1 - 1) * 1440 + t[1] * 60 + t[2] }'; }
# the starts between two looks ($1 and $2, minutes of the week), both left out: a loop that took long or a clock that
# jumped ahead (6 hours at most). nothing when the clock went back
missed_between() {
  awk -v from="$1" -v to="$2" 'BEGIN { span = (to - from + 10080) % 10080; if (span < 2 || span > 360) exit }
    $1 == "plan" {
      split($3, hm, ":"); n = split($2, d, ",")
      for (i = 1; i <= n; i++) { m = ((d[i] - 1) * 1440 + hm[1] * 60 + hm[2] - from + 10080) % 10080; if (m > 0 && m < span) print $3 }
    }' "$F" | sort -u
}
seen_t=0
seen_wm=""
until=0
due_at=0
endat=""
waited=""
hwaited=""
dday=""
dtime=""
areas=all
end=-
dark=-
sunset=-
fresh=-
angle=-
paused=""
# a start that was waiting for the battery when the container restarted waits on
if [ -f "$WAITING" ]; then
  read -r u dday dtime ddate e < "$WAITING"
  if [ "${u:-0}" -gt "$(date +%s)" ]; then
    until=$u fired="${ddate}T$dtime" waited=1 due_at=$(date +%s)
    [ "$e" = - ] || endat=$e
  else
    rm -f "$WAITING"
  fi
fi
while :; do
  if [ -f "$F" ] && [ "$(conf enabled)" = 1 ]; then
    tz=$(conf tz)
    now=$(TZ="$tz" date '+%u %H:%M %F %z')
    # shellcheck disable=SC2086
    set -- $now
    at=$2
    wm=$(wmin "$1" "$2")
    due=$(plan_at "$1" "$at")
    # a start in the hour summer time skipped is due at the end of it (the same zone, looked at a moment ago)
    if [ -z "$due" ] && [ "$4" != "$seen_z" ] && [ "$tz" = "$seen_tz" ] && [ $(($(date +%s) - seen_t)) -lt 300 ]; then
      at=$(skipped_at "$1" "$seen_hm" "$2" "$seen_z" "$4")
      [ -n "$at" ] && due=$(plan_at "$1" "$at")
    elif [ "$4" = "$seen_z" ] && [ "$tz" = "$seen_tz" ] && [ -n "$seen_wm" ]; then
      for x in $(missed_between "$seen_wm" "$wm"); do
        fired_before "${3}T$x" || log skip_missed "at=$x"
      done
    fi
    seen_tz=$tz seen_t=$(date +%s) seen_hm=$2 seen_z=$4 seen_wm=$wm
    if [ -n "$due" ] && ! fired_before "${3}T$at"; then
      # shellcheck disable=SC2086
      fired=$(echo $fired "${3}T$at" | tr ' ' '\n' | tail -n 30 | tr '\n' ' ')
      due_at=$(date +%s)
      until=$((due_at + WAIT))
      waited=""
      hwaited=""
      dday=$1 dtime=$at ddate=$3
      # shellcheck disable=SC2086
      set -- $due
      # when this start ends: its end time today, or tomorrow when that's not after the start
      endat=""
      if [ "$2" != - ]; then
        endat=$(stop_time "$2" - 1 | cut -d' ' -f1)
      fi
      echo "$until $dday $dtime $ddate ${endat:--}" > "$WAITING"
    fi
  else
    # (switched off: a start that waited doesn't go once it's on again, after a restart of the container neither)
    until=0
    [ ! -f "$WAITING" ] || rm -f "$WAITING"
  fi

  if [ "$until" -gt 0 ]; then
    # the plan and the pause as they are now, changed while it waits for the battery: a start time taken out or
    # moved isn't started any more
    cur=$(plan_at "$dday" "$dtime")
    planned=$cur
    # shellcheck disable=SC2086
    [ -n "$cur" ] && set -- $cur && areas=$1 end=$2 dark=$3 sunset=$4 fresh=$5 angle=$6
    paused=$(paused_today)
    host=$(find_broker)
    s=$([ -n "$host" ] && robot_state)
    bat=$(battery "$s")
    minbat=$(conf minbattery)
    if [ -n "$host" ] && os_does "$host" schedule; then
      until=0
    elif ! clock_ok; then
      slog skip_clock; until=0
    elif [ -z "$cur" ]; then
      slog skip_gone; until=0
    elif [ -n "$endat" ] && [ "$(date +%s)" -ge "$endat" ]; then
      slog skip_end; until=0
    elif [ "$paused" = all ]; then
      slog skip_paused; until=0
    # a plan for some areas: one of them still has to be in the map, mowed and not paused
    elif why=$([ -n "$host" ] && area_why "$areas" "$paused"); [ -n "$why" ]; then
      slog "skip_$why"; until=0
    elif [ -z "$s" ]; then
      [ "$(date +%s)" -gt "$until" ] && { slog skip_offline; until=0; }
    elif [ "$(field "$s" emergency)" != 0 ]; then
      slog skip_emergency; until=0
    elif [ "$(conf skiprain)" = 1 ] && [ "$(field "$s" rain_detected)" != 0 ]; then
      slog skip_rain; until=0
    elif [ "$dark" != 1 ] && is_dark "$(minutes)"; then
      slog skip_dark; until=0
    elif [ "$(field "$s" current_state)" != IDLE ]; then
      slog skip_busy "$(field "$s" current_state)"; until=0
    elif ! docked; then
      slog skip_not_docked; until=0
    elif [ "${bat:-0}" -lt "${minbat:-0}" ]; then
      if [ "$(date +%s)" -gt "$until" ]; then
        slog skip_battery "$bat"; until=0
      elif [ -z "$waited" ]; then
        slog waiting_battery "$bat"; waited=1
      fi
    # the MowBite Updater restarts OpenMower right now: started once it's done, within the wait for the battery
    elif held; then
      if [ "$(date +%s)" -gt "$until" ]; then
        slog skip_hold; until=0
      elif [ -z "$hwaited" ]; then
        slog waiting_hold; hwaited=1
      fi
    # the forecast and the temperature for when it really starts: asked for once, when the battery is enough
    elif w=$(weather_skip slog); [ -n "$w" ]; then
      # shellcheck disable=SC2086
      set -- $w
      slog "skip_$1" ${2:+"$2"}; until=0
    else
      # the mowing direction of this start. one without its own gets the usual one back after one with its own: what
      # the app keeps for the mower (params.sh), else what the mower had before a start turned it
      turn=""
      back=""
      mower_params=""
      if [ "$angle" != - ] || [ -f "$NORMAL" ]; then
        mower_params=$(mosquitto_sub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_PARAMS" -C 1 -W 10 2>/dev/null)
      fi
      usual=$(field "$mower_params" "$PARAM_MOW_ANGLE_OFFSET")
      if [ -n "$mower_params" ] && [ -z "$usual" ]; then
        # a mower without mower_logic's mowing direction (MowBite OS, its planner turns the lanes): nothing to turn
        rm -f "$NORMAL"
      elif [ "$angle" != - ]; then
        # turned only with the usual direction kept, else the mower would keep this one for good
        if [ -f "$NORMAL" ] || { [ -n "$usual" ] && echo "$usual" > "$NORMAL" 2>/dev/null && [ -s "$NORMAL" ]; }; then
          turn=$angle
        else
          rm -f "$NORMAL"
          slog angle_failed "$angle"
        fi
      elif [ -f "$NORMAL" ]; then
        turn=$(kept_angle)
        turn=${turn:-$(cat "$NORMAL" 2>/dev/null)}
        turn=${turn:-0}
        back=1
      fi
      if [ -n "$turn" ]; then
        if rpc_call "$RPC_SET_PARAMS" "{\"params\":{\"$PARAM_MOW_ANGLE_OFFSET\":$turn}}" 10 | grep -q '"result"'; then
          # the usual one forgotten only once the mower has it back
          [ -z "$back" ] || rm -f "$NORMAL"
        else
          slog angle_failed "$turn"
        fi
      fi
      # an interrupted job is dropped first, so it begins with the first area. the mower only takes it while it
      # has one, otherwise nothing happens
      if [ "$fresh" = 1 ]; then
        mosquitto_pub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_ACTION" -m "$ACTION_RESET_JOB" && sleep 3
      fi
      # the updater's hold asked for once more right before (the mowing direction took a while): looked at again in 20 s
      # shellcheck disable=SC2086
      if held; then
        [ -n "$hwaited" ] || { slog waiting_hold; hwaited=1; }
      # (the mower may have been sent out meanwhile: the line of that run isn't touched then)
      elif NOT_READY=$(not_ready); [ "$NOT_READY" = offline ]; then
        : # (waits like above, it's said once it's too late)
      elif [ -n "$NOT_READY" ]; then
        start_skipped 3
        until=0
      else
        began=$(date +%s)
        # the end time of the start, not the next one from now (it may have waited for the battery). kept before the
        # start goes out
        stop=$(stop_time "$end" "$sunset" "$dark" "$endat")
        if ! run_begin "$began" "${stop% *}" "${stop#* }" "$areas"; then
          slog start_failed storage
        elif send_start; then
          slog started "$bat"
          check_started "$dtime" "$began" "" "$dark" &
          # always: a pause set while it runs counts too
          skip_others "$areas" "$began" &
          worker $! "$began" skip
          # shellcheck disable=SC2086
          [ -n "$stop" ] && { send_home_at $stop "$began" & worker $! "$began" home; }
        else
          r=$?
          rm -f "$RUN" "$DUE.$began"
          start_skipped $r
        fi
        until=0
      fi
    fi
    [ "$until" -gt 0 ] || rm -f "$WAITING"
  elif [ -f "$NORMAL" ] && ! { [ -f "$F" ] && [ "$(conf enabled)" = 1 ] && grep -q '^plan .* angle=' "$F"; }; then
    angle_back
  fi
  tell_next
  tell_ready
  # a helper that died (out of memory): this ends, entrypoint.sh then ends the container and docker starts it again,
  # restore_run carries the run on
  for w in $watchers; do
    kill -0 "$w" 2>/dev/null || { echo "scheduler: a watcher ended" >&2; exit 1; }
  done
  workers_ok || { echo "scheduler: a helper of the run ended" >&2; exit 1; }
  sleep 20
done
