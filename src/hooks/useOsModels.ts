'use client';

import {loadOsModels, osModelPicture, type OsModel} from '@/lib/autoUpdate';
import {useEffect, useState} from 'react';

export type OsModels = {models: OsModel[]; failed: boolean; pics: Record<string, string>};

// the models of MowBite OS that fit this mower (keys with commas) as the updater describes them, their pictures from
// when they're shown on
export function useOsModels(keys: string, shown: boolean): OsModels | null {
  const [got, setGot] = useState<{of: string; models: OsModel[]; failed: boolean} | null>(null);
  const [pics, setPics] = useState<Record<string, string>>({});
  const [wanted, setWanted] = useState(shown);
  if (shown && !wanted) setWanted(true);
  useEffect(() => {
    if (!keys) return;
    let gone = false;
    loadOsModels(keys.split(',')).then(
      (models) => !gone && setGot({of: keys, models, failed: !models.length}),
      () => !gone && setGot({of: keys, models: [], failed: true}),
    );
    return () => {
      gone = true;
    };
  }, [keys]);
  const list = keys && got?.of === keys ? got : null;
  const models = list?.models;
  useEffect(() => {
    if (!wanted || !models) return;
    let gone = false;
    const urls: string[] = [];
    for (const m of models)
      if (m.picture)
        osModelPicture(m.key).then(
          (url) => {
            if (!url) return;
            if (gone) return URL.revokeObjectURL(url);
            urls.push(url);
            setPics((p) => ({...p, [m.key]: url}));
          },
          () => undefined,
        );
    return () => {
      gone = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [wanted, models]);
  return list && {models: list.models, failed: list.failed, pics};
}
