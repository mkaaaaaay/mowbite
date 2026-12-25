import {numericDay} from './dates';
import {reasonSentence} from './events';
import {tr} from './i18n';
import {REMOTE_HELD} from './reasonTexts';
import {endsIn, renewing, type RemoteAccess} from './remoteRules';

// The way from away in words

// the state in one line, under the group's title too
export function remoteStateText(r: RemoteAccess): string {
  switch (r.state) {
    case 'off':
      return r.available ? tr('Off') : tr('Not available');
    // held without a reason: it is starting
    case 'held':
      return r.reason ? tr('Not running') : tr('Starting …');
    case 'connecting':
      return tr('No connection');
    case 'needs_login':
      return renewing(r) ? tr('Not renewed yet') : tr('Not signed in');
    case 'needs_approval':
      return tr('Approval needed');
    case 'on': {
      const days = endsIn(r);
      if (days === null) return tr('Connected');
      return days < 1 ? tr('Expires in less than a day') : days === 1 ? tr('Expires in 1 day') : tr('Expires in {days} days', {days});
    }
  }
}

// the sign-in that ends soon, null before that
export function endsText(r: RemoteAccess): string | null {
  const days = endsIn(r);
  if (days === null) return null;
  const date = numericDay(r.expires!);
  if (days < 1) return tr('The sign-in expires in less than a day, on {date}. After that, you can only reach the mower at home.', {date});
  if (days === 1) return tr('The sign-in expires in 1 day, on {date}. After that, you can only reach the mower at home.', {date});
  return tr('The sign-in expires in {days} days, on {date}. After that, you can only reach the mower at home.', {days, date});
}

// why it doesn't run or isn't there: its name, and what to do
export function heldText(r: RemoteAccess): {name: string; more: string | null} {
  const known = REMOTE_HELD[r.reason ?? ''];
  if (known) return {name: tr(known.name), more: `${tr(known.help)} ${tr(known.fix)}`};
  return {name: remoteStateText(r), more: r.reason && reasonSentence(r.reason, 'REMOTE_ACCESS')};
}
