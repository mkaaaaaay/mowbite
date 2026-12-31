import {awayStore} from './away';

// The last calls to the mower and when the connection came and went, for a support package. Of a call only its method,
// when it was made, how long it took and how it ended, never what was asked or answered. Gone with the page
interface Call {
  at: number; // ms
  away: boolean;
  method: string;
  // how often it went out, 0 while it waits for the connection
  sent: number;
  took: number | null; // ms, null while it has no answer
  end: string;
}
interface Link {
  at: number;
  away: boolean;
  up: boolean;
}
const MAX = 300;
// (asked all the time while it's driven by hand: the others stay in the log)
const MAX_EACH = 40;
const log: (Call | Link)[] = [];
let up = false;

function add<T extends Call | Link>(entry: T): T {
  log.push(entry);
  const same = 'method' in entry ? log.filter((x) => 'method' in x && x.method === entry.method) : [];
  if (same.length > MAX_EACH) log.splice(log.indexOf(same[0]), 1);
  else if (log.length > MAX) log.shift();
  return entry;
}

const isAway = () => !!awayStore.get();

export function noteCall(method: string): {sent: () => void; end: (how: string | number) => void} {
  const call: Call = add({at: Date.now(), away: isAway(), method, sent: 0, took: null, end: ''});
  return {
    sent: () => {
      call.sent++;
      call.away = isAway();
    },
    end: (how) => {
      call.took = Date.now() - call.at;
      call.end = String(how);
    },
  };
}

// (each failed try to connect closes too, only a change counts)
export function noteLink(now: boolean) {
  if (now === up) return;
  up = now;
  add({at: Date.now(), away: isAway(), up});
}

// oldest first, as they are now
export const callLog = (): (Call | Link)[] => log.map((x) => ({...x}));
