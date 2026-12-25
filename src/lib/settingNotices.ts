import {infoNote} from './infoNote';
import {RPC} from './openmower';

// settings an update of MowBite OS took to a new default and the user hasn't confirmed yet (system.info
// setting_notices, api 118). Nothing waits for them, a setting the user changes takes its notice along
export interface SettingNotice {
  setting: string;
  reason: string;
}

function noticesOf(v: unknown): SettingNotice[] | null {
  const list = Array.isArray(v) ? v.filter((n): n is SettingNotice => typeof n?.setting === 'string' && typeof n.reason === 'string') : [];
  return list.length ? list : null;
}

const note = infoNote<SettingNotice[]>({
  method: RPC.settingsNoticeConfirm,
  event: 'SETTING_CHANGED',
  of: (info) => noticesOf(info.setting_notices),
  left: (now, e) => noticesOf(now.filter((n) => n.setting !== e.setting || n.reason !== e.reason)),
});

export const confirmNotice = ({setting, reason}: SettingNotice) => note.confirm({setting, reason});
export const noticesNow = note.now;
export const subscribeNotices = note.subscribe;
export const useSettingNotices = note.use;
