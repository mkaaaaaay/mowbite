#!/bin/sh
# one case of test/run.sh, in a MowBite container: the schedule ($SCHED), what the mower has retained (robot state, its
# params and map: $STATE, $PARAMS, $MAP), a pretend mower and then the scheduler (or $RUN) as in the container. like
# OpenMower it sends its robot state now and then, not retained (what it says is in /tmp/state, a test may change it),
# with the charge contacts' voltage ($V_CHARGE, 28 V: in the dock; in /tmp/vcharge, a test may change it) and its actions retained when the state changes.
# the pretend mower notes what's sent to it (actions, rpc calls) in /tmp/sent, answers the calls and leaves IDLE when
# it's told to mow, unless $MOWER is "stays" (or "refuses": MOWING_REFUSED as MowBite OS sends it;
# "undock_fails": it undocks and gives up, back in IDLE; "undock_once": that only the first time). $AREA: the area it
# says it gets to a few seconds after that, $AREA_SOON: one it gets to a little after the start of the case without
# being told. $INDEXES: the areas its state says one after the other after the start, by number, $VERSION: its version (one with events
# without it). from before a restart of the container: $RUN_STATE (a run the scheduler started), $WAITING (a start
# waiting for the battery), $ANGLE_NORMAL (the usual mowing direction before a plan turned it). $HOLD: the MowBite
# Updater's hold on starts (retained). $ACTIONS: the lists actions/json says one after the other (retained), a line
# each, a second apart. $LOGS, $PLANNER_LOG: what logs.recent and planner.log answer (@ID@ for the call's id), $OTHER:
# someone else's answer sent before each one. $METHODS, $INFO: rpc.methods and system.info (MowBite OS). $KEEP: the
# parameters the app keeps (/data/params.txt). $RUN_DUE: set while the stop time of $RUN_STATE's run is still to come.
# $SLOW: the seconds the pretend mower takes to answer a call that sets the pause. $NOTIFY: the push messages' settings.
# $SETTINGS: the app's settings (/data/settings.json), $LEFTOVERS: what planner.leftovers answers, $LAST_RUN: the run
# that ended last (/tmp/run.last). $CLOCK: what the kernel says of the clock (adjtimex's return value, 0 synced, 5 not).
# $WGET=fail: no weather comes. $WGET_FAILS: the first calls to the push server that fail, $NOTIFY_RETRY_WAIT: seconds
# between its tries. $CLOCK_AGO: seconds since the clock was last seen synced. $PUB_SLOW: seconds its start takes to reach the broker. $SLOWLOOP: the scheduler's first wait
# between two looks takes over three minutes. $LIFT: the mower is taken out of the dock the first time its mowing direction is set,
# $LIFT_BACK: seconds until it's back in. $HUSH: seconds its state stays away from then on, the first time as well.
# $BROKEN: files that can't be written (a directory in their place). $LEFT: files left from before a restart. $QUIET: seconds before the mower's first robot
# state, $SOON: before $AREA_SOON (12). $NOSET: the mowing direction isn't set (params.set unanswered). $SETFAILS: the first calls of params.set turned down. $AFTER, $AFTER_V:
# the robot state and the charge contacts' voltage after a failed undocking. $OS_KNOWN: what the container knew of
# MowBite OS before a restart (/data/os), $UNANSWERED: a method the pretend mower doesn't answer. in $SCHED @D@ and @M@
# are the day and minute the scheduler starts in (in the schedule's zone), @M+n@ n minutes after that
pub() {
  t=$1
  shift
  mosquitto_pub -h "$MOWER_MQTT_HOST" -t "$MOWER_MQTT_PREFIX$t" "$@"
}

# stand-ins for the clock's state, the weather and the scheduler's wait, ahead in the path
mkdir -p /tmp/bin
printf '#!/bin/sh\necho "    return value: %s (stand-in)"\n' "${CLOCK:-0}" > /tmp/bin/adjtimex
# $WGET_FAILS: the first calls to the push server (127.0.0.1:9) that fail, the next ones work; /tmp/wget.n counts them
if [ -n "$WGET_FAILS" ]; then
  printf '#!/bin/sh\ncase "$*" in *127.0.0.1:9*) ;; *) exec /usr/bin/wget "$@" ;; esac\nn=$(cat /tmp/wget.n 2>/dev/null || echo 0)\necho $((n + 1)) > /tmp/wget.n\n[ $((n + 1)) -gt %s ]\n' "$WGET_FAILS" > /tmp/bin/wget
