import {useEffect, useRef, useState} from 'react';

// what to do now: from opening, a new step or a tap on the pill until the stick moves, at most that long
export const HINT_MS = 5000;
// green once it's right
export const OK_MS = 3000;
// an answer to a button or what to do better next time: until the next tap or the stick moves, at most that long
export const ANSWER_MS = 10000;

// one window: open, and counted up on each start so its timer starts again
type Window = {on: boolean; n: number};
const opened = (w: Window): Window => ({on: true, n: w.n + 1});
const closed = (w: Window): Window => (w.on ? {on: false, n: w.n} : w);

function useClose(w: Window, ms: number, close: () => void, paused = false) {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    if (!w.on || paused) return;
    const t = setTimeout(() => closeRef.current(), ms);
    return () => clearTimeout(t);
  }, [w.on, w.n, ms, paused]);
}

// which of the drive view's words show now. step: a new one shows the hint again. ok: green for a moment. answer: the
// key of a warning (null without one). redo: the hint says what to do better, it stays like a warning
export function useDriveHints({step, ok, answer, redo}: {step: string; ok: boolean; answer: string | null; redo: boolean}) {
  const [hint, setHint] = useState<Window>({on: true, n: 0});
  const [green, setGreen] = useState<Window>({on: ok, n: 0});
  const [warn, setWarn] = useState<Window>({on: answer !== null, n: 0});
  const [again, setAgain] = useState<Window>({on: redo, n: 0});
  // an (i) in the hint open: the hint stays, its time starts again once it's closed
  const [held, setHeld] = useState(false);
  const [was, setWas] = useState({step, ok, answer, redo});
  if (was.step !== step || was.ok !== ok || was.answer !== answer || was.redo !== redo) {
    setWas({step, ok, answer, redo});
    if (was.step !== step) setHint(opened);
    if (ok !== was.ok) setGreen(ok ? opened : closed);
    if (answer !== was.answer) setWarn(answer === null ? closed : opened);
    if (redo !== was.redo || (redo && was.step !== step)) setAgain(redo ? opened : closed);
  }
  useClose(hint, HINT_MS, () => setHint(closed), held);
  useClose(green, OK_MS, () => setGreen(closed));
  useClose(warn, ANSWER_MS, () => setWarn(closed));
  useClose(again, ANSWER_MS, () => setAgain(closed));

  // the next tap anywhere ends a warning (the one that brought it was before it)
  const tapped = warn.on || again.on;
  useEffect(() => {
    if (!tapped) return;
    const tap = () => {
      setWarn(closed);
      setAgain(closed);
    };
    window.addEventListener('pointerdown', tap, true);
    return () => window.removeEventListener('pointerdown', tap, true);
  }, [tapped]);

  return {
    say: hint.on || held,
    ok: green.on,
    answer: warn.on,
    redo: again.on,
    // the stick or a pad moved
    moved: () => {
      setHint(closed);
      setWarn(closed);
      setAgain(closed);
    },
    // the pill tapped: the hint once more
    show: () => setHint(opened),
    hold: (on: boolean) => {
      setHeld(on);
      if (!on) setHint((w) => (w.on ? opened(w) : w));
    },
  };
}
