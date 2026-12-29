'use client';

import {createElement, type ComponentProps, type ReactNode} from 'react';
import type Model from './Model';
import {useLoaded} from './useLoaded';
import type View from './View';

// The 3D parts with their code loaded once they're shown: until then the values stand in their rows

const loadModel = () => import('./Model');
const loadView = () => import('./View');

export function Mower3dModel(props: ComponentProps<typeof Model>): ReactNode {
  const part = useLoaded(loadModel);
  return part ? createElement(part.default, props) : props.rows;
}

export function Mower3dView(props: ComponentProps<typeof View>) {
  const part = useLoaded(loadView);
  return part && createElement(part.default, props);
}
