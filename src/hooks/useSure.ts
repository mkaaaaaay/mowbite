import {useRef, useState} from 'react';

// a second tap within this (ms) is the end of a double tap, no answer
export const DOUBLE_TAP = 600;

// a delete or a step back takes two taps: the first asks, for a few seconds (stays: until drop, for a question that
// takes longer to read). a double tap by mistake doesn't answer the question it brings up at the same spot. on false
// (its button locked) drops the question, the next tap asks again
export function useSure(on = true, stays = false) {
  const [sure, setSure] = useState<string | null>(null);
  const [was, setWas] = useState(on);
  if (was !== on) {
    setWas(on);
    if (!on) setSure(null);
  }
  const asked = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const confirm = (key: string, go: () => void) => {
    if (sure !== key) {
      setSure(key);
      asked.current = Date.now();
      clearTimeout(timer.current);
      if (!stays) timer.current = setTimeout(() => setSure((k) => (k === key ? null : k)), 4000);
      return;
    }
    if (Date.now() - asked.current < DOUBLE_TAP) return;
    clearTimeout(timer.current);
    setSure(null);
    go();
  };
  const drop = () => {
    clearTimeout(timer.current);
    setSure(null);
  };
  return {sure, confirm, drop};
}
