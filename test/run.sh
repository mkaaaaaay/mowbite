#!/bin/bash
# the container's scripts without a mower: the scheduler against a pretend one (test/case.sh) on a broker of the test's
# own, the version the mower has, and the cgis through busybox httpd the way the app asks them.
# test/run.sh [image]: without an image the one from here is built first. needs docker and curl, takes about two minutes
set -u
cd "$(dirname "$0")/.." || exit 1
IMAGE=${1:-mowbite:test}
if [ -z "${1:-}" ]; then
  echo "building $IMAGE"
  docker build -q -t "$IMAGE" . > /dev/null || exit 1
fi
BROKER=eclipse-mosquitto:2.1.2-alpine
NET=mbt-net
# what the test starts carries this label and goes again at the end
LABEL=mowbite-test=1

pass=0
fail=0
ok() {
  pass=$((pass + 1))
  echo "ok   $1"
}
bad() {
  fail=$((fail + 1))
  echo "FAIL $1"
  [ -z "${2:-}" ] || printf '%s\n' "$2" | sed 's/^/     /'
}
expect() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "got: $2"; fi; }

cleanup() {
  docker ps -aq --filter "label=$LABEL" | xargs -r docker rm -fv > /dev/null
  docker network rm "$NET" > /dev/null 2>&1
}
trap cleanup EXIT
cleanup
docker network create --label "$LABEL" "$NET" > /dev/null || exit 1
docker run -d --name mbt-mq --label "$LABEL" --network "$NET" "$BROKER" mosquitto -c /mosquitto-no-auth.conf > /dev/null || exit 1

# --- the scheduler ---

