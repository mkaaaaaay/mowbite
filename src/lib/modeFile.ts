import {answerTo, loadUpdate, notTaken, requestMode, wroteNothing} from './autoUpdate';
import {tr} from './i18n';
import {serialQueue} from './notify';

// OpenMower's mode in its mower_params.yaml: it starts with that one after a restart, whatever the app set since
export const MODE_SHORT = ['starts by hand', 'semi-automatic', 'automatic'];

// what the file has (the updater's status mode_value), OpenMower starts by hand without one. null when it can't be told:
// no updater, one that doesn't write it, a file it can't read or a value that's none of the modes
const fileMode = (said: string | undefined): number | null => (said === 'none' ? 0 : /^[012]$/.test(said ?? '') ? Number(said) : null);

// what came of sending a mode there. before: the updater took it, its line until then. failed: it didn't. neither:
// nobody writes it, or another one was chosen meanwhile
export interface ModeSent {
  before?: string;
  failed?: boolean;
}
// one after the other, of several waiting only the last: the updater keeps the one it gets last
const queue = serialQueue();
let newest = 0;
export function writeMode(mode: number): Promise<ModeSent> {
  const mine = ++newest;
  return queue(async (): Promise<ModeSent> => {
    const now = (await loadUpdate().catch(() => null))?.status;
    if (mine !== newest || !now?.mode_value) return {};
    return requestMode(mode).then(
      () => ({before: now.mode ?? ''}),
      () => ({failed: true}),
    );
  });
}

// differs: a tap can write the mode it runs in
export interface ModeState {
  what: 'asked' | 'written' | 'refused' | 'differs' | 'byHand';
  text: string;
}

// what there is to say about the file, null for nothing. sent: the last one sent from here, running: the mode it runs in,
// kept: params.sh sets that one again soon after a restart
export function modeState({
  status,
  sent,
  running,
  kept,
}: {
  status: Record<string, string> | null;
  sent: ModeSent | null;
  running: number;
  kept: boolean;
}): ModeState | null {
  const has = fileMode(status?.mode_value);
  const answer = sent?.before === undefined ? null : answerTo(status?.mode, sent.before);
  if (sent?.before !== undefined && !answer) return {what: 'asked', text: tr('The updater will write the mode to mower_params.yaml within the next minute.')};
  const refused = sent?.failed ? notTaken() : answer?.what === 'refused' ? `${wroteNothing(answer.why)}.` : null;
  if (has === running) return answer && !refused ? {what: 'written', text: tr('Also saved in mower_params.yaml, so it stays that way after a restart.')} : null;
  const line = `automatic_mode: ${running}`;
  const byHand = kept
    ? tr('Right after a restart, the mode from mower_params.yaml applies first. Change it there as well: {line} under mower_logic.', {line})
    : tr('After a restart, the mode from mower_params.yaml applies again. Change it there as well: {line} under mower_logic.', {line});
  if (refused) return {what: 'refused', text: `${refused} ${byHand}`};
  if (has !== null) {
    const mode = tr(MODE_SHORT[has]);
    return {
      what: 'differs',
      text: kept
        ? tr('With the current mower_params.yaml, a different mode applies first after a restart: {mode}.', {mode})
        : tr('With the current mower_params.yaml, a different mode applies after a restart: {mode}.', {mode}),
    };
  }
  return sent ? {what: 'byHand', text: byHand} : null;
}
