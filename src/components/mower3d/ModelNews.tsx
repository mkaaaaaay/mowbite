'use client';

import {useMowerMap} from '@/hooks/useMowerMap';
import {useNewsPages, type NewsPage} from '@/lib/modelNews';
import {drawsModels} from '@/lib/mower3d/context';
import type {MowerKey} from '@/lib/mower3d/pick';
import {isLawn} from '@/lib/plannerOwn';
import {wholeShown} from '@/lib/wholeScreen';
import {useEffect, useEffectEvent, useState} from 'react';
import {loadNews, Mower3dNews} from './Mower3d';
import {useLoaded} from './useLoaded';

// the dashboard has stood like this for a moment (ms)
const SETTLED_MS = 1500;
// the pages this device couldn't draw, not offered again until the next load
const failed = new Set<NewsPage>();

// The window that offers the dashboard in 3D and its realistic map, over the dashboard once nothing else is. mower: null for
// one without a model. may: the mower is set up and nothing is about to happen, stopped: an emergency stop or a lost
// connection closes it unanswered. onShown: whether it lies over the dashboard
export function ModelNews({mower, may, stopped, onShown}: {mower: MowerKey | null; may: boolean; stopped: boolean; onShown: (shown: boolean) => void}) {
  const unanswered = useNewsPages();
  const lawn = !!useMowerMap()?.areas.some(isLawn);
  const offers = unanswered.filter((p) => !failed.has(p) && (p === 'model' ? mower : lawn));
  // the window's pages as it opened, but for one that can't be drawn. null: still waiting, none: over
  const [pages, setPages] = useState<NewsPage[] | null>(null);
  const open = pages?.filter((p) => unanswered.includes(p));
  if (pages?.length && (stopped || !open?.length)) setPages([]);
  const shown = !!open?.length;
  useEffect(() => {
    onShown(shown);
    return () => onShown(false);
  }, [shown, onShown]);
  const cant = (page: NewsPage) => {
    failed.add(page);
    setPages((now) => now && now.filter((p) => p !== page));
  };
  if (pages && shown) return <Mower3dNews mower={mower} pages={pages} open={open!} onCant={cant} />;
  return !pages && offers.length && may && !stopped ? <Waiting onSettled={() => setPages(drawsModels() ? offers : [])} /> : null;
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
