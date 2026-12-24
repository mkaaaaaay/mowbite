#!/bin/sh
# OpenMower doesn't store what an app sets with params.set, after its restart the values of its yaml are back. the
# app hands what's set in it to params.cgi (/data/params.txt), and the ones the mower has differently are set again, only
# the ones the app offers (params.list): right after OpenMower started, in automatic mode by its file it may set off, and
# every minute. the mowing direction is left alone while a start of the schedule has turned it (scheduler.sh keeps the
# one before in /data/angle.normal and sets it back). MowBite OS keeps what's set itself (and caps it): nothing set again
# there
. /broker.sh
. /openmower.sh
F=/data/params.txt
NORMAL=/data/angle.normal
# OpenMower started a moment ago
STARTED=/tmp/params.started

kept() { [ -f "$F" ] && [ "$(sed -n 's/^enabled //p' "$F" | head -n1)" != 0 ] && grep -q '^/' "$F"; }

# what the mower has otherwise than it's kept, for params.set. $1: its params
wrong() {
  kept || return
  skip=""
  [ -f "$NORMAL" ] && skip=$PARAM_MOW_ANGLE_OFFSET
  awk -f /params.awk /params.list "$F" | grep '^/' | while read -r name want; do
    [ "$name" = "$skip" ] && continue
    has=$(printf '%s' "$1" | grep -o "\"$name\" *: *[^,}]*" | head -n1 | sed 's/^[^:]*: *//' | tr -d ' ')
    # a mower that doesn't have it: asking for it would fail the whole call
    [ -z "$has" ] && continue
    same=$(awk -v a="$has" -v b="$want" 'BEGIN {
      if (a ~ /^(true|false)$/ || b ~ /^(true|false)$/) print (a == b)
      else { d = a - b; print (d < 0.000001 && d > -0.000001) } }')
    [ "$same" = 1 ] || printf '"%s":%s,' "$name" "$want"
  done
}

# sets again what the mower ($2: its params) has otherwise. $1: the seconds before each try
again() {
  for s in $1; do
    sleep "$s"
    set=$(wrong "$2")
    [ -n "$set" ] || return
    mower_rpc "$host" "$RPC_SET_PARAMS" "{\"params\":{${set%,}}}" 15 | grep -q '"result"' && break
  done
  rm -f "$STARTED"
}

while :; do
  host=""
  if kept; then host=$(find_broker); else sleep 50; fi
  if [ -z "$host" ]; then
    sleep 5
    continue
  fi
  # its params as the broker has them come first, once a minute that way. later ones only right after a start: somebody
  # else may have set them, or the app, which keeps them a moment later
  first=1
  mosquitto_sub -F '%r %t %p' -h "$host" -p "$PORT" -t "${MOWER_MQTT_PREFIX}$TOPIC_PARAMS" -t "${MOWER_MQTT_PREFIX}$TOPIC_VERSION" -W 60 2>/dev/null |
    while read -r retained topic now; do
      case $topic in *"$TOPIC_VERSION")
        [ "$retained" = 1 ] || : > "$STARTED"
        continue
        ;;
      esac
      # (its params come a little before it takes the call)
      if [ -n "$(find "$STARTED" -mmin -3 2>/dev/null)" ]; then tries='0 1 2 4 8 16'; elif [ -n "$first" ]; then tries=2; else continue; fi
      first=""
      os_does "$host" params || again "$tries" "$now"
    done
  sleep 1
done
