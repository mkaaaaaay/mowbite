#!/bin/sh
# the switch of count.sh: "enabled 1" (also while nothing is saved) or "enabled 0". POST "enabled 0" deletes the ID at
# once, a new one is made when it's switched on again
. /origin.sh
C=/data/count.conf
if [ "$REQUEST_METHOD" = POST ]; then
  read_body 20
  v=$(tr -d '\r\n' < "$T")
  rm -f "$T"
  case $v in 'enabled 0' | 'enabled 1') ;; *) fail 400 'bad enabled' ;; esac
  echo "$v" > "$C.$$" && mv "$C.$$" "$C" || { rm -f "$C.$$"; fail 500 'not saved'; }
  if [ "$v" = 'enabled 1' ]; then rm -f /data/count.told; else rm -f /data/count.id; fi
fi
cors
printf 'Content-Type: text/plain\r\nCache-Control: no-store\r\n\r\n'
grep -qx 'enabled 0' "$C" 2>/dev/null && echo 'enabled 0' || echo 'enabled 1'
