#!/bin/sh
# switches the blade of mowing by hand on OpenMower off once the app that switched it on isn't heard any more, when and
# how often bladewatch.awk decides. nothing else is ever sent to the mower from here, and nothing of what the app says.
# not on MowBite OS
. /broker.sh
. /openmower.sh
export ARMED=/data/blade.armed UPTIME=/proc/uptime OS_FILES="/tmp/os /data/os"
BOOT=$(cat /proc/sys/kernel/random/boot_id)
# ends each message for bladewatch.awk, nobody else knows it
END=$(od -An -N8 -tx4 /dev/urandom | tr -d ' ')
export BOOT END

while :; do
  host=$(find_broker)
  if [ -n "$host" ]; then
    # (the scheduler asks otherwise)
    [ "$MOWBITE_SCHEDULER" != off ] || os_does "$host" params &
    mosquitto_sub -h "$host" -p "$PORT" -k 5 -F "%r %t %p $END" \
      -t "${MOWER_MQTT_PREFIX}$TOPIC_BLADE_KEEP" -t "${MOWER_MQTT_PREFIX}$TOPIC_ACTIONS" -t "${MOWER_MQTT_PREFIX}$TOPIC_ROBOT_STATE" \
      -t "${MOWER_MQTT_PREFIX}$TOPIC_VERSION" |
      awk -f /bladewatch.awk | while read -r what id; do
      # (each on its own and not for long: one that hangs holds no later one up, nor comes after the next blade on)
      case $what in
      # the mower's software started: which one it is now is asked at once
      started) os_ask "$host" & ;;
      off) timeout 2 mosquitto_pub -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_ACTION" -m "$ACTION_BLADE_OFF" 2>/dev/null & ;;
      told)
        echo "$(date '+%F %T') blade off: the app that switched it on wasn't heard any more"
        timeout 5 mosquitto_pub -h "$host" -p "$PORT" -r -t "${MOWER_MQTT_PREFIX}$TOPIC_BLADE_OFF" -m "{\"id\":\"$id\"}" 2>/dev/null &
        ;;
      esac
    done
  fi
  sleep 5
done
