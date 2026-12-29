import {BLADE_AWAY_MS, type Told} from './blade';

// Mowing by hand on OpenMower: the page that switched the blade on says so every second as long as it's open and knows
// how the mower is. the container switches the blade off without that (docker/bladewatch.awk). it's no protection and
// never switches anything on. here is when it's said, hooks/useBlade sends it
export const KEEP_EVERY_MS = 1000;
// a start the mower doesn't confirm in this time ends it
const START_MS = 5000;

// one id per start, as the container takes them. (crypto.randomUUID is only there over https)
export const keepId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export class BladeKeep {
  private id: string | null = null;
  private startedAt = 0;
  private sentAt = 0;
  // the mower said on since the start
  private on = false;

  get running(): boolean {
    return !!this.id;
  }

  start(id: string, now: number) {
    this.id = id;
    this.startedAt = this.sentAt = now;
    this.on = false;
  }

  // what the list of actions says about the blade (lib/blade bladeTold)
  told(told: Told) {
    if (told === 'on') this.on = true;
    else if (told === 'off' && this.on) this.stop();
  }

  // for good: only a new start says it again, with an id of its own
  stop() {
    this.id = null;
  }

  // the id to send now, none while the page isn't current. away for longer than the container waits it's over: the blade
  // may be someone else's by then
  due(now: number, current: boolean): string | null {
    const since = now - this.sentAt;
    if (since < 0 || since > BLADE_AWAY_MS || (!this.on && now - this.startedAt > START_MS)) this.stop();
    if (!this.id || !current) return null;
    this.sentAt = now;
    return this.id;
  }
}

// this page's, over too with every off that goes out from here (hooks/useMowerActions)
export const bladeKeep = new BladeKeep();