# a time zone where it's about noon now and one where it's about midnight: without the garden's position 6 am to 6 pm
# is day for the scheduler, whatever time the test runs at
h=$((10#$(date -u +%H)))
zone() {
  o=$((($1 - h + 36) % 24 - 12))
  if [ $o -ge 0 ]; then echo "TST-$o"; else echo "TST+$((-o))"; fi
}
DAY=$(zone 12)
NIGHT=$(zone 0)
dow() { TZ=$1 date -d "+${2:-0} min" +%u; }
hm() { TZ=$1 date -d "+${2:-0} min" +%H:%M; }
day() { TZ=$1 date -d "${2:-today}" +%F; }
# a zone $2 minutes behind zone $1 (TST-3: three hours ahead of UTC)
behind() {
  local o=${1#TST}
  o=$((-o * 60 - $2))
  if [ $o -ge 0 ]; then printf 'TST-%d:%02d' $((o / 60)) $((o % 60)); else printf 'TST+%d:%02d' $((-o / 60)) $((-o % 60)); fi
}
base() { printf 'enabled 1\nminbattery %s\nskiprain 1\nskipforecast 0\ntz %s\n' "${MINBAT:-0}" "$1"; }
state() {
  printf '{"current_state":"%s","emergency":%s,"rain_detected":%s,"battery_percentage":%s}' "${1:-IDLE}" "${2:-0}" "${3:-0}" "${4:-0.9}"
}
# start <case> <robot state> <schedule> [VAR=value ...]: the case's scheduler with its pretend mower, under its own prefix
# (@D@, @M@ and @M+n@ in the schedule: see case.sh). with BATCH set a few at a time in the background, until wait
start() {
  local name=$1 st=$2 sched=$3 e envs=()
  shift 3
  for e in "$@"; do envs+=(-e "$e"); done
  set -- docker run -d --name "mbt-$name" --label "$LABEL" --network "$NET" -v "$PWD/test:/t:ro" \
    -e MOWER_MQTT_HOST=mbt-mq -e "MOWER_MQTT_PREFIX=$name/" -e "STATE=$st" -e "SCHED=$sched" "${envs[@]}" \
    --entrypoint sh "$IMAGE" /t/case.sh
  if [ -z "${BATCH:-}" ]; then "$@" > /dev/null; return; fi
  while [ "$(jobs -rp | wc -l)" -ge "$BATCH" ]; do wait -n; done
  "$@" > /dev/null &
}
# the robot state case $1's mower says from now on
restate() { docker exec "mbt-$1" sh -c 'printf %s "$1" > /tmp/state' _ "$2"; }
# what case $1's scheduler logged (without the times) and what its mower got
slog() { docker exec "mbt-$1" cat /data/schedule.log 2> /dev/null | cut -d' ' -f2-; }
sent() { docker exec "mbt-$1" cat /tmp/sent 2> /dev/null; }
pushed() { docker exec "mbt-$1" cat /data/notify.log 2> /dev/null | cut -d' ' -f2-; }
# the stop times case $1 keeps as still to come, and nodue <case> <seconds>: until it keeps none
due() { docker exec "mbt-$1" sh -c 'ls /data/run.due.*' 2> /dev/null; }
nodue() {
  local i
  for ((i = 0; i < $2; i++)); do
    [ -z "$(due "$1")" ] && return 0
    sleep 1
  done
  return 1
}
# waitlog <case> <regex> <seconds>: until the case's log has a line like that
waitlog() {
  local i
  for ((i = 0; i < $3; i += 2)); do
    slog "$1" | grep -qE "$2" && return 0
    sleep 2
  done
  return 1
}
# what case $1's mower got, until a line like $2 came, at most $3 s
gets() {
  local i
  for ((i = 0; i < ${3:-15}; i++)); do
    sent "$1" | grep -qE "$2" && return 0
    sleep 1
  done
  return 1
}
# logs <test> <case> <regex> [seconds]
logs() {
  if waitlog "$2" "$3" "${4:-30}"; then ok "$1"; else bad "$1" "log: $(slog "$2" | tr '\n' '|') sent: $(sent "$2" | tr '\n' '|')"; fi
}

until docker exec mbt-mq mosquitto_pub -h localhost -t up -m 1 2> /dev/null; do sleep 0.5; done
# the plans for later minutes start well before them
while [ $((10#$(date +%S))) -gt 40 ]; do sleep 1; done
D=$(dow "$DAY") M=$(hm "$DAY")
BATCH=8
AREAS='{"areas":[{"id":"front","properties":{"type":"mow"},"outline":[]},{"id":"back","properties":{"type":"mow"},"outline":[]}]}'
NAV_AREAS='{"areas":[{"id":"front","properties":{"type":"mow"},"outline":[]},{"id":"path","properties":{"type":"nav"},"outline":[]},{"id":"back","properties":{"type":"mow"},"outline":[]}]}'
start start "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@"
start disabled "$(state)" "$(base "$DAY" | sed 's/^enabled 1/enabled 0/')"$'\n'"plan @D@ @M@"
start otherday "$(state)" "$(base "$DAY")"$'\n'"plan $((D % 7 + 1)) $M"
start dark "$(state)" "$(base "$NIGHT")"$'\n'"plan @D@ @M@"
start darkok "$(state)" "$(base "$NIGHT")"$'\n'"plan @D@ @M@ dark=1"
# push messages for the starts that didn't go, to a server that isn't there (notify.log says failed)
NOTIFY=$'server http://127.0.0.1:9\ntopic mbt-test\nlang en\nevents schedule_skipped'
start emergency "$(state IDLE 1)" "$(base "$DAY")"$'\n'"plan @D@ @M@" "NOTIFY=$NOTIFY" NOTIFY_RETRY_WAIT=1
# a push that fails twice goes at the third try, one that fails always is tried 3 times
start pushretry "$(state IDLE 1)" "$(base "$DAY")"$'\n'"plan @D@ @M@" "NOTIFY=$NOTIFY" NOTIFY_RETRY_WAIT=1 WGET_FAILS=2
start pushfail "$(state IDLE 1)" "$(base "$DAY")"$'\n'"plan @D@ @M@" "NOTIFY=$NOTIFY" NOTIFY_RETRY_WAIT=1 WGET_FAILS=9
start rain "$(state IDLE 0 1)" "$(base "$DAY")"$'\n'"plan @D@ @M@" "NOTIFY=$NOTIFY"
start busy "$(state MOWING)" "$(base "$DAY")"$'\n'"plan @D@ @M@"
start paused "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@"$'\n'"pause $(day "$DAY") all"
start pausedbefore "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@"$'\n'"pause $(day "$DAY" yesterday) all"
start battery "$(state IDLE 0 0 0.5)" "$(MINBAT=80 base "$DAY")"$'\n'"plan @D@ @M@"
start fresh "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ fresh=1"
start angle "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ angle=30" 'PARAMS={"/mower_logic/mow_angle_offset":5}'
start stays "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" MOWER=stays "NOTIFY=${NOTIFY/schedule_skipped/done}"
start refused "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" MOWER=refuses
start areas "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ front" "MAP=$AREAS" AREA=back
# OpenMower before 1.3.0, without events: the area by its number in the state. a newer one goes by its events alone
OLD='VERSION={"version":1}'
start oldareas "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ front" "MAP=$NAV_AREAS" "$OLD" 'INDEXES=0 1'
start oldpaused "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@"$'\n'"pause $(day "$DAY") back" "MAP=$NAV_AREAS" "$OLD" 'INDEXES=1'
start oldnextjob "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ front" "MAP=$NAV_AREAS" "$OLD" 'INDEXES=0 1 0 1'
start newareas "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ front" "MAP=$AREAS" AREA=back 'INDEXES=0 1'
# no map to be read: the area the plan doesn't pick is skipped all the same
start nomap "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ front" AREA=back
# its own start that takes 12 s to reach the broker
start slowpub "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" PUB_SLOW=12
start pausedarea "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@"$'\n'"pause $(day "$DAY") back" "MAP=$AREAS" AREA=back
start pausedareas "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ front"$'\n'"pause $(day "$DAY") front" "MAP=$AREAS"
start endtime "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ end=@M+1@"
start endshutdown "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ end=@M+1@"
start endkept "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ end=@M+10@"
start endlate "$(state IDLE 0 0 0.5)" "$(MINBAT=80 base "$DAY")"$'\n'"plan @D@ @M@ end=@M+1@"
start noarea "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ gone" "MAP=$AREAS"
# braces in the areas' names: the plan's area is found, an inactive one isn't skipped
BRACES='{"areas":[{"id":"front","properties":{"name":"Beet }","type":"mow"},"outline":[]},{"id":"back","properties":{"name":"{Rand}","type":"mow","active":false},"outline":[]}]}'
start braces "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ front" "MAP=$BRACES" AREA=back
start gone "$(state IDLE 0 0 0.5)" "$(MINBAT=80 base "$DAY")"$'\n'"plan @D@ @M@"
# summer time begins in two minutes and skips the hour with the plan: started at the end of the gap, once
J=$((10#$(TZ=$DAY date -d "+2 min" +%j) - 1))
SUMMER="${DAY}TDT,$J/$(hm "$DAY" 2),$(((J + 2) % 365))/0" SKIPPED=$(hm "$DAY" 32)
start summer "$(state)" "$(base "$SUMMER")"$'\n'"plan $(dow "$DAY" 32) $SKIPPED"
# MowBite OS with its own schedule and its own store of the parameters
OS_METHODS='{"jsonrpc":"2.0","result":["rpc.methods","system.info","schedule.get"],"id":"@ID@"}'
OS_INFO='{"jsonrpc":"2.0","result":{"name":"mowbite-os","version":"0.1"},"id":"@ID@"}'
start os "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" "METHODS=$OS_METHODS" "INFO=$OS_INFO"
# MowBite OS known from before a restart, not answering yet
start osknown "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" OS_KNOWN=schedule UNANSWERED=rpc.methods
# from before a restart of the container: a run of a plan for the front, a start waiting for the battery (its plan an
# hour ago), the mowing direction of a plan that has none any more
start restored "$(state MOWING)" "$(base "$DAY")" "MAP=$AREAS" "RUN_STATE=$(date +%s) - - front" AREA_SOON=back
start waited "$(state)" "$(base "$DAY")"$'\n'"plan $(dow "$DAY" -60) $(hm "$DAY" -60)" \
  "WAITING=$(($(date +%s) + 600)) $(dow "$DAY" -60) $(hm "$DAY" -60) $(day "$DAY") -"
start angleback "$(state)" "$(base "$DAY")"$'\n'"plan $((D % 7 + 1)) $M" ANGLE_NORMAL=7
# the MowBite Updater's hold: one that ends soon, one too far ahead to be its own
start held "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" "HOLD={\"until\":$(($(date +%s) + 600))}"
start heldfar "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" "HOLD={\"until\":$(($(date +%s) + 7200))}"
start waitnext "$(state IDLE 0 0 0.5)" "$(MINBAT=80 base "$DAY")"$'\n'"plan @D@ @M@"
# idle with the job of the run from before the restart still open, while actions/json grows the way OpenMower and
# MowBite OS send it after a start: empty, then mower_logic's own group, the idle one last
ROOT='{"action_id":"mower_logic/reset_emergency","action_name":"Reset Emergency","enabled":0}'
IDLE='{"action_id":"mower_logic:idle/start_mowing","action_name":"Start Mowing","enabled":1},{"action_id":"mower_logic:idle/reset_job","action_name":"Reset Job","enabled":1}'
start growing "$(state)" "$(base "$DAY")" "MAP=$AREAS" "RUN_STATE=$(date +%s) - - front" AREA_SOON=back \
  "ACTIONS=[]"$'\n'"[]"$'\n'"[$ROOT]"$'\n'"[$ROOT,$IDLE]"
# a run whose stop time passed during the restart, still to come before it: out mowing, and idle with its job done
past=$(($(date +%s) - 60))
start restoredlate "$(state MOWING)" "$(base "$DAY")" "RUN_STATE=$((past - 600)) $past end front" RUN_DUE=1
start restoreddone "$(state)" "$(base "$DAY")" "RUN_STATE=$((past - 600)) $past end front" RUN_DUE=1
# the undocking fails: once, every time, an emergency stop during the wait (seconds here, 3 minutes on the mower), and off
# the charge contacts
start retry "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ end=@M+10@" MOWER=undock_once RETRY_WAIT=5
start retries "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" MOWER=undock_fails RETRY_WAIT=3
start retrystop "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" MOWER=undock_fails RETRY_WAIT=10 "AFTER=$(state IDLE 1)"
start retryaway "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" MOWER=undock_fails RETRY_WAIT=10 AFTER_V=0.4
# and the rain sensor wet or the battery low by then: not started again either
start retryrain "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" MOWER=undock_fails RETRY_WAIT=10 "AFTER=$(state IDLE 0 1)"
start retrybattery "$(state)" "$(MINBAT=80 base "$DAY")"$'\n'"plan @D@ @M@" MOWER=undock_fails RETRY_WAIT=10 "AFTER=$(state IDLE 0 0 0.5)"
# not with the clock unconfirmed, nor out of the dock
start clock "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" CLOCK=5
# a clock the kernel took the sync back from: still good for 3 days since the last one, not for longer
start clockgrace "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" CLOCK=5 CLOCK_AGO=3600
start clockold "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" CLOCK=5 CLOCK_AGO=260000
start undocked "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" V_CHARGE=0.4
# without dark=1 home at sunset also without an end time (6 pm without a position)
start sunset "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@"
# the run's state or the start's mark can't be written
start fullrun "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" BROKEN=/data/run.state
start fullown "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" BROKEN=/tmp/start.own
# the weather asked for but not to be had (no position here): logged, started anyway
start noweather "$(state)" "$(base "$DAY" | sed 's/^skipforecast 0/skipforecast 1\nskipcold 1/')"$'\n'"plan @D@ @M@" WGET=fail
# taken out of the dock while its mowing direction is set: no start
start lifted "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ angle=30" 'PARAMS={"/mower_logic/mow_angle_offset":5}' LIFT=1
start liftedback "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ angle=30" 'PARAMS={"/mower_logic/mow_angle_offset":5}' LIFT=1 LIFT_BACK=12
start hushed "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ angle=30" 'PARAMS={"/mower_logic/mow_angle_offset":5}' HUSH=14
# the plan's direction without the usual one to go back to, and the usual one not taken back
start anglenone "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ angle=30"
start angleback2 "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@" 'PARAMS={"/mower_logic/mow_angle_offset":30}' ANGLE_NORMAL=7 NOSET=1
# a run from before a restart, the mower's first robot state only after half a minute
start restoredquiet "$(state MOWING)" "$(base "$DAY")" "MAP=$AREAS" "RUN_STATE=$(date +%s) - - front" AREA_SOON=back QUIET=30 SOON=50
# a helper of the run dies: the scheduler ends (the container starts anew and carries the run on)
start helper "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ end=@M+10@"
# a run whose skipping helper ended after its time (24 h, here 5 s): the scheduler goes on
start helperlong "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ end=@M+10@" SKIP_FOR=5
# a wait between two looks of over two minutes passes a start: logged
MISSED=$(hm "$DAY" 2)
start missed "$(state)" "$(base "$DAY")"$'\n'"plan $(dow "$DAY" 2) $MISSED" SLOWLOOP=1
# two starts, then the clock goes back over the first: it doesn't start again
TWICE1=$(hm "$DAY" 1) TWICE2=$(hm "$DAY" 2)
# the container as it runs on the mower, without the scheduler
docker run -d --name mbt-entry --label "$LABEL" --network "$NET" -e MOWER_MQTT_HOST=mbt-mq -e MOWBITE_SCHEDULER=off "$IMAGE" > /dev/null
start twice "$(state)" "$(base "$DAY")"$'\n'"plan $(dow "$DAY" 1) $TWICE1"$'\n'"plan $(dow "$DAY" 2) $TWICE2" MOWER=stays
# starts by hand: before the time set for them with the schedule off, after it, with neither on, to a mower mowing
# already, and after a plan's run sent home whose job is still open (restored after a restart)
HAND=$(hm "$DAY" 2)
start hand "$(state)" "$(base "$DAY" | sed 's/^enabled 1/enabled 0/')"$'\n'"handstop $HAND"
start handlate "$(state)" "$(base "$DAY")"$'\n'"handstop $(hm "$DAY" -10)"$'\n'"plan $((D % 7 + 1)) $M"
start handoff "$(state)" "$(base "$DAY" | sed 's/^enabled 1/enabled 0/')"
# the mark of a start on its way, left by a scheduler that ended while it went out
start handleft "$(state)" "$(base "$DAY" | sed 's/^enabled 1/enabled 0/')"$'\n'"handstop $HAND" LEFT=/tmp/start.own.busy
start handbusy "$(state MOWING)" "$(base "$DAY")"$'\n'"handstop $(hm "$DAY" 10)"
start handafter "$(state)" "$(base "$DAY")" "RUN_STATE=$(date +%s) $(($(date +%s) + 3600)) end front" RUN_DUE=1 "ACTIONS=[$ROOT,$IDLE]"
# a run's job is open, and while the plan waits for the answer to its direction (10 s) the mower is sent out by someone else
OPEN="$(($(date +%s) - 600))"
start startbusy "$(state)" "$(base "$DAY")"$'\n'"plan @D@ @M@ angle=30" 'PARAMS={"/mower_logic/mow_angle_offset":5}' NOSET=1 \
  "RUN_STATE=$OPEN - - front" MAP="$AREAS" "ACTIONS=[$ROOT,$IDLE]"
(gets startbusy '"method":"params.set"' 60 && restate startbusy "$(state MOWING)") &
wait
BATCH=
# what the app, Home Assistant or OpenMower's page send
byhand() { docker exec mbt-mq mosquitto_pub -h localhost -t "$1/action" -m mower_logic:idle/start_mowing; }
sleep 5
for c in hand handleft handlate handoff handbusy handafter; do byhand $c; done
# OpenMower restarting during a run with an end time
waitlog endshutdown '^started' 30 && docker exec mbt-mq mosquitto_pub -h localhost -t endshutdown/events/json -m '{"type":"SHUTDOWN"}'

logs "scheduler: starts at the time of a plan" start '^started 90( at=[0-9:]+)?$'
gets start '^action mower_logic:idle/start_mowing$' && ok "scheduler: the mower got the start" ||
  bad "scheduler: the mower got the start" "$(sent start)"
logs "scheduler: not in the dark" dark '^skip_dark( at=[0-9:]+)?$'
logs "scheduler: in the dark with dark=1" darkok '^started'
logs "scheduler: not with the emergency stop" emergency '^skip_emergency( at=[0-9:]+)?$'
logs "scheduler: not with the rain sensor wet" rain '^skip_rain( at=[0-9:]+)?$'
for _ in $(seq 20); do [ -n "$(pushed emergency)" ] && break; sleep 1; done
expect "notify: a start skipped for the emergency stop, when picked" "$(pushed emergency)" 'failed Planned start skipped'
for _ in $(seq 20); do [ -n "$(pushed pushretry)" ] && [ -n "$(pushed pushfail)" ] && break; sleep 1; done
expect "notify: a push that failed twice is sent at the third try" "$(pushed pushretry)" 'sent Planned start skipped'
expect "notify: one that always fails is tried 3 times" \
  "$(pushed pushfail) $(docker exec mbt-pushfail cat /tmp/wget.n)" 'failed Planned start skipped 3'
expect "notify: not a start skipped for rain" "$(pushed rain)" ''
logs "scheduler: not while the mower is busy" busy '^skip_busy MOWING( at=[0-9:]+)?$'
logs "scheduler: not on a day paused" paused '^skip_paused( at=[0-9:]+)?$'
logs "scheduler: a pause that's over" pausedbefore '^started'
logs "scheduler: not when all the plan's areas are paused" pausedareas '^skip_paused( at=[0-9:]+)?$'
logs "scheduler: an interrupted job dropped first with fresh=1" fresh '^started'
gets fresh 'start_mowing$'
expect "scheduler: the job dropped before the start" "$(sent fresh | grep '^action' | cut -d' ' -f2)" \
  $'mower_logic:idle/reset_job\nmower_logic:idle/start_mowing'
logs "scheduler: a plan with its own direction" angle '^started'
gets angle '^rpc/request .*"params":\{"/mower_logic/mow_angle_offset":30\}' &&
  ok "scheduler: the plan's direction set before the start" || bad "scheduler: the plan's direction set before the start" "$(sent angle)"
expect "scheduler: the usual direction kept for later" "$(docker exec mbt-angle cat /data/angle.normal 2> /dev/null)" 5
logs "scheduler: the areas the plan doesn't pick are skipped" areas '^skipped_area back$'
logs "scheduler: without events the area comes from the state" oldareas '^skipped_area back$'
logs "scheduler: without events a paused area too" oldpaused '^paused_area back$'
logs "scheduler: a new job after it" oldnextjob '^skipped_area back$'
sleep 12
skips() { sent "$1" | grep -c '^action mower_logic:mowing/skip_area$'; }
expect "scheduler: told once each, a new job isn't touched" "$(skips oldareas) $(skips oldpaused) $(skips oldnextjob) $(skips newareas)" '1 1 1 1'
gets areas '^action mower_logic:mowing/skip_area$' && ok "scheduler: the mower told to skip it" ||
  bad "scheduler: the mower told to skip it" "$(sent areas)"
logs "scheduler: with no map the area is skipped for safety" nomap '^map_unread back$' 60
gets nomap '^action mower_logic:mowing/skip_area$' && ok "scheduler: the mower told to skip it, no map" ||
  bad "scheduler: the mower told to skip it, no map" "$(sent nomap)"
logs "scheduler: an area paused today is skipped" pausedarea '^paused_area back$'
logs "scheduler: waits for the battery" battery '^waiting_battery 50( at=[0-9:]+)?$'
restate battery "$(state IDLE 0 0 0.95)"
logs "scheduler: starts once it's charged" battery '^started 95( at=[0-9:]+)?$' 40
expect "scheduler: nothing while switched off" "$(slog disabled)" ""
expect "scheduler: nothing on another day" "$(slog otherday)" ""
logs "scheduler: sends the run home at its end time" endtime '^stopped_end$' 90
gets endtime '^action mower_logic:mowing/abort_mowing$' && ok "scheduler: the mower got sent home" ||
  bad "scheduler: the mower got sent home" "$(sent endtime)"
gets endtime '^rpc/request .*"/mower_logic/manual_pause_mowing":true' &&
  ok "scheduler: and doesn't carry on by itself after charging" || bad "scheduler: and doesn't carry on by itself after charging" "$(sent endtime)"
logs "scheduler: sent home at its end time also after OpenMower restarted" endshutdown '^stopped_end$' 90
nodue endtime 5 && ok "scheduler: its stop time no longer to come then" || bad "scheduler: its stop time no longer to come then" "$(due endtime)"
logs "scheduler: a run with an end time ahead" endkept '^started'
r=$(docker exec mbt-endkept sh -c 'cat /data/run.state; ls /data/run.due.*' 2> /dev/null)
[ "$(wc -l <<< "$r")" = 2 ] && [ "$(sed -n 2p <<< "$r")" = "/data/run.due.$(head -n1 <<< "$r" | cut -d' ' -f1)" ] &&
  ok "scheduler: its stop time kept as still to come for a restart" || bad "scheduler: its stop time kept as still to come for a restart" "$r"
# a start to a mower that's mowing does nothing: the run and its stop time stay
byhand endkept
sleep 5
expect "scheduler: a start the mower ignores doesn't end the run" "$(due endkept | wc -l) $(slog endkept | grep -c '^started_by_hand')" "1 0"
logs "scheduler: a mower that doesn't move is noticed" stays '^start_failed( at=[0-9:]+)?$' 90
sleep 3
expect "notify: not a start that didn't go, when not picked" "$(pushed stays)" ''
logs "scheduler: why MowBite OS turned the start down" refused '^start_refused BATTERY_LOW 22.4( at=[0-9:]+)?$' 30
slog refused | grep -q '^start_failed' && bad "scheduler: a start turned down isn't one the mower didn't react to" "$(slog refused)" ||
  ok "scheduler: a start turned down isn't one the mower didn't react to"
logs "scheduler: no start after the end time while waiting for the battery" endlate '^skip_end( at=[0-9:]+)?$' 90
restate endlate "$(state IDLE 0 0 0.95)"
sleep 25
slog endlate | grep -q '^started' && bad "scheduler: still no start once it's charged" "$(slog endlate)" ||
  ok "scheduler: still no start once it's charged"
slog start | grep -q '^start_failed' && bad "scheduler: a mower that drives off isn't taken for one that didn't" "$(slog start)" ||
  ok "scheduler: a mower that drives off isn't taken for one that didn't"
logs "scheduler: no start when none of the plan's areas is in the map" noarea '^skip_no_area( at=[0-9:]+)?$'
logs "scheduler: an area with a brace in its name is found" braces '^started'
sleep 5
slog braces | grep -q '^skipped_area' && bad "scheduler: an inactive area with a brace in its name isn't skipped" "$(slog braces)" ||
  ok "scheduler: an inactive area with a brace in its name isn't skipped"
logs "scheduler: waits for the battery (start time taken out next)" gone '^waiting_battery 50( at=[0-9:]+)?$'
docker exec mbt-gone sh -c "grep -v '^plan' /data/schedule.txt > /tmp/s && cat /tmp/s > /data/schedule.txt"
logs "scheduler: a start time taken out while it waits isn't started" gone '^skip_gone( at=[0-9:]+)?$' 40
logs "scheduler: a run from before a restart still skips the areas it doesn't pick" restored '^skipped_area back$' 60
logs "scheduler: its job seen open once the actions have the idle ones, not by the first lists" growing '^skipped_area back$' 60
logs "scheduler: a start waiting for the battery goes on after a restart" waited '^started' 40
logs "scheduler: a start in the hour summer time skips comes at its end" summer "^started 90 at=$SKIPPED\$" 150
sleep 25
expect "scheduler: and only once" "$(slog summer | grep -c '^started')" 1
logs "scheduler: a start by hand sent home at the time for those" hand '^stopped_hand$' 90
logs "scheduler: a start by hand known as one after a restart that left the mark of its own" handleft '^stopped_hand$' 30
gets hand '^action mower_logic:mowing/abort_mowing$' && ok "scheduler: the mower got sent home" ||
  bad "scheduler: the mower got sent home" "$(sent hand)"
logs "scheduler: a stop time that passed during a restart is carried out after it" restoredlate '^stopped_end$' 30
gets restoredlate '"/mower_logic/manual_pause_mowing":true' && sent restoredlate | grep -q 'abort_mowing$' &&
  ok "scheduler: sent home and paused then" || bad "scheduler: sent home and paused then" "$(sent restoredlate)"
nodue restoredlate 5
expect "scheduler: and no longer to come, its run kept" "$(due restoredlate)$(docker exec mbt-restoredlate cut -d' ' -f2 /data/run.state)" "$past"
docker exec -d mbt-restoredlate /scheduler.sh
sleep 10
expect "scheduler: not again after the next restart" \
  "$(slog restoredlate | grep -c '^stopped_end$') $(sent restoredlate | grep -c 'abort_mowing$')" "1 1"
# a mower slow to answer the pause: the stop time stays to come until it's carried out, for a container ending meanwhile
past=$(($(date +%s) - 60))
start restoredslow "$(state MOWING)" "$(base "$DAY")" "RUN_STATE=$((past - 600)) $past end front" RUN_DUE=1 SLOW=8
gets restoredslow 'abort_mowing$' 30 && [ -n "$(due restoredslow)" ] &&
  ok "scheduler: a stop time still counts as to come while it's carried out" ||
  bad "scheduler: a stop time still counts as to come while it's carried out" "$(sent restoredslow)"
nodue restoredslow 20
expect "scheduler: and no longer once the mower is sent home and paused" "$(due restoredslow) $(slog restoredslow | grep -c '^stopped_end$')" " 1"
# an OpenMower without the pause (params.set unanswered): the watch after the stop time goes on after a restart
soon=$(($(date +%s) + 15))
start restorednopause "$(state MOWING)" "$(base "$DAY")" "RUN_STATE=$((soon - 600)) $soon end front" RUN_DUE=1 UNANSWERED=params.set
gets restorednopause 'abort_mowing$' 40
sleep 14
expect "scheduler: without the pause its stop time stays to come while it watches" "$([ -n "$(due restorednopause)" ] && echo kept)" "kept"
homes=$(sent restorednopause | grep -c 'abort_mowing$')
docker restart -t 1 mbt-restorednopause > /dev/null
for _ in $(seq 40); do [ "$(sent restorednopause | grep -c 'abort_mowing$')" -gt "$homes" ] && break; sleep 1; done
expect "scheduler: and after a restart of the container it's sent home again while it mows" \
  "$([ "$(sent restorednopause | grep -c 'abort_mowing$')" -gt "$homes" ] && echo again)" "again"
logs "scheduler: a failed undocking is logged" retry '^undock_failed path_failed 1( at=[0-9:]+)?$'
logs "scheduler: and the plan started again" retry '^start_retry 2 3( at=[0-9:]+)?$' 30
sleep 3
expect "scheduler: the mower got the start twice" "$(sent retry | grep -c 'start_mowing$')" 2
[ -n "$(due retry)" ] && ok "scheduler: the run's end time still to come after that" || bad "scheduler: the run's end time still to come after that" "$(slog retry)"
logs "scheduler: its own start that arrives late is still its own" slowpub '^started' 60
sleep 5
slog slowpub | grep -q '^started_by_hand' && bad "scheduler: a late start isn't taken for one by hand" "$(slog slowpub)" ||
  ok "scheduler: a late start isn't taken for one by hand"
{ slog retry; slog start; } | grep -q '^started_by_hand\|^start_failed' && bad "scheduler: its own starts aren't taken for ones by hand" "$(slog retry; slog start)" ||
  ok "scheduler: its own starts aren't taken for ones by hand"
logs "scheduler: a failed start after the third one" retries '^start_failed undock path_failed( at=[0-9:]+)?$' 60
sleep 5
expect "scheduler: three starts, not more" "$(sent retries | grep -c 'start_mowing$') $(slog retries | grep -c '^start_retry')" "3 2"
expect "scheduler: no one left listening for the answers" "$(docker exec mbt-retries sh -c 'ps -o args | grep -c "^timeout 600"')" 0
logs "scheduler: a failed undocking before an emergency stop" retrystop '^undock_failed path_failed 1( at=[0-9:]+)?$'
logs "scheduler: not started again with the emergency stop" retrystop '^retry_skip emergency( at=[0-9:]+)?$' 40
expect "scheduler: and the mower got one start" "$(sent retrystop | grep -c 'start_mowing$')" 1
logs "scheduler: not started again off the charge contacts" retryaway '^retry_skip undocked( at=[0-9:]+)?$' 40
expect "scheduler: and the mower got one start there" "$(sent retryaway | grep -c 'start_mowing$')" 1
logs "scheduler: not started again with the rain sensor wet" retryrain '^retry_skip rain( at=[0-9:]+)?$' 40
logs "scheduler: not started again with the battery low" retrybattery '^retry_skip battery 50( at=[0-9:]+)?$' 40
expect "scheduler: one start each" "$(sent retryrain | grep -c 'start_mowing$') $(sent retrybattery | grep -c 'start_mowing$')" "1 1"
logs "scheduler: not with the clock unconfirmed" clock '^skip_clock( at=[0-9:]+)?$'
logs "scheduler: a clock synced an hour ago goes on" clockgrace '^started'
slog clockgrace | grep -q '^clock_unsynced' && ok "scheduler: it says the clock isn't synced" || bad "scheduler: it says the clock isn't synced" "$(slog clockgrace)"
logs "scheduler: not with the clock synced 3 days ago" clockold '^skip_clock( at=[0-9:]+)?$'
logs "scheduler: not out of the dock" undocked '^skip_not_docked( at=[0-9:]+)?$'
expect "scheduler: neither got a start" "$(sent clock | grep -c start_mowing) $(sent undocked | grep -c start_mowing)" "0 0"
logs "scheduler: a plan without an end time" sunset '^started'
expect "scheduler: goes home at sunset without dark=1" \
  "$(docker exec mbt-sunset cat /data/run.state 2> /dev/null | sed -E 's/^[0-9]+ [0-9]+ /<began> <stop> /')" '<began> <stop> dark all'
logs "scheduler: no start without its run kept" fullrun '^start_failed storage( at=[0-9:]+)?$'
logs "scheduler: no start without its mark" fullown '^start_failed storage( at=[0-9:]+)?$'
expect "scheduler: neither went out" "$(sent fullrun | grep -c start_mowing) $(sent fullown | grep -c start_mowing)" "0 0"
logs "scheduler: weather that didn't come is logged" noweather '^started'
expect "scheduler: both, and started" "$(slog noweather | sed 's/ at=.*//' | tr '\n' '|')" 'weather_unknown forecast|weather_unknown cold|started 90|'
logs "scheduler: taken out of the dock just before the start" lifted '^skip_not_docked( at=[0-9:]+)?$'
expect "scheduler: and not started" "$(sent lifted | grep -c start_mowing)" 0
expect "scheduler: said once, and not started either once it's back in the dock" "$(slog liftedback | sed 's/ at=.*//' | tr '\n' '|') $(sent liftedback | grep -c start_mowing)" 'skip_not_docked| 0'
expect "scheduler: not heard from for a moment just before the start, it waits and says nothing" "$(slog hushed | sed 's/ at=.*//' | tr '\n' '|') $(sent hushed | grep -c start_mowing)" 'started 90| 1'
logs "scheduler: no own direction without the usual one" anglenone '^angle_failed 30( at=[0-9:]+)?$'
sent anglenone | grep -q mow_angle_offset && bad "scheduler: and not turned" "$(sent anglenone)" || ok "scheduler: and not turned"
logs "scheduler: the usual direction not taken back" angleback2 '^angle_failed 7( at=[0-9:]+)?$'
expect "scheduler: and kept for the next try" "$(docker exec mbt-angleback2 cat /data/angle.normal 2> /dev/null)" 7
logs "scheduler: a start that finds the mower busy" startbusy '^skip_busy MOWING( at=[0-9:]+)?$' 30
expect "scheduler: leaves the line of the run that goes" "$(docker exec mbt-startbusy cut -d' ' -f1 /data/run.state 2> /dev/null)" "$OPEN"
logs "scheduler: a run from before a restart waits for the mower's state" restoredquiet '^skipped_area back$' 90
logs "scheduler: a run with helpers" helper '^started'
sleep 2
docker exec mbt-helper sh -c 'kill -9 $(awk "\$3 == \"home\" { print \$1 }" /tmp/run.workers)'
for ((i = 0; i < 40; i++)); do [ "$(docker inspect -f '{{.State.Running}}' mbt-helper)" = false ] && break; sleep 1; done
expect "scheduler: ends when a helper of the run died" "$(docker inspect -f '{{.State.Running}}' mbt-helper)" false
logs "scheduler: a run whose skipping ends after its time" helperlong '^started'
sleep 30
expect "scheduler: goes on then" "$(docker inspect -f '{{.State.Running}}' mbt-helperlong)" true
logs "scheduler: a start by hand before the time for those" hand "^started_by_hand $HAND\$"
expect "scheduler: its run kept with the time for a restart" "$(docker exec mbt-hand cut -d' ' -f3,4 /data/run.state 2> /dev/null)" "hand all"
logs "scheduler: a start by hand after the time for those" handlate '^started_by_hand$'
expect "scheduler: no run kept for it" "$(docker exec mbt-handlate ls /data/run.state 2> /dev/null)" ""
logs "scheduler: a start by hand ends the plan's run before" handafter '^started_by_hand$'
expect "scheduler: and its end time and areas aren't restored after a restart" \
  "$(docker exec mbt-handafter sh -c 'ls /data/run.state /data/run.due.*' 2> /dev/null)" ""
expect "scheduler: starts by hand not looked at with the schedule and their time off" "$(slog handoff)" ""
expect "scheduler: nor a start to a mower mowing already" "$(slog handbusy)" ""
for _ in $(seq 30); do docker exec mbt-restoreddone test -f /data/run.state || break; sleep 1; done
expect "scheduler: nothing for a run that's over by then" \
  "$(docker exec mbt-restoreddone ls /data/run.state 2> /dev/null)$(slog restoreddone)$(sent restoreddone | grep -c 'abort_mowing$\|manual_pause')" 0
gets angleback '^rpc/request .*"params":\{"/mower_logic/mow_angle_offset":7\}' 40 &&
  ok "scheduler: the usual direction back once no plan has one of its own" ||
  bad "scheduler: the usual direction back once no plan has one of its own" "$(sent angleback)"
logs "scheduler: no start while the updater holds it" held '^waiting_hold( at=[0-9:]+)?$'
sleep 3
sent held | grep -q 'start_mowing$' && bad "scheduler: the mower got no start while held" "$(sent held)" ||
  ok "scheduler: the mower got no start while held"
docker exec mbt-held mosquitto_pub -h mbt-mq -r -n -t held/mowbite/hold
logs "scheduler: starts once the hold is gone" held '^started' 40
logs "scheduler: a hold far ahead isn't the updater's" heldfar '^started'
# when it may start next, retained for the updater
next() { docker exec mbt-mq mosquitto_sub -h localhost -t "$1/mowbite/schedule/next" -C 1 -W 3 2> /dev/null; }
at=$(TZ=$DAY date -d "$(day "$DAY" tomorrow) $M" +%s)
expect "scheduler: tells the next start" "$(next otherday)" "{\"from\":$at,\"to\":$at}"
w=$(next waitnext)
expect "scheduler: a start waiting for the battery may come within its two hours" \
  "$(($(sed 's/.*"to":\([0-9]*\).*/\1/' <<< "$w") - $(sed 's/.*"from":\([0-9]*\).*/\1/' <<< "$w")))" 7200
expect "scheduler: nothing to tell while switched off" "$(next disabled)" ""
# whether that start would go now, retained for the app
ready() { docker exec mbt-mq mosquitto_sub -h localhost -t "$1/mowbite/schedule/ready" -C 1 -W 3 2> /dev/null; }
expect "scheduler: the next start would go" "$(ready otherday)" '{"ok":true,"reason":null}'
expect "scheduler: the next start wouldn't, the rain sensor is wet" "$(ready rain)" '{"ok":false,"reason":"skip_rain"}'
expect "scheduler: the next start wouldn't, emergency stop" "$(ready emergency)" '{"ok":false,"reason":"skip_emergency"}'
expect "scheduler: a start waiting for the battery says so" "$(ready waitnext)" '{"ok":false,"reason":"waiting_battery"}'
expect "scheduler: the next start wouldn't go, the clock" "$(ready clock)" '{"ok":false,"reason":"skip_clock"}'
expect "scheduler: nothing ready to tell while switched off" "$(ready disabled)" ""
gets os '"method":"rpc.methods"' 30 && sleep 3
if [ -n "$(sent os)" ] && ! sent os | grep -q '^action'; then ok "scheduler: rests on MowBite OS, which has a schedule of its own"; else
  bad "scheduler: rests on MowBite OS, which has a schedule of its own" "$(sent os)"; fi
expect "scheduler: and tells nothing there" "$(next os)$(ready os)$(slog os)" ""

# when a run has to be home, for times of the year the test can't wait for: stop_time with the clock set to the start,
# in the image (a start in the dark without dark=1 isn't one). <what>|<tz> <lat,lon|-> <day> <start> <end> <sunset>
# <dark>|<home at> <why>
BERLIN='<+0100>-1<+0200>-2,M3.5.0/2,M10.5.0/3'
STOPS=(
  "20:00 to 07:00 in june: at sunset|$BERLIN 52.37,9.73 2026-06-21 20:00 07:00 - -|2026-06-21 21:47 dark"
  "17:00 to 08:00 in june: at sunset|$BERLIN 52.37,9.73 2026-06-21 17:00 08:00 - -|2026-06-21 21:47 dark"
  "17:00 to 23:00: at sunset|$BERLIN 52.37,9.73 2026-06-21 17:00 23:00 - -|2026-06-21 21:47 dark"
  "10:00 to 14:00: at its end|$BERLIN 52.37,9.73 2026-06-21 10:00 14:00 - -|2026-06-21 14:00 end"
  "04:00 to 08:00, before sunrise: not started|$BERLIN 52.37,9.73 2026-06-21 04:00 08:00 - -|dark start"
  "20:00 to 07:00 allowed in the dark: at its end|$BERLIN 52.37,9.73 2026-06-21 20:00 07:00 - 1|2026-06-22 07:00 end"
  "22:00 to 06:00 over the switch in october: at 06:00 winter time|$BERLIN 52.37,9.73 2026-10-24 22:00 06:00 - 1|2026-10-25 06:00 end"
  "22:00 to 06:00 over the switch in march: at 06:00 summer time|$BERLIN 52.37,9.73 2026-03-28 22:00 06:00 - 1|2026-03-29 06:00 end"
  "01:00, home at sunset, before the switch that day: at sunset|$BERLIN 52.37,9.73 2026-10-25 01:00 - 1 1|2026-10-25 17:06 dark"
  "17:00 to 08:00 without a position: at 6 pm|$BERLIN - 2026-06-21 17:00 08:00 - -|2026-06-21 18:00 dark"
  "10:00 to 03:00 in reykjavik, home at sunset: after midnight|<+0000>0 64.15,-21.94 2026-06-21 10:00 03:00 1 1|2026-06-22 00:04 dark"
  "10:00 to 03:00 in reykjavik: after midnight|<+0000>0 64.15,-21.94 2026-06-21 10:00 03:00 - -|2026-06-22 00:04 dark"
  "01:00 to 03:00 in reykjavik, before sunrise: not started|<+0000>0 64.15,-21.94 2026-06-21 01:00 03:00 - -|dark start"
)
got=$(printf '%s\n' "${STOPS[@]}" | cut -d'|' -f2 | docker run -i --rm --entrypoint sh "$IMAGE" -c '
  eval "$(sed -n "/^conf() /p; /^sun_today() {/,/^}/p; /^minutes() /p; /^is_dark() {/,/^}/p; /^local_time() /p; /^stop_time() {/,/^}/p" /scheduler.sh)"
  date() { case "$1" in -u | -d) command date "$@" ;; +%s) echo "$at" ;; *) command date -d "@$at" "$@" ;; esac; }
  F=/tmp/schedule.txt where=""
  while read -r tz pos day start end sunset dark; do
    { echo "tz $tz"; [ "$pos" = - ] || echo "pos ${pos%,*} ${pos#*,}"; } > "$F"
    at=$(TZ="$tz" command date -d "$day $start" +%s)
    if [ "$dark" != 1 ] && is_dark "$(minutes)"; then echo "dark start"; continue; fi
    set -- $(stop_time "$end" "$sunset" "$dark")
    echo "$(TZ="$tz" command date -d "@$1" "+%F %H:%M") $2"
  done')
for i in "${!STOPS[@]}"; do
  expect "stop time: ${STOPS[$i]%%|*}" "$(sed -n "$((i + 1))p" <<< "$got")" "${STOPS[$i]##*|}"
done

# --- the watch over the blade of mowing by hand ---

# a broker of its own, one case starts it again
docker run -d --name mbt-mq2 --label "$LABEL" --network "$NET" "$BROKER" mosquitto -c /mosquitto-no-auth.conf > /dev/null || exit 1
ID=aaaaaaaa-0001
# blade <case> <steps> [VAR=value ...]: see blade.sh
blade() {
  local name=$1 steps=$2 e envs=()
  shift 2
  for e in "$@"; do envs+=(-e "$e"); done
  docker run -d --name "mbt-blade$name" --label "$LABEL" --network "$NET" -v "$PWD/test:/t:ro" -e MOWER_MQTT_HOST=mbt-mq \
    -e "MOWER_MQTT_PREFIX=blade$name/" -e "STEPS=$steps" "${envs[@]}" --entrypoint sh "$IMAGE" /t/blade.sh > /dev/null
}
offs() { docker exec "mbt-blade$1" sh -c 'wc -l < /tmp/offs'; }
on() { docker exec "mbt-blade$1" cat /tmp/blade; }
# what's retained about the blade switched off
told() { timeout 5 docker exec "mbt-blade$1" mosquitto_sub -h "${2:-mbt-mq}" -t "blade$1/mowbite/blade/off" -C 1 -W 2 2> /dev/null; }
finished() {
  local i
  for ((i = 0; i < 90; i++)); do
    docker exec "mbt-blade$1" test -f /tmp/done 2> /dev/null && return
    sleep 1
  done
  bad "blade: case $1 didn't end"
}
blade gone "pub mowbite/blade/keep -m $ID; blade 1; app 4 $ID; sleep 5; now; sleep 14" DEAF=2
blade there "pub mowbite/blade/keep -m $ID; blade 1; app 20 $ID; now"
blade never "blade 1; sleep 12"
blade kept "pub mowbite/blade/keep -r -m $ID; watch_off; blade 1; watch_on; sleep 12"
blade bad 'blade 1; for i in short "aaaaaaaa\";touch /tmp/hit;\"" "aaaaaaaa\$(touch /tmp/hit)" "aaaaaaaa\`touch /tmp/hit\`" "aaaaaaaa
0 bladebad/robot_state/json x"; do app 1 "$i"; done; sleep 10'
blade restart "pub mowbite/blade/keep -m $ID; blade 1; app 3 $ID; watch_off; watch_on; sleep 3; now; sleep 7"
blade restartthere "pub mowbite/blade/keep -m $ID; blade 1; app 3 $ID; watch_off; watch_on; app 12 $ID; now"
blade restartother "pub mowbite/blade/keep -m $ID; blade 1; app 3 $ID; watch_off; watch_on; sleep 10; now; blade 1; sleep 10"
blade os "pub mowbite/blade/keep -m $ID; blade 1; app 3 $ID; sleep 10" OS_KNOWN=params
blade unwritable "chmod 500 /data; pub mowbite/blade/keep -m $ID; blade 1; app 3 $ID; sleep 10; ls /data > /tmp/now"
blade broker "pub mowbite/blade/keep -m $ID; blade 1; app 3 $ID; : > /tmp/ready; sleep 20" MOWER_MQTT_HOST=mbt-mq2
for ((i = 0; i < 30; i++)); do docker exec mbt-bladebroker test -f /tmp/ready 2> /dev/null && break; sleep 0.5; done
docker restart -t 1 mbt-mq2 > /dev/null
for c in gone there never kept bad restart restartthere restartother os broker; do finished $c; done
# as it was when the case said so
then_() { docker exec "mbt-blade$1" cat /tmp/now; }
expect "blade: off 6 s after the app was heard last, not before" "$(then_ gone), $(on gone)" '1 0, 0'
expect "blade: again until the mower confirms it, then no more" "$(offs gone)" 3
expect "blade: only the off of mowing by hand, nothing else" "$(docker exec mbt-bladegone sort -u /tmp/offs)" mower_logic:area_recording/stop_manual_mowing
expect "blade: whose it was stays on the broker" "$(told gone)" "{\"id\":\"$ID\"}"
expect "blade: a line in the container's log for it" "$(docker exec mbt-bladegone grep -c 'blade off' /tmp/watch.log)" 1
expect "blade: left alone while the app is heard" "$(then_ there)" '1 0'
expect "blade: left alone without a word of an app" "$(on never) $(offs never)" '1 0'
expect "blade: a word the broker kept is none" "$(on kept) $(offs kept)" '1 0'
expect "blade: what is no id is passed over, nothing of it runs" "$(on bad) $(offs bad) $(docker exec mbt-bladebad ls /tmp/hit 2> /dev/null)" '1 0 '
expect "blade: off too when the container started again meanwhile" "$(then_ restart), $(on restart)" '1 0, 0'
expect "blade: left alone when the app is still there after that" "$(then_ restartthere)" '1 0'
expect "blade: someone else's can go off once after a restart, not again" "$(then_ restartother), $(on restartother) $(offs restartother)" '0 1, 1 1'
expect "blade: not on MowBite OS" "$(on os) $(offs os)" '1 0'
expect "blade: off with a /data that can't be written too" "$(on unwritable) $(then_ unwritable | grep -c armed)" '0 0'
expect "blade: off after the broker started again" "$(on broker) $(told broker mbt-mq2)" "0 {\"id\":\"$ID\"}"

# --- the parameters kept by the app ---

# (and one the app doesn't offer: never set)
KEEP=$'enabled 1\n/mower_logic/mow_angle_offset 7\n/mower_logic/ignore_emergency true'
start keepom "$(state)" "" RUN=/params.sh 'PARAMS={"/mower_logic/mow_angle_offset":5,"/mower_logic/ignore_emergency":false}' "KEEP=$KEEP"
start keepos "$(state)" "" RUN=/params.sh 'PARAMS={"/mower_logic/mow_angle_offset":5}' "KEEP=$KEEP" "METHODS=$OS_METHODS" "INFO=$OS_INFO"
# a start of the schedule turned it and the schedule was switched off meanwhile: left for scheduler.sh to set back
start keepturned "$(state MOWING)" 'enabled 0' RUN=/params.sh 'PARAMS={"/mower_logic/mow_angle_offset":5}' "KEEP=$KEEP" \
  ANGLE_NORMAL=7
# a plan with its own direction, but none turned now (OpenMower restarted): the kept one set again
start keepplan "$(state)" $'enabled 1\nplan 1 03:00 angle=30' RUN=/params.sh 'PARAMS={"/mower_logic/mow_angle_offset":5}' "KEEP=$KEEP"
gets keepom '"params":\{"/mower_logic/mow_angle_offset":7\}' 30 && ok "params: what the mower lost set again" ||
  bad "params: what the mower lost set again" "$(sent keepom)"
gets keepplan '"params":\{"/mower_logic/mow_angle_offset":7\}' 30 && ok "params: the kept direction with a plan of its own" ||
  bad "params: the kept direction with a plan of its own" "$(sent keepplan)"
sent keepturned | grep -q 'mow_angle_offset' && bad "params: a direction a start turned left alone" "$(sent keepturned)" ||
  ok "params: a direction a start turned left alone"
# OpenMower started again, back at its file's value: set at once, not with the next minute, and again until it takes it
MODE=/mower_logic/automatic_mode
mode() { docker exec "mbt-$1" sh -c 'mosquitto_pub -h "$MOWER_MQTT_HOST" -t "${MOWER_MQTT_PREFIX}params/json" -r -m "{\"$1\":$2}"' _ "$MODE" "$2"; }
connects() { docker exec "mbt-$1" sh -c 'mosquitto_pub -h "$MOWER_MQTT_HOST" -t "${MOWER_MQTT_PREFIX}version/json" -r -m "{\"version\":\"v1.6.0\"}"'; }
for c in keepback keepdeaf keepnew; do
  start "$c" "$(state)" "" RUN=/params.sh "PARAMS={\"$MODE\":0}" "KEEP=enabled 1
$MODE 0" "$([ "$c" = keepdeaf ] && echo SETFAILS=2 || echo SETFAILS=0)"
done
sleep 12
for c in keepback keepdeaf; do connects "$c"; done
sleep 1
for c in keepback keepdeaf; do mode "$c" 2; done
# (set in the app: it's kept a moment after the mower has it)
mode keepnew 1
sleep 1
docker exec mbt-keepnew sh -c 'printf "enabled 1\n%s 1\n" "$1" > /data/params.txt' _ "$MODE"
gets keepback "\"params\":\{\"$MODE\":0\}" 10 && ok "params: set again at once when OpenMower started again" ||
  bad "params: set again at once when OpenMower started again" "$(sent keepback)"
# (and then changed by somebody else, another MowBite that keeps its own: once a minute at most)
mode keepback 2
sleep 15
expect "params: a change without a start of OpenMower isn't set back at once" "$(sent keepback | grep -c params.set)" 1
n=$(sent keepdeaf | grep -c params.set)
[ "$n" -ge 3 ] && ok "params: again soon while it doesn't take it" || bad "params: again soon while it doesn't take it" "$n: $(sent keepdeaf)"
expect "params: one just set in the app isn't set back" "$(sent keepnew | grep -c params.set)" 0
start keepknown "$(state)" "" RUN=/params.sh 'PARAMS={"/mower_logic/mow_angle_offset":5}' "KEEP=$KEEP" "METHODS=$OS_METHODS" \
  UNANSWERED=system.info OS_KNOWN=params
gets keepos '"method":"system.info"' 30 && sleep 3
sent keepos | grep -q 'params.set' && bad "params: not on MowBite OS, it keeps them itself" "$(sent keepos)" ||
  ok "params: not on MowBite OS, it keeps them itself"
gets keepknown '"method":"system.info"' 30 && sleep 3
sent keepknown | grep -q 'params.set' && bad "params: MowBite OS known from before, system.info unanswered" "$(sent keepknown)" ||
  ok "params: MowBite OS known from before, system.info unanswered"

logs "scheduler: a start passed by a long wait is logged" missed "^skip_missed at=$MISSED\$" 240
expect "scheduler: and not started" "$(sent missed | grep -c start_mowing)" 0
logs "scheduler: two starts" twice '^started.*'"at=$TWICE2" 120
docker exec mbt-twice sh -c 'sed -i "s/^tz .*/tz $1/" /data/schedule.txt' _ "$(behind "$DAY" 3)"
sleep 170
expect "scheduler: the clock going back doesn't start one again" "$(slog twice | grep -c '^started')" 2
expect "scheduler: rests on MowBite OS known from before a restart while it doesn't answer" \
  "$(sent osknown | grep -c '^action')$(slog osknown)" 0
[ "$(sent osknown | grep -c '"method":"rpc.methods"')" -ge 2 ] && ok "scheduler: and asks again soon" ||
  bad "scheduler: and asks again soon" "$(sent osknown)"

docker run --rm --entrypoint adjtimex "$IMAGE" 2> /dev/null | grep -q 'return value: [0-9]' &&
  ok "scheduler: the image says how its clock is set" || bad "scheduler: the image says how its clock is set"
# the broker with a pretend nc that finds one on the mower only
fb() {
  docker run --rm --entrypoint sh "$@" "$IMAGE" -c \
    'mkdir /tmp/b && printf "#!/bin/sh\n[ \"\$4\" = 127.0.0.1 ]\n" > /tmp/b/nc && chmod +x /tmp/b/nc && PATH=/tmp/b:$PATH && . /broker.sh && find_broker'
}
expect "broker: the one on the mower" "$(fb)" 127.0.0.1
expect "broker: only the one set, not another with its login" "$(fb -e MOWER_MQTT_HOST=mbt-elsewhere)" ""
docker exec mbt-entry pkill -f /battery.sh
for ((i = 0; i < 45; i++)); do [ "$(docker inspect -f '{{.State.Running}}' mbt-entry)" = false ] && break; sleep 1; done
expect "container: ends when one of its services ended" "$(docker inspect -f '{{.State.Running}}' mbt-entry)" false

# --- the leftovers after a finished mow ---

# a time zone where it's about noon now, posix (the image has no zone files): no dark in the way (6 am to 6 pm without
# a position)
o=$((12 - 10#$(date -u +%H)))
if [ "$o" -ge 0 ]; then noon="NOON-$o"; else noon="NOON+$((-o))"; fi
LEFT_SET='{"leftovers":{"auto":true,"min":0.5}}'
LEFT_ANSWER='{"jsonrpc":"2.0","result":{"areas":[{"stats":{"leftovers":{"left_m2":2.5}}}],"armed":3},"id":"@ID@"}'
start leftfull "$(state IDLE 0 0 0.95)" "$(base "$noon")" "SETTINGS=$LEFT_SET" "LEFTOVERS=$LEFT_ANSWER"
start leftoff "$(state IDLE 0 0 0.5)" "$(base "$noon")" "SETTINGS=$LEFT_SET" "LEFTOVERS=$LEFT_ANSWER"
# after a plan's run for the front: only the front again; and out of the dock
start leftareas "$(state IDLE 0 0 0.95)" "$(base "$noon")" "SETTINGS=$LEFT_SET" "LEFTOVERS=$LEFT_ANSWER" "MAP=$AREAS" \
  "LAST_RUN=$(($(date +%s) - 3600)) - - front"
# a plan for all areas with the back paused today: the mower is told to skip it
start leftpaused "$(state IDLE 0 0 0.95)" "$(base "$noon")"$'\n'"pause $(day "$noon") back" "SETTINGS=$LEFT_SET" "LEFTOVERS=$LEFT_ANSWER" \
  "MAP=$AREAS" AREA=back
start leftaway "$(state IDLE 0 0 0.95)" "$(base "$noon")" "SETTINGS=$LEFT_SET" "LEFTOVERS=$LEFT_ANSWER" V_CHARGE=0.4
# job_complete <case>: told again only while its scheduler doesn't listen yet (a late one would end the run it starts)
job_complete() {
  local i j
  for ((i = 0; i < 5; i++)); do
    docker exec "mbt-$1" mosquitto_pub -h mbt-mq -t "$1/events/json" -m '{"type":"JOB_COMPLETE","job_id":"j1"}'
    for ((j = 0; j < 10; j++)); do
      sent "$1" | grep -q planner.settings && return 0
      sleep 1
    done
  done
  return 1
}
job_complete leftfull
job_complete leftoff
job_complete leftareas
job_complete leftaway
job_complete leftpaused
logs "leftovers: started once the battery is full" leftfull '^leftovers_started 2.50$' 60
expect "leftovers: home at sunset like a run of the schedule" \
  "$(docker exec mbt-leftfull cat /data/run.state 2> /dev/null | sed -E 's/^[0-9]+ [0-9]+ /<began> <stop> /')" '<began> <stop> dark all'
expect "leftovers: its stop time to come" "$(due leftfull | wc -l)" 1
logs "leftovers: after a run for some areas" leftareas '^leftovers_started 2.50$' 60
expect "leftovers: only those again" "$(docker exec mbt-leftareas cut -d' ' -f4 /data/run.state 2> /dev/null)" front
logs "leftovers: a paused area skipped" leftpaused '^paused_area back$' 60
logs "leftovers: not out of the dock" leftaway '^leftovers_skip undocked$' 60
logs "leftovers: waits for the battery" leftoff '^leftovers_waiting_battery 50$' 60
docker exec mbt-leftoff sh -c 'printf %s "$1" > /data/settings.json' _ '{"leftovers":{"auto":false,"min":0.5}}'
restate leftoff "$(state IDLE 0 0 0.95)"
logs "leftovers: switched off while it waited, not started" leftoff '^leftovers_skip off$' 90
sent leftoff | grep -q start_mowing && bad "leftovers: no start once switched off" "$(sent leftoff)" ||
  ok "leftovers: no start once switched off"

# --- the log keeper ---

# logs.recent and planner.log answered the way OpenMower does (pretty printed) and MowBite OS does (all on one line),
# someone else's answer on the same topic before each
LOGS_PRETTY=$(cat << 'EOF'
{
  "jsonrpc": "2.0",
  "result": [
    {
      "level": "WARN",
      "msg": "a \"quoted\" {brace} [x], and: colon\nline",
      "node": "/mower_logic",
      "t": 1793643491.3263488
    }
  ],
  "id": "@ID@"
}
EOF
)
PLANNER_PRETTY=$(cat << 'EOF'
{
  "jsonrpc": "2.0",
  "result": {
    "lines": [
      {
        "t": 1793644779.7615213,
        "level": "INFO",
        "msg": "line one\nline \"two\""
      }
    ]
  },
  "id": "@ID@"
}
EOF
)
OTHER_PRETTY=$(cat << 'EOF'
{
  "jsonrpc": "2.0",
  "result": [
    {
      "level": "ERROR",
      "msg": "not ours",
      "node": "/x",
      "t": 1793643000
    }
  ],
  "id": "someone"
}
EOF
)
start pretty "$(state)" "" RUN=/logkeeper.sh "LOGS=$LOGS_PRETTY" "PLANNER_LOG=$PLANNER_PRETTY" "OTHER=$OTHER_PRETTY"
start compact "$(state)" "" RUN=/logkeeper.sh \
  'LOGS={"id":"@ID@","jsonrpc":"2.0","result":[{"level":"WARN","msg":"a \"quoted\" {brace} [x], and: colon\nline","node":"/mower_logic","t":1793643491.3263488}]}' \
  'PLANNER_LOG={"id":"@ID@","jsonrpc":"2.0","result":{"lines":[{"level":"INFO","msg":"line one\nline \"two\"","t":1793644779.7615213}]}}' \
  'OTHER={"id":"someone","jsonrpc":"2.0","result":[{"level":"ERROR","msg":"not ours","node":"/x","t":1793643000}]}'
# what case $1 kept in /data/$2 once it went through its first round
kept() {
  local i
  for ((i = 0; i < 30; i++)); do
    docker exec "mbt-$1" test -f "/data/$2/.last" && break
    sleep 1
  done
  docker exec "mbt-$1" sh -c "cat /data/$2/*.log" 2> /dev/null
}
for c in pretty compact; do
  expect "logkeeper: ros's lines from a $c answer" "$(kept "$c" roslog)" \
    '1793643491.3263488 WARN /mower_logic: a "quoted" {brace} [x], and: colon line'
  expect "logkeeper: the planner's lines from a $c answer" "$(kept "$c" plannerlog)" \
    '1793644779.7615213 INFO line one\nline \"two\"'
  expect "logkeeper: goes on after the newest kept ($c)" \
    "$(docker exec "mbt-$c" cat /data/roslog/.last /data/plannerlog/.last 2> /dev/null)" $'1793643491.3263488\n1793644779.7615213'
done

# --- the cgis, through busybox httpd as in the container ---

docker run -d --name mbt-web --label "$LABEL" --network "$NET" -p 127.0.0.1::8080 -e MOWER_MQTT_HOST=mbt-mq \
  -e MOWER_MQTT_PREFIX=web/ -e MOWBITE_SCHEDULER=off -e MOWBITE_ORIGINS=https://garden.example.org "$IMAGE" > /dev/null
port=$(docker port mbt-web 8080 | head -n1 | sed 's/.*://')
W=http://127.0.0.1:$port/cgi-bin
for _ in $(seq 40); do curl -sf "$W/version" > /dev/null && break; sleep 0.5; done
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

# only MowBite itself asks: the app (its own page, the phone app's http://localhost) and its page on another mower
# on the same network, not some web page the phone happens to have open
for o in http://localhost capacitor://localhost http://192.168.178.20:8082 http://10.0.0.5 http://172.20.1.2:8082 \
  http://100.101.102.103:8082 http://mower.local:8082 http://mower.fritz.box http://mower:8082 'http://[fd12::1]:8082' \
  'http://[fe80::1]:8082' http://openmower.speedport.ip https://garden.example.org "http://127.0.0.1:$port"; do
  expect "origin $o asks" "$(code -H "Origin: $o" "$W/version")" 200
done
for o in http://evil.example https://10.evil.com http://192.168.1.5.evil.com null http://172.32.0.1 http://100.128.0.1 \
  'http://[2001:db8::1]' https://garden.example.org.evil.com http://mower.local.evil.com https://site.tail1234.ts.net \
  'http://a"b'; do
  expect "origin $o turned down" "$(code -H "Origin: $o" "$W/version")" 403
done
expect "no origin (the page itself, curl) asks" "$(code "$W/version")" 200
# asked at a name from the internet bound to the mower's address (dns rebinding): neither its page nor its reads count
for h in openmower:8082 mower.local:8082 openmower.speedport.ip mower.tail1234.ts.net 192.168.178.20:8082 '[fd12::1]:8082' \
  garden.example.org; do
  expect "host $h asks" "$(code -H "Host: $h" "$W/version")" 200
done
for h in evil.example:8082 1.2.3.4:8082 mower.local.evil.com; do
  expect "host $h turned down" "$(code -H "Host: $h" "$W/version")" 403
  expect "host $h with itself as origin turned down" "$(code -X POST -H "Host: $h" -H "Origin: http://$h" "$W/update")" 403
done
expect "an origin that asks gets itself back for cors" \
  "$(curl -s -D - -o /dev/null -H 'Origin: http://192.168.178.20:8082' "$W/version" | tr -d '\r' | sed -n 's/^access-control-allow-origin: //Ip')" \
  http://192.168.178.20:8082
expect "no cors header without an origin" "$(curl -s -D - -o /dev/null "$W/version" | grep -ci '^access-control-allow-origin')" 0
expect "update: a page elsewhere can't start one" "$(code -X POST -H 'Origin: http://evil.example' "$W/update")" 403

S=$W/settings
ver() { curl -s -D - -o /dev/null "$S" | tr -d '\r' | sed -n 's/^x-settings-version: //Ip'; }
expect "settings: version 0 while nothing is stored" "$(ver)" 0
expect "settings: saved from version 0" "$(code --data-binary '{"a":1}' "$S?v=0")" 200
v1=$(ver)
expect "settings: saved from an old version: 409 with what's stored" "$(curl -s -w ' %{http_code}' --data-binary '{"a":2}' "$S?v=0")" '{"a":1} 409'
expect "settings: saved from the current version" "$(code --data-binary '{"a":2}' "$S?v=$v1")" 200
expect "settings: no json object, 400" "$(code --data-binary '[1]' "$S")" 400
expect "settings: what's stored stays" "$(curl -s "$S")" '{"a":2}'
expect "settings: the version read from v= itself, not from another parameter's end" \
  "$(code --data-binary '{"a":3}' "$S?v=$(ver)&x=v=1")" 200
# three devices saving from the same version at once: one gets through, the others are told
v=$(ver)
expect "settings: of saves at once from one version only one gets through" \
  "$(for i in 1 2 3; do (code --data-binary "{\"p\":$i}" "$S?v=$v" && echo) & done | sort | tr '\n' ' ')" '200 409 409 '
expect "settings: its version readable from another origin" \
  "$(curl -s -D - -o /dev/null -H 'Origin: http://192.168.178.20:8082' "$S" | tr -d '\r' | sed -n 's/^access-control-expose-headers: //Ip')" \
  X-Settings-Version

kept=$'enabled 1\nhandstop 19:00\npause 2026-01-01 all\ntz <+0100>-1<+0200>-2,M3.5.0/2,M10.5.0/3\nplan 1,2 07:30 a_b-c end=09:00 dark=1 sunset=1 fresh=1\nplan 3 08:00 angle=-45\nplan 4 23:59 end=00:00'
expect "schedule: lines it doesn't know are left out" "$(printf '%s\nfoo 1\n' "$kept" | curl -s --data-binary @- "$W/schedule")" "$kept"
sv() { curl -s -D - -o /dev/null "$W/schedule" | tr -d '\r' | sed -n 's/^x-schedule-version: //Ip'; }
expect "schedule: saved from an old version: 409" "$(code --data-binary "$kept" "$W/schedule?v=1-1")" 409
expect "schedule: saved from the version read" "$(code --data-binary "$kept" "$W/schedule?v=$(sv)")" 200
expect "schedule: saved without a version" "$(code --data-binary "$kept" "$W/schedule")" 200
expect "schedule: its version readable from another origin" \
  "$(curl -s -D - -o /dev/null -H 'Origin: http://192.168.178.20:8082' "$W/schedule" | tr -d '\r' | sed -n 's/^access-control-expose-headers: //Ip')" \
  X-Schedule-Version
# a line it knows that doesn't fit: nothing saved, the app says so
for l in 'plan 1 10:00; rm -rf /' 'plan 8 10:00' 'plan 1 10:00 $(id)' 'plan 1 24:00' 'plan 1 10:00 end=25:00' 'handstop 9:00' \
  'handstop 24:30' 'plan 3 08:00 angle=1000' 'minbattery 1000' 'tz Europe/Berlin' 'tz <+0100>-1;id' 'pause 2026-01-01 a$b'; do
  expect "schedule: $l turned down" "$(printf '%s\n%s\n' "$kept" "$l" | curl -s -w ' %{http_code}' --data-binary @- "$W/schedule" | tr -d '\n')" \
    "bad ${l%% *} 400"
done
expect "schedule: times without the zone turned down" "$(curl -s -w ' %{http_code}' --data-binary $'enabled 1\nplan 1 10:00' "$W/schedule" | tr -d '\n')" \
  'no tz 400'
expect "schedule: and it's as it was" "$(curl -s "$W/schedule")" "$kept"
expect "schedule: a page elsewhere can't change it" "$(code -H 'Origin: http://evil.example' --data-binary 'enabled 0' "$W/schedule")" 403
expect "schedule: and it's as it was" "$(curl -s "$W/schedule")" "$kept"
docker exec mbt-web sh -c 'echo "100 2000000000 end front" > /data/run.state && : > /data/run.due.100'
expect "schedule: when the run going on goes home" "$(curl -s "$W/schedule?run")" "2000000000 end"
docker exec mbt-web rm /data/run.due.100
expect "schedule: nothing once that's done" "$(curl -s "$W/schedule?run")" ""
docker exec mbt-web rm /data/run.state
# a connection that breaks off: curl gives up waiting for the rest it said would come
broken() { curl -s -o /dev/null -m 2 -H 'Content-Length: 1000' --data-binary "$2" "$1"; sleep 1; }
broken "$W/schedule" 'enabled 0'
expect "schedule: a body that broke off leaves it as it was" "$(curl -s "$W/schedule")" "$kept"
# each has its own size: 20000 bytes for the schedule, 10000 for the settings of the mower
big() { head -c "$2" /dev/zero | tr '\0' x | code --data-binary @- "$1"; }
expect "schedule: a body past its size is turned down" "$(big "$W/schedule" 20001) $(curl -s "$W/schedule")" "413 $kept"
expect "schedule: one up to it is taken" \
  "$(printf '%s\n%s' "$kept" "$(head -c 15000 /dev/zero | tr '\0' x)" | curl -s --data-binary @- "$W/schedule")" "$kept"
expect "schedule: switched off without a zone, no times in it" "$(curl -s --data-binary 'enabled 0' "$W/schedule")" 'enabled 0'

P=$W/params
body=$'enabled 1\n/mower_logic/tool_width 0.15\n/mower_logic/dock_at_sunset true\n/mower_logic/outline_count 2.5\n/mower_logic/tool_width 5\n/mower_logic/ignore_emergency true\n/other/x 1\n/mower_logic/outline_count 1e9\n/mower_logic/e $(id)'
kept=$'enabled 1\n/mower_logic/tool_width 0.15\n/mower_logic/dock_at_sunset true'
expect "params: only the app's settings inside their range are kept" "$(curl -s --data-binary "$body" "$P")" "$kept"
broken "$P" 'enabled 0'
expect "params: a body that broke off leaves them as they were" "$(curl -s "$P")" "$kept"
expect "params: a body past their size is turned down" "$(big "$P" 10001) $(curl -s "$P")" "413 $kept"
s=$(curl -s "$S")
broken "$S" '{"a":{"b":1}'
expect "settings: a body that broke off leaves them as they were" "$(curl -s "$S")" "$s"

B=$W/backups
expect "backups: one made by hand" "$(code --data-binary '{"areas":[]}' "$B?name=mine&areas=0")" 200
# 49 more made by hand, straight into the volume: the next one is turned down, the automatic ones before a save aren't
docker exec mbt-web sh -c 'cd /data/backups && for i in $(seq 49); do printf "x\n0\n0\n" > 100$i-1.meta; echo | gzip > 100$i-1.json.gz; done'
expect "backups: at most 50 made by hand" "$(curl -s -w ' %{http_code}' --data-binary '{"areas":[]}' "$B?name=more" | tr -d '\n')" \
  "at most 50 backups made by hand 409"
expect "backups: the automatic ones still go" "$(code --data-binary '{"areas":[]}' "$B?name=auto&auto=1")" 200
expect "backups: the list says how many are kept" "$(curl -s -D - -o /dev/null "$B" | tr -d '\r' | sed -n 's/^x-backups-keep: //Ip')" \
  'auto=30 hand=50'
expect "backups: nothing left half written" "$(docker exec mbt-web sh -c 'ls /data/backups | grep -c tmp')" 0
broken "$B?name=cut&auto=1" '{"areas":['
expect "backups: a body that broke off isn't kept" "$(curl -s "$B" | grep -c '"name":"cut"')" 0
bid() { sed -n 's/.*"id":"\([0-9-]*\)".*/\1/p'; }
id=$(curl -s --data-binary '{"areas":[1]}' "$B?name=load&auto=1" | bid)
expect "backups: one loaded" "$(curl -s "$B?id=$id")" '{"areas":[1]}'
curl -s -o /dev/null -X POST "$B?action=delete&id=$id"
expect "backups: one deleted" "$(code "$B?id=$id")$(curl -s "$B" | grep -c '"name":"load"')" 4040
# 60 characters of two bytes kept whole, a byte limit that falls into a character doesn't leave half of it
meta() { docker exec mbt-web sed -n 1p "/data/backups/$1.meta"; }
id=$(curl -s --data-binary '{"areas":[]}' "$B?name=$(printf '%%C3%%A4%.0s' $(seq 60))&auto=1" | bid)
expect "backups: a name of 60 umlauts kept whole" "$(meta "$id")" "$(printf 'ä%.0s' $(seq 60))"
long=$(printf 'a%.0s' $(seq 239))
id=$(curl -s --data-binary '{"areas":[]}' "$B?name=$long%C3%A4&auto=1" | bid)
expect "backups: a name cut without half a character at its end" "$(meta "$id")" "$long"
# 30 automatic ones made with a clock ahead, then it went back: the ones made first go, not the ones with earlier times
old=$(curl -s "$B" | grep -o '"id":"[0-9-]*","t":[0-9]*,"name":"auto"' | bid)
docker exec mbt-web sh -c 'cd /data/backups && for i in $(seq 30); do printf "x\n0\n1\n%s\n" $((100 + i)) > $((2000000000 + i))-1.meta; echo | gzip > $((2000000000 + i))-1.json.gz; done'
id=$(curl -s --data-binary '{"areas":[]}' "$B?name=new&auto=1" | bid)
expect "backups: the one just made is kept" "$(code "$B?id=$id")" 200
expect "backups: the oldest automatic one goes" "$(code "$B?id=$old")" 404
curl -s -o /dev/null --data-binary '{"areas":[]}' "$B?name=newer&auto=1"
expect "backups: the one made before it stays, its time earlier than the others'" "$(code "$B?id=$id")" 200
expect "backups: the first of the clock ahead went instead" "$(code "$B?id=2000000001-1")" 404
expect "backups: as many automatic ones left as the list says" \
  "$(docker exec mbt-web sh -c 'awk "FNR == 3 && \$0 == 1 { n++ } END { print n + 0 }" /data/backups/*.meta')" 30
# one damaged on the disk (a power cut) isn't handed out as if whole
docker exec mbt-web sh -c "head -c 10 /data/backups/$id.json.gz > /tmp/d && cat /tmp/d > /data/backups/$id.json.gz"
expect "backups: a damaged one is told as such" "$(curl -s -w ' %{http_code}' "$B?id=$id" | tr -d '\n')" 'damaged 500'

N=$W/notify
curl -s -o /dev/null --data-binary $'server https://ntfy.invalid\ntopic mbt-test\ntoken secret-token-1\nenabled 1' "$N"
got=$(curl -s "$N")
grep -q secret <<< "$got" && bad "notify: the token isn't handed out" "$got" || ok "notify: the token isn't handed out"
grep -q '^token set$' <<< "$got" && ok "notify: it says there is one" || bad "notify: it says there is one" "$got"
curl -s -o /dev/null --data-binary $'server https://ntfy.invalid\ntopic mbt-test\nenabled 1' "$N"
expect "notify: a save without the token keeps it" "$(docker exec mbt-web sed -n 's/^token //p' /data/notify.conf)" secret-token-1
expect "notify: a token that doesn't fit is turned down, the saved one stays" \
  "$(curl -s -w ' %{http_code}' --data-binary $'topic mbt-test\ntoken a b' "$N" | tr -d '\n') $(docker exec mbt-web sed -n 's/^token //p' /data/notify.conf)" \
  'bad token 400 secret-token-1'
curl -s -o /dev/null --data-binary $'server https://elsewhere.invalid\ntopic mbt-test\nenabled 1' "$N"
expect "notify: a save for another server without a token drops it" "$(docker exec mbt-web grep -c '^token' /data/notify.conf)" 0
curl -s -o /dev/null --data-binary $'topic mbt-test\ntoken tk_a.b~c+d/e=\nurl http://[fd12::1]:8082\nnew_thing 1' "$N"
expect "notify: a bearer token, an IPv6 address and a setting it doesn't know (left out)" \
  "$(docker exec mbt-web sh -c 'sed -n "s/^token //p; s/^url //p" /data/notify.conf; grep -c new_thing /data/notify.conf')" \
  $'http://[fd12::1]:8082\ntk_a.b~c+d/e=\n0'
expect "notify: an address with a query is turned down" \
  "$(curl -s -w ' %{http_code}' --data-binary $'topic mbt-test\nurl http://mower:8082/?a=1' "$N" | tr -d '\n')" 'bad url 400'
curl -s -o /dev/null --data-binary $'topic mbt-test\ntoken -' "$N"
expect "notify: token - drops it" "$(docker exec mbt-web grep -c '^token' /data/notify.conf)" 0
# phones sign up over https, not to the mower itself
web_ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' mbt-web)
for a in http://ntfy.invalid/upA https://127.0.0.1:8080/cgi-bin/update https://localhost/x 'https://[::1]/x' https://169.254.1.1/x \
  "https://$(docker exec mbt-web hostname)/x" "https://$web_ip:8080/x" "https://$web_ip/x"; do
  expect "notify: no phone at $a" "$(curl -s --data-binary "$a" "$N?push-add")" 'bad address'
done
expect "notify: a phone signed up" "$(curl -s --data-binary 'https://ntfy.invalid/upB?up=1' "$N?push-add")" ok
got=$(curl -s "$N")
expect "notify: told by the start of its address's sha256, not the address" \
  "$(grep -c upB <<< "$got") $(grep '^push ' <<< "$got")" "0 push $(printf %s 'https://ntfy.invalid/upB?up=1' | sha256sum | cut -c1-16)"
docker exec mbt-web sh -c 'echo "push https://ntfy.invalid/upA?up=1" > /data/notify.conf'
expect "notify: a phone that's the only line goes" \
  "$(curl -s --data-binary 'https://ntfy.invalid/upA?up=1' "$N?push-remove") $(docker exec mbt-web cat /data/notify.conf | wc -l)" "ok 0"

# a full disk leaves the totals as they were
got=$(docker run --rm --label "$LABEL" --tmpfs /s:size=16k --entrypoint sh "$IMAGE" -c '
  printf "1000 50.0 10.0 5.0 3 1699995600 1.0 1.0 1.0 1\n" > /s/state
  dd if=/dev/zero of=/s/fill bs=1k count=64 2> /dev/null
  echo "1700000000 t/robot_state/json {}" | HOURS=/tmp/hours STATE=/s/state awk -f /stats.awk
  cat /s/state; ls /s | tr "\n" " "')
expect "stats: a full disk keeps the totals" "$got" "1000 50.0 10.0 5.0 3 1699995600 1.0 1.0 1.0 1
fill state "
docker exec mbt-web sh -c 'mkdir -p /data/stats && printf "blade 80 0 0\nclean 200 0 0\n" > /data/stats/maint &&
  printf "blade 0\nclean 0\n" > /data/stats/reminded'
expect "stats: a part given other hours is told about again once due by them" \
  "$(code -X POST "$W/stats?due=blade&h=100") $(docker exec mbt-web cat /data/stats/reminded)" "200 clean 0"

# the recorder's broker gone: what came since its last save is kept, its sampler ends with its sleep
for _ in $(seq 20); do docker exec mbt-web test -s /data/sensors.tsv && break; sleep 1; done
# (the first may be saved right away, the next within a minute only at the end)
docker exec mbt-mq mosquitto_pub -h localhost -t web/sensors/mbt_first/data -m 1
docker exec mbt-mq mosquitto_pub -h localhost -t web/sensors/mbt_test/data -m 1.5
sleep 1
docker exec mbt-web pkill -f '^mosquitto_sub -h [^ ]* -p [0-9]* -t web/sensors/'
for _ in $(seq 5); do docker exec mbt-web grep -q '^mbt_test' /data/sensors.tsv && break; sleep 1; done
expect "recorder: the last values kept when the broker goes" "$(docker exec mbt-web grep -c '^mbt_test' /data/sensors.tsv)" 1
expect "recorder: no sleep of its sampler left" "$(docker exec mbt-web sh -c 'ps -o ppid,args | awk "\$1 == 1 && \$2 == \"sleep\" && \$3 == 60"' | wc -l)" 0

docker exec mbt-web sh -c 'mkdir -p /data/gpslog && echo "1793644779.0 MOWING 1.200 3.400 0.020 -60" > /data/gpslog/20261103.log'
expect "gpslog: a cell of 0 cm is taken as 10" "$(curl -s "$W/gpslog?cells=0" | head -n1 | cut -d' ' -f1-3)" "12 34 1"
# one adding up the cells at a time: another waits for it
docker exec -d mbt-web sh -c 'exec 8> /tmp/gpslog.cells.lock && flock 8 && sleep 4'
sleep 1
# (its headers come first)
expect "gpslog: the cells added up one at a time" "$(curl -s -m 2 "$W/gpslog?cells=20" | wc -c)" 0
sleep 3
expect "gpslog: and the next once that's done" "$(curl -s "$W/gpslog?cells=20" | head -n1 | cut -d' ' -f1-3)" "6 17 1"

# a full disk leaves the push messages' settings and the parts' hours as they were (only httpd, the other services
# would end the container)
docker run -d --name mbt-full --label "$LABEL" --network "$NET" -p 127.0.0.1::8080 --tmpfs /data:size=1m,mode=1777 \
  --entrypoint httpd "$IMAGE" -f -p 8080 -h /www > /dev/null
F=http://127.0.0.1:$(docker port mbt-full 8080 | head -n1 | sed 's/.*://')/cgi-bin
for _ in $(seq 40); do curl -sf "$F/version" > /dev/null && break; sleep 0.5; done
curl -s -o /dev/null --data-binary $'server https://ntfy.invalid\ntopic mbt-full\ntoken t1\nenabled 1' "$F/notify"
curl -s -o /dev/null --data-binary 'https://ntfy.invalid/upA?up=1' "$F/notify?push-add"
docker exec mbt-full sh -c 'mkdir -p /data/stats && printf "blade 80 0 0\n" > /data/stats/maint'
before=$(docker exec mbt-full sh -c 'cat /data/notify.conf /data/stats/maint')
docker exec mbt-full sh -c 'dd if=/dev/zero of=/data/fill bs=4k 2> /dev/null; true'
expect "full disk: a phone not signed up" "$(curl -s --data-binary 'https://ntfy.invalid/upB?up=1' "$F/notify?push-add")" 'not saved'
expect "full disk: nor one taken off" "$(curl -s --data-binary 'https://ntfy.invalid/upA?up=1' "$F/notify?push-remove")" 'not saved'
expect "full disk: the settings not saved" \
  "$(code --data-binary $'server https://ntfy.invalid\ntopic mbt-full2\nenabled 1' "$F/notify") $(code -X POST "$F/stats?due=blade&h=100")" '500 200'
expect "full disk: and all as it was" "$(docker exec mbt-full sh -c 'cat /data/notify.conf /data/stats/maint')" "$before"

# httpd killed starts again after a pause
docker exec mbt-web pkill httpd
sleep 2
expect "httpd killed is gone first" "$(code "$W/version")" 000
for _ in $(seq 30); do curl -sf "$W/version" > /dev/null && break; sleep 1; done
expect "httpd killed is back after a pause" "$(code "$W/version")" 200

# logs grown too long, cut to size by the next start
docker exec mbt-web sh -c 'mkdir -p /data/stats && seq 10050 > /data/stats/hours && seq 2050 > /data/battery.log && seq 4050 > /data/battery-health.log'
t0=$(date +%s)
docker stop mbt-web > /dev/null
expect "it stops right away, not after docker's 10 s" "$(($(date +%s) - t0 < 5))" 1
docker start mbt-web > /dev/null
sizes() { docker exec mbt-web sh -c 'wc -l < /data/stats/hours; wc -l < /data/battery.log; wc -l < /data/battery-health.log' | tr '\n' ' '; }
for _ in $(seq 30); do [ "$(sizes)" = '10000 2000 4000 ' ] && break; sleep 1; done
expect "the logs in /data kept to their size" "$(sizes)" '10000 2000 4000 '

# --- the count, to a counter of the test's own (it notes what it got) and an updater that answers ---

docker run -d --name mbt-counter --label "$LABEL" --network "$NET" -v "$PWD/test/counter:/c:ro" \
  --entrypoint httpd "$IMAGE" -f -p 8080 -h /c > /dev/null
COUNTER=MOWBITE_COUNT_URL=http://mbt-counter:8080/cgi-bin/count
BATCH=
start count "$(state)" '' RUN=/count.sh "$COUNTER"
start countupd "$(state)" '' RUN=/count.sh "$COUNTER" UPDATER_URL=http://mbt-counter:8080
start countsim "$(state)" '' RUN=/count.sh "$COUNTER" 'METHODS={"jsonrpc":"2.0","result":["sim.reset"],"id":"@ID@"}'
start countos "$(state)" '' RUN=/count.sh "$COUNTER" 'METHODS={"jsonrpc":"2.0","result":["system.info"],"id":"@ID@"}' \
  'INFO={"jsonrpc":"2.0","result":{"name":"mowbite-os"},"id":"@ID@"}'
start countoff "$(state)" '' RUN=/count.sh "$COUNTER"
docker exec mbt-countoff sh -c 'echo "enabled 0" > /data/count.conf'
docker exec mbt-count sh -c 'echo "{\"version\":\"1.5.0-beta.6\",\"level\":6}" > /www/version.json'
sleep 3
got() { docker exec mbt-counter cat /tmp/got 2> /dev/null; }
for c in countupd countsim countos countoff count; do docker exec "mbt-$c" /count.sh once; done
id=$(docker exec mbt-count cat /data/count.id)
expect "count: a random ID of 32 hex" "$(grep -Ecx '[0-9a-f]{32}' <<< "$id")" 1
expect "count: only the mower nothing else counts reports, with its five fields" "$(got)" \
  "{\"id\":\"$id\",\"system\":\"app\",\"platform\":\"openmower\",\"version\":\"1.5.0-beta.6\",\"channel\":\"beta\"}"
expect "count: under 512 bytes" "$(($(got | wc -c) < 512))" 1
expect "count: switched off, no ID is made" "$(docker exec mbt-countoff ls /data/count.id 2> /dev/null)" ''
docker exec mbt-count /count.sh once
expect "count: once a day" "$(got | wc -l)" 1
docker exec mbt-count sh -c 'echo 2000-01-01 > /data/count.day'
docker exec mbt-count /count.sh once
expect "count: the next day again, with the same ID" "$(got | sed -n 2p | grep -c "\"id\":\"$id\"")" 1
docker exec -u root mbt-count mv /usr/bin/openssl /usr/bin/openssl.away
docker exec mbt-count sh -c 'echo 2000-01-01 > /data/count.day'
docker exec mbt-count /count.sh once
expect "count: nothing without openssl (no certificate check)" "$(got | wc -l)" 2
docker exec -u root mbt-count mv /usr/bin/openssl.away /usr/bin/openssl
# OpenMower's mode, passed on to the updater as it's sent, nothing else as a mode
to_updater() {
  docker exec mbt-countupd sh -c 'printf "%s" "$2" | REQUEST_METHOD=POST QUERY_STRING=$1 CONTENT_LENGTH=${#2} /www/cgi-bin/update | tail -n 1' - "$1" "$2"
}
expect "updater: a mode is passed on" "$(to_updater mode 'automatic_mode 2')" ok
expect "updater: an empty one and one too long aren't" "$(to_updater mode '') $(to_updater mode "$(printf '%0201d' 0)")" 'bad bad'
expect "updater: it got the one line" "$(docker exec mbt-counter cat /tmp/sent)" 'mode: automatic_mode 2'
expect "updater: whether OpenMower is paused is asked" "$(to_updater held '') $(docker exec mbt-counter tail -n 1 /tmp/sent)" 'ok held: '
# off holds for both: an updater's off stays once it's gone, a new updater is switched off once
upd() { docker exec mbt-counter sh -c "$1"; }
look() { docker exec mbt-countupd /count.sh once; docker exec mbt-countupd cat /data/count.conf 2> /dev/null || echo unset; }
was=$(got | wc -l)
expect "count: an updater that counts leaves the switch as it is" "$(look)" unset
upd 'echo 0 > /tmp/count'
expect "count: an updater's off is taken over" "$(look)" 'enabled 0'
upd ': > /tmp/gone'
expect "count: and stays without the updater, nothing sent" "$(look) $(got | wc -l)" "enabled 0 $was"
upd 'rm /tmp/gone; echo 1 > /tmp/count; : > /tmp/sent'
expect "count: a new updater is switched off" "$(look) $(upd 'cat /tmp/count /tmp/sent')" $'enabled 0 0\nconf: count 0'
upd 'echo 1 > /tmp/count'
expect "count: once, on again there was the owner" "$(look) $(upd 'cat /tmp/count')" 'enabled 0 1'
docker exec mbt-countupd sh -c 'printf "enabled 1" | REQUEST_METHOD=POST CONTENT_LENGTH=9 /www/cgi-bin/count' > /dev/null
expect "count: switched on again nothing is left of it" "$(docker exec mbt-countupd ls /data | grep -c 'count\.\(told\|id\)')" 0
docker stop mbt-counter > /dev/null
docker exec mbt-count sh -c 'echo 2000-01-01 > /data/count.day'
docker exec mbt-count /count.sh once
expect "count: a report that fails waits for tomorrow" "$(docker exec mbt-count cat /data/count.day)" "$(date -u +%F)"

# --- https from the container: wget checks the certificate (through openssl), against a server of the test's own ---
docker exec mbt-count sh -c 'cd /tmp &&
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout ca.key -out ca.pem -days 2 -subj /CN=mbt-ca &&
  openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout s.key -out s.csr -subj /CN=localhost &&
  echo subjectAltName=DNS:localhost > ext &&
  openssl x509 -req -in s.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out s.pem -days 2 -extfile ext' > /dev/null 2>&1
docker exec -d mbt-count openssl s_server -quiet -accept 8443 -cert /tmp/s.pem -key /tmp/s.key -www
sleep 1
tls() { docker exec mbt-count sh -c "$1 wget -q -T 5 -O /dev/null $2" > /dev/null 2>&1 && echo taken || echo refused; }
expect "tls: a certificate of an unknown CA is refused" "$(tls '' https://localhost:8443/)" refused
expect "tls: the same with its CA known is taken" "$(tls SSL_CERT_FILE=/tmp/ca.pem https://localhost:8443/)" taken
expect "tls: a name other than the certificate's is refused" "$(tls SSL_CERT_FILE=/tmp/ca.pem https://127.0.0.1:8443/)" refused
expect "tls: the CA certificates are in the image" "$(docker exec mbt-count sh -c 'test -s /etc/ssl/certs/ca-certificates.crt && echo yes')" yes

# (a new port since its restart above)
K=http://127.0.0.1:$(docker port mbt-web 8080 | head -n1 | sed 's/.*://')/cgi-bin/count
expect "count: on from the start" "$(curl -s "$K")" 'enabled 1'
docker exec mbt-web sh -c 'echo 0123456789abcdef0123456789abcdef > /data/count.id'
expect "count: something else is turned down, it stays on" "$(code --data-binary 'enabled 2' "$K") $(curl -s "$K")" '400 enabled 1'
expect "count: switched off" "$(curl -s --data-binary 'enabled 0' "$K")" 'enabled 0'
expect "count: off deletes the ID" "$(docker exec mbt-web ls /data/count.id 2> /dev/null)" ''
expect "count: on again" "$(curl -s --data-binary 'enabled 1' "$K")" 'enabled 1'
expect "count: not from a second copy (MOWBITE_SCHEDULER=off)" "$(docker exec mbt-web ps -o args | grep -c '[c]ount.sh')" 0

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
