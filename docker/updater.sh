# where the MowBite Updater answers (github.com/mkaaaaaay/mowbite-updater, port 8083): UPDATER_URL, else on the mower's
# own network. MowBite on the mower: here with host networking, else the host behind this container's gateway. MowBite
# somewhere else: the mower it has for mqtt
updater() {
  [ -n "${UPDATER_URL:-}" ] && echo "$UPDATER_URL" && return
  case ${MOWER_MQTT_HOST:-localhost} in
  localhost | 127.* | ::1 | host.docker.internal) ;;
  *) echo "http://$MOWER_MQTT_HOST:8083" && return ;;
  esac
  gw=$(ip route 2>/dev/null | awk '/^default/ {print $3; exit}')
  for h in 127.0.0.1 $gw host.docker.internal; do
    nc -z -w 2 "$h" 8083 2>/dev/null && echo "http://$h:8083" && return
  done
  echo "http://$gw:8083"
}
