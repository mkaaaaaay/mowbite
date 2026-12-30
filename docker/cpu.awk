# how busy all cores together were since the reading before (/proc/stat), as cpu_percent. waiting for the disk counts as
# free, the guests are in user and nice already. keep: the last reading as "all busy percent". within 5 s of it its
# percent counts on, after more than 2 minutes it starts anew
/^cpu / {
  for (i = 2; i <= 9; i++) all += $i
  busy = all - $5 - $6
}
/^cpu[0-9]/ { cores++ }
END {
  if (!cores) exit
  if ((getline line < keep) > 0) n = split(line, was, " ")
  close(keep)
  # 100 ticks a second on each core. less than before: the machine was restarted
  s = n < 2 ? -1 : (all - was[1]) / 100 / cores
  if (s >= 0 && s < 5) pct = was[3]
  else {
    if (s >= 5 && s <= 120) {
      p = (busy - was[2]) / (all - was[1]) * 100
      pct = sprintf("%.1f", p < 0 ? 0 : p > 100 ? 100 : p)
    }
    printf "%.0f %.0f %s\n", all, busy, pct > keep
  }
  if (pct != "") print "cpu_percent", pct
}
