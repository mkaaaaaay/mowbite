import {useMower3d} from '@/hooks/useMower3d';
import {useMowerStateValue} from '@/hooks/useMowerState';
import {drawsModels} from '@/lib/mower3d/context';
import {MOWERS} from '@/lib/mower3d/mowers';
import type {MowerKey} from '@/lib/mower3d/pick';
import type {Shown, ShowName} from '@/lib/mower3d/play';
import {isDone, letGo, type SetupPart, type SetupStep} from '@/lib/setup';
import {useEffect, useState} from 'react';

export interface StepShow {
  mower: MowerKey;
  shown: Shown;
  onCant: () => void;
}

// what the model shows for a step's parts, by the step's check, those of an input by its sign
const SHOWS: Record<string, Record<string, ShowName>> = {
  imu: {front_up: 'front_up', left_up: 'left_up', turn_left: 'turn_left', tilt_stop: 'tilt_stop'},
  stop: {top: 'stop_top', rear: 'stop_rear'},
  lift: {front: 'lift_front', left: 'lift_left', right: 'lift_right', both: 'lift_front', short: 'lift_short'},
  bumper: {left: 'bumper_left', right: 'bumper_right'},
  inputs_assign: {stop_top: 'stop_top', stop_rear: 'stop_rear', lift_left: 'lift_left', lift_right: 'lift_right', bumper_left: 'bumper_left', bumper_right: 'bumper_right'},
};

// a part done is shown that long before the next one (ms)
const GOT_MS = 1500;

// what the mower's 3D model shows of a step: the part to do, those before and after it one by one. null: the step has none to
// show or the model can't, it keeps its picture. passed: the step passed while it was seen
export function useStepShow(step: SetupStep, passed: boolean): StepShow | null {
  const mower = useMower3d();
  const stop = useMowerStateValue((l) => !!l.state?.emergency);
  const [cant, setCant] = useState(false);
  const running = step.state === 'running';
  const shows = SHOWS[step.check === 'input' ? (step.symbol ?? '') : step.check];
  // (the bar in the handle only where the mower has one)
  const has = (p: SetupPart) => !!mower && !!shows?.[p.id] && (shows[p.id] !== 'stop_rear' || !!MOWERS[mower].grip);
  const due = (passed || !isDone(step.state)) && step.parts.every(has);
  const now = (due && (running ? step.parts.find((p) => p.state === 'waiting') : passed ? step.parts.at(-1) : step.parts[0])?.id) || null;
  const [id, setId] = useState(now);
  const part = step.parts.find((p) => p.id === id);
  const seen = running || passed;
  const got = seen && part?.state === 'ok';
  if (id !== now && !(id && now && got)) setId(now);
  useEffect(() => {
    if (id === now) return;
    const timer = setTimeout(() => setId(now), GOT_MS);
    return () => clearTimeout(timer);
  }, [id, now]);
  if (!due || !part || !mower || cant || !drawsModels()) return null;
  const value = step.values.find((v) => v.id === part.id);
  return {
    mower,
    shown: {
      show: shows[part.id],
      need: value?.min ?? null,
      angle: seen && typeof value?.value === 'number' ? value.value : null,
      waits: running && part.state === 'waiting',
      level: running && !got && !!letGo(step),
      came: running && !got && step.check === 'input' && value?.value != null,
      got,
      stop,
    },
    onCant: () => setCant(true),
  };
}
