import {useState} from 'react';

// the value as it was while on, once it's off
export function useHeld<T>(value: T, on: boolean): T {
  const [kept, setKept] = useState(value);
  if (on && kept !== value) setKept(value);
  return on ? value : kept;
}
