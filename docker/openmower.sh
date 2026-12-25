# what the scripts in the container expect from OpenMower, like src/lib/openmower.ts for the app.
# OpenMower is being restructured (OSv3), when names change it should be here. the names go to the awk scripts too
set -a
TOPIC_ROBOT_STATE=robot_state/json
TOPIC_EVENTS=events/json
# one sensor's readings by its id, + for all of them
sensor_topic() { echo "sensors/$1/data"; }
TOPIC_SENSOR_DATA=$(sensor_topic +)
# the charge contacts' voltage, there also when the battery is full and is_charging is off
TOPIC_CHARGE_VOLTAGE=$(sensor_topic om_v_charge)
# above it OpenMower's idle takes the mower for docked (IdleBehavior), DOCKED_VOLTAGE in src/lib/openmower.ts too
DOCKED_VOLTAGE=5
# the sensors' names and limits (retained)
TOPIC_SENSOR_INFOS=sensor_infos/json
TOPIC_ACTION=action
# the actions the mower knows, with enabled 1/0 for what it takes right now (retained)
TOPIC_ACTIONS=actions/json
TOPIC_MAP=map/json
ACTION_START_MOWING=mower_logic:idle/start_mowing
ACTION_SKIP_AREA=mower_logic:mowing/skip_area
ACTION_HOME=mower_logic:mowing/abort_mowing
ACTION_RESET_JOB=mower_logic:idle/reset_job
# offered only while the mowing is paused by hand
ACTION_CONTINUE=mower_logic:mowing/continue
# the blade of mowing by hand (recording mode) off, enabled while it's on
ACTION_BLADE_OFF=mower_logic:area_recording/stop_manual_mowing
TOPIC_RPC_REQUEST=rpc/request
TOPIC_RPC_RESPONSE=rpc/response
# the methods the mower has. MowBite OS also has system.info (its name: mowbite-os) and its own schedule (schedule.get)
RPC_METHODS=rpc.methods
RPC_SYSTEM_INFO=system.info
RPC_SCHEDULE_GET=schedule.get
# the last ros warnings and errors, kept in memory by the monitoring node
RPC_LOGS=logs.recent
# the ros parameters as the mower has them, and setting some while it runs (newer OpenMower only, not stored there)
TOPIC_PARAMS=params/json
RPC_SET_PARAMS=params.set
# its version (retained), sent as it connects: as it starts, a moment before its parameters
TOPIC_VERSION=version/json
PARAM_MOW_ANGLE_OFFSET=/mower_logic/mow_angle_offset
# semi-automatic mode's pause: a job still open doesn't carry on by itself
PARAM_MANUAL_PAUSE=/mower_logic/manual_pause_mowing
# the MowBite Planner's settings (with the planner only)
RPC_PLANNER_SETTINGS=planner.settings
# the leftovers of a job: asked for, and armed for the next start (with the planner only)
RPC_PLANNER_LEFTOVERS=planner.leftovers
# the MowBite Planner's own log lines, kept in memory since its start (with the planner only)
RPC_PLANNER_LOG=planner.log
# the plan of an area: the MowBite Planner's (with the planner only) and OpenMower's own
RPC_PLANNER_PLAN=planner.plan
RPC_AREA_PLAN=mowing.plan
# MowBite's own, retained: the MowBite Updater holds the schedule's starts while it updates OpenMower
# ({"until":<unix s>}, gone when it's done), and the schedule says when it may start next ({"from":<unix s>,"to":<unix s>},
# gone without a schedule), so the updater leaves OpenMower alone in the 30 minutes before
TOPIC_HOLD=mowbite/hold
TOPIC_SCHEDULE_NEXT=mowbite/schedule/next
# whether the next start would go as things are now ({"ok":true|false,"reason":null|<word of the log>}, gone without one)
TOPIC_SCHEDULE_READY=mowbite/schedule/ready
# mowing by hand: every second the app that switched the blade on, with the id of that (never retained), and the id
# whose blade was switched off without it ({"id":"<id>"}, retained), see bladewatch.awk
TOPIC_BLADE_KEEP=mowbite/blade/keep
TOPIC_BLADE_OFF=mowbite/blade/off
set +a
