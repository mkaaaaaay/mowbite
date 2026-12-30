import {useSyncExternalStore} from 'react';
import {demoOn} from './demo/flags';
import {contextOf, freeContext} from './mower3d/context';
import {isDemo} from './mowers';
import {saveDashboard, saveSettings, settingsStore, sharedSettings} from './settings';

// The dashboard with the mower's 3D model, offered once per mower to whoever hasn't had it yet. Only once the mower's own
// settings are in, another device may have answered (switching the model counts as an answer too, lib/settings)

const unanswered = () => {
  const {modelNoted, dashboard} = settingsStore.snapshot();
  return (isDemo() ? demoOn('ModelNews') : sharedSettings()) && !modelNoted && !dashboard?.model;
};
export const useModelNews = () => useSyncExternalStore(settingsStore.subscribe, unanswered, () => false);

export const answerModelNews = (on: boolean) => (on ? saveDashboard({model: true}) : saveSettings({...settingsStore.snapshot(), modelNoted: true}));

// whether this device can draw it, asked before the window opens
export function drawsModels(): boolean {
  const gl = contextOf(document.createElement('canvas'));
  if (gl) freeContext(gl);
  return !!gl;
}