fi
# $CLOCK_AGO: seconds since the clock was last seen synced (this boot), with $CLOCK unsynced
if [ -n "$CLOCK_AGO" ]; then echo "$(cat /proc/sys/kernel/random/boot_id) $(($(date +%s) - CLOCK_AGO))" > /tmp/clock.synced; fi
# $PUB_SLOW: seconds the scheduler's start takes to reach the broker
if [ -n "$PUB_SLOW" ]; then
  printf '#!/bin/sh\ncase "$*" in *start_mowing*) sleep %s ;; esac\nexec /usr/bin/mosquitto_pub "$@"\n' "$PUB_SLOW" > /tmp/bin/mosquitto_pub
fi
[ "$WGET" != fail ] || printf '#!/bin/sh\nexit 1\n' > /tmp/bin/wget
if [ -n "$SLOWLOOP" ]; then
  : > /tmp/slow
  printf '#!/bin/sh\n[ "$1" = 20 ] && [ -f /tmp/slow ] && rm /tmp/slow && set -- 190\nexec /bin/sleep "$@"\n' > /tmp/bin/sleep
fi
chmod +x /tmp/bin/*
export PATH="/tmp/bin:$PATH"
for b in $BROKEN; do mkdir -p "$b"; done
for l in $LEFT; do : > "$l"; done
[ -z "$LAST_RUN" ] || echo "$LAST_RUN" > /tmp/run.last
[ -z "$RUN_STATE" ] || echo "$RUN_STATE" > /data/run.state
# (not again when the test restarts the container: what the scheduler kept of it counts then)
[ -z "$RUN_DUE" ] || [ -f /data/seeded ] || : > "/data/run.due.${RUN_STATE%% *}"
: > /data/seeded
[ -z "$WAITING" ] || echo "$WAITING" > /data/run.wait
[ -z "$ANGLE_NORMAL" ] || echo "$ANGLE_NORMAL" > /data/angle.normal
[ -z "$KEEP" ] || printf '%s\n' "$KEEP" > /data/params.txt
[ -z "$NOTIFY" ] || printf '%s\n' "$NOTIFY" > /data/notify.conf
[ -z "$SETTINGS" ] || printf '%s\n' "$SETTINGS" > /data/settings.json
[ -z "$OS_KNOWN" ] || echo "$OS_KNOWN" > /data/os
[ -z "$PARAMS" ] || pub params/json -r -m "$PARAMS"
[ -z "$MAP" ] || pub map/json -r -m "$MAP"
[ -z "$HOLD" ] || pub mowbite/hold -r -m "$HOLD"
[ -n "$RUN" ] || pub version/json -r -m "${VERSION:-{\"version\":1,\"capabilities\":{\"events\":1\}\}}"
# start_mowing and reset_job in idle, as OpenMower has them
IDLE_ACTIONS='[{"action_id":"mower_logic:idle/start_mowing","action_name":"Start Mowing","enabled":1},{"action_id":"mower_logic:idle/reset_job","action_name":"Reset Job","enabled":0}]'
mower_state() { printf '%s' "$1" > /tmp/state; }
mower_state "$STATE"
printf %s "${V_CHARGE:-28.0}" > /tmp/vcharge
quiet=$(($(date +%s) + ${QUIET:-0}))
while :; do
  [ "$(date +%s)" -ge "$quiet" ] && [ ! -f /tmp/hush ] || { sleep 1; continue; }
  s=$(cat /tmp/state)
  pub robot_state/json -m "$s"
  pub sensors/om_v_charge/data -m "$(cat /tmp/vcharge)"
  if [ -z "$ACTIONS" ] && [ "$s" != "$was" ]; then
    case "$s" in *'"current_state":"IDLE"'*) pub actions/json -r -m "$IDLE_ACTIONS" ;; *) pub actions/json -r -m '[]' ;; esac
    was=$s
  fi
  sleep 1
done &

mosquitto_sub -h "$MOWER_MQTT_HOST" -v -t "${MOWER_MQTT_PREFIX}action" -t "${MOWER_MQTT_PREFIX}rpc/request" | while read -r topic msg; do
  echo "${topic#"$MOWER_MQTT_PREFIX"} $msg" >> /tmp/sent
  case "$topic $msg" in
    *"action mower_logic:idle/start_mowing")
      [ "$MOWER" = stays ] && continue
      # MowBite OS turning it down, with why
      [ "$MOWER" = refuses ] && { pub events/json -m '{"type":"MOWING_REFUSED","reason":"BATTERY_LOW","battery_voltage":22.4,"limit":23,"severity":"warning","resume":"user","message":"Battery low"}'; continue; }
      if [ "$MOWER" = undock_fails ] || { [ "$MOWER" = undock_once ] && [ ! -f /tmp/undocked ]; }; then
        : > /tmp/undocked
        {
          mower_state "$(echo "$STATE" | sed 's/"current_state":"[A-Z]*"/"current_state":"UNDOCKING"/')"
          sleep 3
          pub events/json -m '{"type":"UNDOCKING_FAILED","reason":"path_failed"}'
          mower_state "${AFTER:-$STATE}"
          [ -z "$AFTER_V" ] || printf %s "$AFTER_V" > /tmp/vcharge
        } &
        continue
      fi
      mower_state "$(echo "$STATE" | sed 's/"current_state":"[A-Z]*"/"current_state":"MOWING"/')"
      [ -z "$INDEXES" ] || for n in $INDEXES; do
        sleep 4
        mower_state "$(echo "$STATE" | sed "s/\"current_state\":\"[A-Z]*\"/\"current_state\":\"MOWING\",\"current_area\":$n/")"
      done &
      [ -z "$AREA" ] || { sleep 3 && pub events/json -m "{\"type\":\"AREA\",\"area_id\":\"$AREA\"}"; } &
      ;;
    *"rpc/request "*)
      id=$(printf '%s' "$msg" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p')
      a='{"jsonrpc":"2.0","result":{},"id":"@ID@"}'
      case "$msg" in
        *'"method":"logs.recent"'*) [ -z "$LOGS" ] || a=$LOGS ;;
        *'"method":"planner.log"'*) [ -z "$PLANNER_LOG" ] || a=$PLANNER_LOG ;;
        *'"method":"rpc.methods"'*) [ -z "$METHODS" ] || a=$METHODS ;;
        *'"method":"system.info"'*) [ -z "$INFO" ] || a=$INFO ;;
        *'"method":"planner.leftovers"'*) [ -z "$LEFTOVERS" ] || a=$LEFTOVERS ;;
      esac
      case "$msg" in *"\"method\":\"$UNANSWERED\""*) [ -z "$UNANSWERED" ] || continue ;; esac
      [ -z "$OTHER" ] || pub rpc/response -m "$OTHER"
      case "$msg" in *manual_pause_mowing*) [ -z "$SLOW" ] || sleep "$SLOW" ;; esac
      case "$msg" in *mow_angle_offset*) [ -z "$NOSET" ] || continue ;; esac
      case "$msg" in *params.set*)
        [ "$(grep -c params.set /tmp/sent)" -gt "${SETFAILS:-0}" ] || a='{"jsonrpc":"2.0","error":{"code":-32602,"message":"No dynamic_reconfigure server found"},"id":"@ID@"}' ;;
      esac
      case "$msg" in *mow_angle_offset*) [ -z "$LIFT" ] || [ -f /tmp/lifted ] || { : > /tmp/lifted; echo 0 > /tmp/vcharge; [ -z "$LIFT_BACK" ] || { sleep "$LIFT_BACK"; echo 28.0 > /tmp/vcharge; } & } ;; esac
      case "$msg" in *mow_angle_offset*) [ -z "$HUSH" ] || [ -f /tmp/hushed ] || { : > /tmp/hushed; : > /tmp/hush; { sleep "$HUSH"; rm /tmp/hush; } & } ;; esac
      pub rpc/response -m "$(printf '%s' "$a" | sed "s/@ID@/$id/")"
      ;;
  esac
done &

[ -z "$AREA_SOON" ] || { sleep "${SOON:-12}" && pub events/json -m "{\"type\":\"AREA\",\"area_id\":\"$AREA_SOON\"}"; } &
[ -z "$ACTIONS" ] || printf '%s\n' "$ACTIONS" | while read -r l; do
  pub actions/json -r -m "$l"
  sleep 1
done &

sleep 1
# a plan for this minute: not too late in it for the scheduler's first look
case "$SCHED" in *@M*)
  s=$(date +%S)
  [ "${s#0}" -le 40 ] || sleep $((61 - ${s#0}))
  ;;
esac
t=$(date +%s) tz=$(printf '%s\n' "$SCHED" | sed -n 's/^tz //p')
at() { TZ=$tz date -d "@$((t + $1 * 60))" "+$2"; }
sched=$(printf '%s\n' "$SCHED" | sed "s/@D@/$(at 0 %u)/g; s/@M@/$(at 0 %H:%M)/g")
for n in $(printf '%s\n' "$sched" | grep -o '@M+[0-9]*@' | tr -d '@M+' | sort -u); do
  sched=$(printf '%s\n' "$sched" | sed "s/@M+$n@/$(at "$n" %H:%M)/g")
done
printf '%s\n' "$sched" > /data/schedule.txt
exec "${RUN:-/scheduler.sh}"
