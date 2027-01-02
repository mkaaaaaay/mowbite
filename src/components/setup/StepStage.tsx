import {Mower3dStage} from '@/components/mower3d/Mower3d';
import type {StageScene} from '@/components/mower3d/SetupStage';
import {useMower3d} from '@/hooks/useMower3d';
import {drawsModels} from '@/lib/mower3d/context';
import type {Mower3d} from '@/lib/mower3d/mower';
import {MOWERS} from '@/lib/mower3d/mowers';
import type {MowerKey} from '@/lib/mower3d/pick';
import {tr} from '@/lib/i18n';
import type {SetupStep} from '@/lib/setup';
import {createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject} from 'react';
import {Clock, useLeft} from './Clock';
import styles from './StepStage.module.css';

// The dark 3D stage over the steps of the setup that have one. It's the page's, so it stays while they change: a step says
// what to show on it, for the eye only

// endsAt: when the part of now gives up (unix s), progress: which of how many parts that is, fields: numbers are typed in under it
type Scene = StageScene & {endsAt?: number | null; progress?: SetupStep['progress']; fields?: boolean};
interface Stage {
  // the device can draw it
  can: boolean;
  show: (scene: Scene | null) => void;
}
const StageOfPage = createContext<Stage>({can: false, show: () => {}});
export const useCanStage = () => useContext(StageOfPage).can;

// the mower to show a step on, undefined until it's known which one it is, null where the step's drawing stays: no graphics
// chip, or no 3D model that can show it (takes)
export function useStageMower(takes: (m: Mower3d) => boolean = () => true): MowerKey | null | undefined {
  const key = useMower3d();
  const can = useCanStage();
  return can && (!key || takes(MOWERS[key])) ? key : null;
}

// puts that on the stage while it isn't null
export function useOnStage(scene: Scene | null) {
  const {show} = useContext(StageOfPage);
  const shows = !!scene;
  useLayoutEffect(() => {
    if (scene) show(scene);
  });
  useLayoutEffect(() => (shows ? () => show(null) : undefined), [shows, show]);
}
export function OnStage({scene}: {scene: Scene}) {
  useOnStage(scene);
  return null;
}

// nothing of what's in it gets on the stage while it's closed
export function StageDoor({closed, children}: {closed: boolean; children: ReactNode}) {
  const stage = useContext(StageOfPage);
  const shut = useMemo(() => ({...stage, show: () => {}}), [stage]);
  return <StageOfPage value={closed ? shut : stage}>{children}</StageOfPage>;
}

// px over it and under the field typed in while a keyboard is open, and the least it can show something in
const GAP = 8;
const LEAST = 120;
// a keyboard takes at least that share of the screen
const KEYBOARD = 0.2;

// With a keyboard open it stays at the top while a field of the step is typed in, as big as there's room for over the field
function useTyping(frame: RefObject<HTMLElement | null>, kind: StageScene['kind']) {
  useEffect(() => {
    const el = frame.current;
    const step = el?.parentElement;
    const seen = window.visualViewport;
    if (!el || !step || !seen) return;
    let [wide, tallest] = [0, 0];
    const fit = () => {
      const high = seen.height * seen.scale;
      if (window.innerWidth !== wide) [wide, tallest] = [window.innerWidth, 0];
      tallest = Math.max(tallest, high);
      const field = document.activeElement;
      const open = field instanceof HTMLInputElement && step.contains(field) && high < tallest * (1 - KEYBOARD);
      const typed = open ? (field.closest('[data-typed]') ?? field.closest('label') ?? field) : null;
      // (beside it there's nothing in its way)
      const box = typed && typed.getBoundingClientRect().left < el.getBoundingClientRect().right ? typed : null;
      const bar = document.querySelector('nav[data-bar]')?.getBoundingClientRect();
      // (where the keyboard makes the page itself smaller the tab bar stands over it)
      const bottom = Math.min(seen.offsetTop + seen.height, bar && bar.top > seen.offsetTop + LEAST ? bar.top : Infinity);
      const room = box ? bottom - seen.offsetTop - box.getBoundingClientRect().height - 3 * GAP : 0;
      const typing = room >= LEAST;
      el.toggleAttribute('data-typing', typing);
      if (!typing || !box) return;
      el.style.setProperty('--room', `${room}px`);
      el.style.setProperty('--top', `${seen.offsetTop + GAP}px`);
      const at = box.getBoundingClientRect();
      const under = el.getBoundingClientRect().bottom + GAP;
      if (at.top < under - 1 || at.bottom > bottom) window.scrollBy(0, at.top - (seen.offsetTop + room + 2 * GAP));
    };
    // (from one field to the next none is typed in for a moment)
    let waits = 0;
    const soon = () => {
      cancelAnimationFrame(waits);
      waits = requestAnimationFrame(fit);
    };
    fit();
    seen.addEventListener('resize', fit);
    seen.addEventListener('scroll', fit);
    step.addEventListener('focusin', soon);
    step.addEventListener('focusout', soon);
    return () => {
      seen.removeEventListener('resize', fit);
      seen.removeEventListener('scroll', fit);
      cancelAnimationFrame(waits);
      step.removeEventListener('focusin', soon);
      step.removeEventListener('focusout', soon);
    };
  }, [frame, kind]);
}

// bar: what stands over the stage
export function StepStage({bar, children}: {bar: ReactNode; children: ReactNode}) {
  const [cant, setCant] = useState(false);
  const [scene, setScene] = useState<Scene | null>(null);
  const can = !cant && drawsModels();
  const stage = useMemo(() => ({can, show: setScene}), [can]);
  return (
    <div className={styles.step}>
      {bar}
      {can && scene && <Frame scene={scene} onCant={() => setCant(true)} />}
      <StageOfPage value={stage}>{children}</StageOfPage>
    </div>
  );
}

function Frame({scene, onCant}: {scene: Scene; onCant: () => void}) {
  const frame = useRef<HTMLDivElement>(null);
  const left = useLeft(scene.endsAt ?? null);
  useTyping(frame, scene.kind);
  return (
    <div ref={frame} className={styles.figure} data-kind={scene.kind} data-fields={scene.fields || undefined}>
      {scene.mower !== undefined && <Mower3dStage scene={scene} onCant={onCant} />}
      {scene.progress && <span className={styles.tag}>{tr('Part {n} of {m}', {n: scene.progress.n, m: scene.progress.of})}</span>}
      {left !== null && <Clock left={left} className={styles.clock} />}
    </div>
  );
}
