import {useSyncExternalStore} from 'react';
import {demoOn} from './demo/flags';
import {contextOf, freeContext} from './mower3d/context';
import {isDemo} from './mowers';
import {NOTED, saveDashboard, saveSettings, settingsStore, sharedSettings} from './settings';

// The dashboard with the mower's 3D model and its realistic map, a page each, offered once per mower to whoever hasn't had it
// yet. Only once the mower's own settings are in, another device may have answered (switching it counts as an answer too,
// lib/settings)

// by its switch in the dashboard's settings
export type NewsPage = keyof typeof NOTED;

const unanswered = (page: NewsPage) => () => {
  const s = settingsStore.snapshot();
  return (isDemo() ? demoOn('ModelNews') : sharedSettings()) && !s[NOTED[page]] && !s.dashboard?.[page];
};
const [modelOpen, mapOpen] = [unanswered('model'), unanswered('realMap')];
// the pages nobody answered yet, in their order
export function useNewsPages(): NewsPage[] {
  const model = useSyncExternalStore(settingsStore.subscribe, modelOpen, () => false);
  const map = useSyncExternalStore(settingsStore.subscribe, mapOpen, () => false);
  return [...(model ? ['model' as const] : []), ...(map ? ['realMap' as const] : [])];
}

export const turnOnNews = (page: NewsPage) => saveDashboard({[page]: true});
export const passOnNews = (pages: readonly NewsPage[]) => saveSettings({...settingsStore.snapshot(), ...Object.fromEntries(pages.map((p) => [NOTED[p], true]))});

// the page shown: the one turned to, once that's answered the other one
export const newsPageShown = (open: readonly NewsPage[], at: NewsPage): NewsPage => (open.includes(at) ? at : open[0]);
// the open one beside it, itself without one
export const newsPageBeside = (open: readonly NewsPage[], at: NewsPage, by: 1 | -1): NewsPage => open[open.indexOf(at) + by] ?? at;

// whether this device can draw them, asked before the window opens
export function drawsModels(): boolean {
  const gl = contextOf(document.createElement('canvas'));
  if (gl) freeContext(gl);
  return !!gl;
}
