import {useSyncExternalStore} from 'react';
import {plannerBeforeLayout, slic3rPlans, usePlannerSettings} from './mowerBody';
import {isDemo} from './mowers';
import {layoutOf} from './plannerLayout';
import {saveSettings, settingsStore, sharedSettings} from './settings';

// After an update the planner picks the passes and the lane spacing itself (auto_layout) on a mower planned as set
// before: said once per mower, until it's read or the setting is chosen. Only once the mower's own settings are in,
// another device may have read it
const unread = () => (sharedSettings() || isDemo()) && !settingsStore.snapshot().layoutNoted;

export function usePlannerNews(): boolean {
  const planner = usePlannerSettings();
  const open = useSyncExternalStore(settingsStore.subscribe, unread, () => false);
  const layout = planner?.settings.auto_layout;
  if (!open || !planner || layout?.value !== true || layout.stored || slic3rPlans(planner)) return false;
  return layoutOf(planner.settings, true).works && plannerBeforeLayout();
}

export const plannerNewsRead = () => saveSettings({...settingsStore.snapshot(), layoutNoted: true});
