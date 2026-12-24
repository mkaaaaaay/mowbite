#!/bin/sh
# the count of mowers with MowBite at count.mowbite.com, only where nothing else counts this mower: no MowBite Updater
# answers (it sends with MowBite's version itself), not MowBite OS (the same), not a simulator. at most once a UTC day
# a random ID, "app", "openmower", this version and its channel. a report that fails isn't sent again. switched off
# (count.cgi) it sends nothing and the ID is gone. off holds for the updater too, whichever was switched off first, only
# the owner switches on. "count.sh once": one look right away, for the tests
. /broker.sh
. /openmower.sh
. /updater.sh
URL=${MOWBITE_COUNT_URL:-https://count.mowbite.com/v1/report}
C=/data/count.conf
ID=/data/count.id
DAY=/data/count.day
# the updater there now has the off (count.cgi clears it when switched on)
TOLD=/data/count.told

on() { ! grep -qx 'enabled 0' "$C" 2>/dev/null; }

# fails when no updater answers. one switched off switches this count off for good, also once that updater is gone.
# with this one off a new updater is switched off, once: on again after that was the owner
agree() {
  u=$(updater)/cgi-bin/updater
  s=$(wget -q -T 10 -O - "$u" 2>/dev/null) || { rm -f "$TOLD"; return 1; }
  case $s in
  *'"count":0'*)
    if on; then echo 'enabled 0' > "$C.$$" && mv "$C.$$" "$C" && rm -f "$ID"; fi
    on || : > "$TOLD"
    ;;
  *'"count":1'*)
    on || [ -e "$TOLD" ] ||
      [ "$(wget -q -T 10 -O - --header 'Content-Type: application/json' --post-data 'count 0' "$u?conf" 2>/dev/null)" != ok ] || : > "$TOLD"
    ;;
  esac
}

# the mower answers as OpenMower outside a simulator
openmower() {
  host=$(find_broker)
  [ -n "$host" ] || return 1
  m=$(mower_rpc "$host" "$RPC_METHODS" '[]' 10 | tr -d ' \t\n')
  [ -n "$m" ] || return 1
  case $m in *'"sim.'*) return 1 ;; esac
  ! os_does "$host" params
}

# the channel by the version: 1.5.0 release, 1.5.0-beta.6 beta, 1.5.0-preview.3 preview, anything else dev
channel() {
  case $1 in
  *-*-*) echo dev ;;
  *-beta.* | *-rc.*) echo beta ;;
  *-preview.*) echo preview ;;
  *-*) echo dev ;;
  *) echo release ;;
  esac
}

report() {
  agree && return
  on || return
  # without openssl busybox wget would send without checking the certificate
  command -v openssl > /dev/null || return
  today=$(date -u +%F)
  [ "$(cat "$DAY" 2>/dev/null)" != "$today" ] || return
  v=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' /www/version.json | tr -cd '0-9A-Za-z.+-' | cut -c1-40)
  [ -n "$v" ] || return
  openmower && on || return
  if ! grep -Eqx '[0-9a-f]{32}' "$ID" 2>/dev/null; then
    (umask 077 && od -An -N16 -tx1 /dev/urandom | tr -d ' \n' > "$ID.$$" && mv "$ID.$$" "$ID") || return
  fi
  # the day first: a failed report waits for tomorrow
  echo "$today" > "$DAY" || return
  wget -q -T 15 -O /dev/null --header 'Content-Type: application/json' \
    --post-data "{\"id\":\"$(cat "$ID")\",\"system\":\"app\",\"platform\":\"openmower\",\"version\":\"$v\",\"channel\":\"$(channel "$v")\"}" \
    "$URL" 2>/dev/null
}

if [ "${1:-}" = once ]; then
  report
  exit
fi
# a while after the start (not from a container that's only up for a moment), then every 6 hours. switched off, a new
# updater hears it within 10 minutes
n=0
while sleep 600; do
  if [ "$n" = 0 ]; then report; elif ! on && [ ! -e "$TOLD" ]; then agree; fi
  n=$(((n + 1) % 36))
done
