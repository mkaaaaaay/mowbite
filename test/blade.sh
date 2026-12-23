#!/bin/sh
# one case of the blade's watch in test/run.sh, in a MowBite container: a pretend OpenMower in recording mode, the watch
# (/bladewatch.sh) and then $STEPS, shell with what's below. the mower notes each off it gets in /tmp/offs, the first
# $DEAF of them don't reach its blade. $OS_KNOWN: what the container knows of MowBite OS (/data/os)
pub() {
  t=$1
  shift
  mosquitto_pub -h "$MOWER_MQTT_HOST" -t "$MOWER_MQTT_PREFIX$t" "$@" 2>/dev/null
}
# the blade on (1) or off (0), by whomever
blade() {
  echo "$1" > /tmp/blade
  pub actions/json -r -m "[{\"action_id\":\"mower_logic:area_recording/start_manual_mowing\",\"action_name\":\"Start Manual Mowing\",\"enabled\":$((1 - $1))},{\"action_id\":\"mower_logic:area_recording/stop_manual_mowing\",\"action_name\":\"Stop Manual Mowing\",\"enabled\":$1}]"
}
# the app: heard for $1 seconds with the id $2
app() {
  n=0
  while [ "$n" -lt "$1" ]; do
    pub mowbite/blade/keep -m "$2"
    sleep 1
    n=$((n + 1))
  done
}
# how it is now, for the test to look at later: the blade and how many offs came
now() { echo "$(cat /tmp/blade) $(wc -l < /tmp/offs)" > /tmp/now; }
watch_on() {
  setsid /bladewatch.sh >> /tmp/watch.log 2>&1 &
  echo $! > /tmp/watch.pid
  sleep 2
}
watch_off() { kill -9 "-$(cat /tmp/watch.pid)"; }

[ -z "$OS_KNOWN" ] || echo "$OS_KNOWN" > /data/os
: > /tmp/offs
blade 0
while :; do
  pub robot_state/json -m '{"battery_percentage":0.8,"current_state":"AREA_RECORDING","emergency":0}'
  sleep 1
done &
mosquitto_sub -h "$MOWER_MQTT_HOST" -t "${MOWER_MQTT_PREFIX}action" | while read -r a; do
  echo "$a" >> /tmp/offs
  [ "$(wc -l < /tmp/offs)" -gt "${DEAF:-0}" ] && [ "$a" = mower_logic:area_recording/stop_manual_mowing ] && blade 0
done &
watch_on
eval "$STEPS"
: > /tmp/done
sleep 600
