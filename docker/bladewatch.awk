# mowing by hand on OpenMower: the blade goes off once the app that switched it on isn't heard any more. it says so every
# second (mowbite/blade/keep), WAIT seconds without it are too long. it only ever says off, only after a word of an app,
# and it's no protection: that's the stop button on the mower.
# input: "<1: kept by the broker | 0> <topic> <payload> <END>", output: "off" to send it (again every second until the
# mower confirms it) and "told <id>" once that's done. "started" when the mower's software connected
# ENVIRON: BLADE_WAIT (s, for the tests, never more than 6), END (ends a message, a payload can hold line breaks), UPTIME
#   (the clock: seconds since the boot, it never jumps), ARMED (what outlasts a restart of the container), BOOT (this start
#   of the mower), OS_FILES (what broker.sh knows of MowBite OS)

function now(   line, a) {
  if ((getline line < UPTIME) > 0) {
    split(line, a, " ")
    up = a[1]
    t = up + 0
  }
  if (UPTIME == "/proc/uptime") close(UPTIME)
}

function valid(k) { return length(k) >= 8 && length(k) <= 36 && k !~ /[^A-Za-z0-9-]/ }

# known as MowBite OS (broker.sh os_does), it has no blade of this kind
function os(   n, f, i, r, line, yes) {
  n = split(ENVIRON["OS_FILES"], f, " ")
  for (i = 1; i <= n; i++) {
    yes = 0
    while ((r = (getline line < f[i])) > 0) if (line == "params") yes = 1
    close(f[i])
    if (r == 0) return yes
  }
  return 0
}

# (awk itself would end over a file it can't write, the watch goes on without it)
function mark(   write) {
  marked = t
  write = "{ { cat > '" ARMED ".tmp' && mv '" ARMED ".tmp' '" ARMED "'; } || cat > /dev/null; } 2> /dev/null"
  print BOOT, up, id | write
  close(write)
}

function over() {
  if (armed || offing || kept != "") system("rm -f '" ARMED "' 2> /dev/null")
  armed = offing = heard = 0
  kept = ""
}

# a word of an app. after more than WAIT without one an app is out for good (last stays as it was), it could hold a blade
# someone else switched on since. one whose blade wasn't on until then may have a start on its way that was held up
function word(k) {
  if ((k in last) && t - last[k] > WAIT) {
    if (!(k in held)) {
      late = t
      late_id = k
    }
    return
  }
  if (!(k in last)) {
    # (the last 20)
    n = (n + 1) % 20
    delete last[ring[n]]
    delete held[ring[n]]
    ring[n] = k
  }
  last[k] = seen = t
  id = k
  if (armed) held[k] = 1
}

function arm(k, from) {
  id = k
  seen = from
  held[k] = armed = 1
  mark()
}

function off(k) {
  if (!offing) {
    offing = 1
    heard = 0
    off_id = k
  }
  sent = t
  print "off"
  fflush()
}

function check() {
  # what outlasted the restart is about a blade that's on
  if (kept != "" && (told == "off" || others >= MODES || t > kept_until)) over()
  if (offing) {
    if (os()) over()
    # (the state comes every second, give or take)
    else if (t - sent >= 0.9) off()
  } else if (told == "off" || !recording) {
    if (armed) over()
  } else if (armed) {
    if (t - seen > WAIT) {
      if (os()) over()
      else off(id)
    }
  } else if (os()) {
    return
  } else if (kept != "") {
    arm(kept, t)
    kept = ""
  } else if (t - seen <= WAIT) {
    arm(id, seen)
  } else if (t - late <= WAIT) {
    arm(late_id, late)
    off(late_id)
  }
  if ((armed || offing) && t - marked >= 30) mark()
}

BEGIN {
  P = ENVIRON["MOWER_MQTT_PREFIX"]
  T_KEEP = P ENVIRON["TOPIC_BLADE_KEEP"] " "; T_ACTIONS = P ENVIRON["TOPIC_ACTIONS"] " "; T_STATE = P ENVIRON["TOPIC_ROBOT_STATE"] " "
  T_VERSION = P ENVIRON["TOPIC_VERSION"] " "
  OFF = ENVIRON["ACTION_BLADE_OFF"]
  WAIT = ENVIRON["BLADE_WAIT"] + 0
  if (!(WAIT > 0 && WAIT < 6)) WAIT = 6
  END_ = " " ENVIRON["END"]
  UPTIME = ENVIRON["UPTIME"]; ARMED = ENVIRON["ARMED"]; BOOT = ENVIRON["BOOT"]
  # so many states of another mode in a row end it, a single one may be late
  MODES = 3
  # what the actions said last: on, off, or nothing yet
  told = ""
  seen = late = marked = -1000
  now()
  if ((getline line < ARMED) > 0 && split(line, a, " ") == 3 && a[1] == BOOT && valid(a[3]) && t - a[2] >= 0 && t - a[2] <= 120) {
    kept = a[3]
    kept_until = a[2] + 120
  }
  close(ARMED)
}

{
  msg = msg == "" ? $0 : msg "\n" $0
  if (substr(msg, length(msg) - length(END_) + 1) != END_) next
  m = substr(msg, 1, length(msg) - length(END_))
  msg = ""
  live = substr(m, 1, 1) == "0"
  m = substr(m, 3)
  now()
  if (index(m, T_VERSION) == 1) {
    if (live) {
      print "started"
      fflush()
    }
  } else if (index(m, T_KEEP) == 1) {
    k = substr(m, length(T_KEEP) + 1)
    if (live && valid(k)) word(k)
  } else if (index(m, T_ACTIONS) == 1) {
    # without the entry it says nothing: OpenMower's list is empty when what sends it starts again, the blade goes on
    if (match(m, "[{][^{}]*\"" OFF "\"[^{}]*[}]")) told = substr(m, RSTART, RLENGTH) ~ /"enabled" *: *(1|true)/ ? "on" : "off"
    else heard = 0
    if (told == "on") heard = 0
    else if (offing && told == "off" && RSTART) heard = 1
  } else if (live && index(m, T_STATE) == 1) {
    if (m ~ /"current_state" *: *"AREA_RECORDING"/) others = 0
    else others++
    recording = others ? recording && others < MODES : 1
    # off, or the mode is over
    if (offing && (heard || !recording)) {
      print "told", off_id
      fflush()
      over()
    }
  }
  check()
}
