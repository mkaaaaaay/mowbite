'use client';

import {drawsModels, useModelNews} from '@/lib/modelNews';
import type {MowerKey} from '@/lib/mower3d/pick';
import {wholeShown} from '@/lib/wholeScreen';
import {useEffect, useEffectEvent, useState} from 'react';
import {loadNews, Mower3dNews} from './Mower3d';
import {useLoaded} from './useLoaded';

// the dashboard has stood like this for a moment (ms)
const SETTLED_MS = 1500;

// The window that offers the dashboard in 3D, over the dashboard once nothing else is. may: the mower is set up, connected
// and nothing is about to happen, stopped: an emergency stop closes it unanswered
export function ModelNews({mower, may, stopped}: {mower: MowerKey; may: boolean; stopped: boolean}) {
  const unanswered = useModelNews();
  const [stage, setStage] = useState<'waiting' | 'open' | 'over'>('waiting');
  if (stage === 'open' && (stopped || !unanswered)) setStage('over');
  if (stage === 'open') return <Mower3dNews mower={mower} onCant={() => setStage('over')} />;
  return stage === 'waiting' && unanswered && may && !stopped ? <Waiting onSettled={() => setStage(drawsModels() ? 'open' : 'over')} /> : null;
}

// loads the window meanwhile, it would open over something else otherwise
function Waiting({onSettled}: {onSettled: () => void}) {
  const there = !!useLoaded(loadNews);
  const settled = useEffectEvent(onSettled);
  useEffect(() => {
    if (!there) return;
    const timer = setInterval(() => {
      if (!wholeShown() && !document.querySelector('[aria-modal="true"]')) settled();
    }, SETTLED_MS);
    return () => clearInterval(timer);
  }, [there]);
  return null;
}
