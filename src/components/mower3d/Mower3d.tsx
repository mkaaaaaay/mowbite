'use client';

import {createElement, type ComponentProps} from 'react';
import type Model from './Model';
import type News from './News';
import type SetupStage from './SetupStage';
import type Show from './Show';
import {useLoaded} from './useLoaded';
import type View from './View';

// The 3D parts with their code loaded once they're shown

const loadModel = () => import('./Model');
const loadView = () => import('./View');
export const loadNews = () => import('./News');
const loadShow = () => import('./Show');
const loadStage = () => import('./SetupStage');

export function Mower3dModel(props: ComponentProps<typeof Model>) {
  const part = useLoaded(loadModel);
  return part && createElement(part.default, props);
}

export function Mower3dView(props: ComponentProps<typeof View>) {
  const part = useLoaded(loadView);
  return part && createElement(part.default, props);
}

export function Mower3dNews(props: ComponentProps<typeof News>) {
  const part = useLoaded(loadNews);
  return part && createElement(part.default, props);
}

export function Mower3dShow(props: ComponentProps<typeof Show>) {
  const part = useLoaded(loadShow);
  return part && createElement(part.default, props);
}

export function Mower3dStage(props: ComponentProps<typeof SetupStage>) {
  const part = useLoaded(loadStage);
  return part && createElement(part.default, props);
}
