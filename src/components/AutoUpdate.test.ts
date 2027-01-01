import {createElement, type ComponentProps} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {selfInfo, type UpdateState} from '@/lib/autoUpdate';
import {Line, OsSwitchCard, PartCard, UpdaterCard} from './AutoUpdate';

const NOW = 1_800_000_000;
const PARTS = [
  {id: 'mowbite', name: 'MowBite', kind: 'image', container: 'mowbite', gate: 'mower'},
  {id: 'openmower', name: 'OpenMower', kind: 'openmower', container: 'open_mower_ros', gate: 'mower'},
  {id: 'planner', name: 'MowBite Planner', kind: 'build', container: 'mowbite_planner', gate: 'mower'},
];
const RUNS = {
  mowbite_running: '1.5.0 2026-12-20',
  mowbite_available: 'yes ghcr.io/mkaaaaaay/mowbite:latest',
  openmower_running: 'edge 2026-12-12',
  openmower_available: 'no ghcr.io/clemenselflein/open_mower_ros:edge',
  planner_running: '3f2a9c1e5b7d 2026-12-22',
};
const state = (status: Record<string, string> = {}, conf: Record<string, string | number> = {}): UpdateState => ({
  conf: {at: '03:00', days: 'daily', openmower: 'edge', ...conf},
  parts: PARTS,
  requested: false,
  status: {...RUNS, ...status},
  log: [],
});
const noop = () => {};

// what shows of a line, without what's folded away in it
const seen = (html: string) => html.replace(/<details>[\s\S]*<\/details>/, '').replace(/&#x27;/g, "'");
const times = (html: string, text: string) => html.replace(/&#x27;/g, "'").split(text).length - 1;

const part = (id: string, s: UpdateState, props: Partial<ComponentProps<typeof PartCard>> = {}) =>
  renderToStaticMarkup(
    createElement(PartCard, {
      p: PARTS.find((p) => p.id === id)!,
      s,
      locked: false,
      off: false,
      only: false,
      queued: false,
      now: NOW,
      error: null,
      page: null,
      onConf: noop,
      onUpdate: noop,
      onBack: noop,
      onNoKeep: noop,
      held: null,
      onChannel: noop,
      ...props,
    }),
  );
const osLine = (s: UpdateState, props: Partial<ComponentProps<typeof OsSwitchCard>> = {}) =>
  renderToStaticMarkup(
    createElement(OsSwitchCard, {s, locked: false, off: false, now: NOW, error: null, checkFailed: false, released: false, page: '/', onSwitch: noop, onModel: noop, ...props}),
  );

describe("a part's line", () => {
  it('is closed with the version and its mark, all else inside', () => {
    const html = part('mowbite', state());
    expect(html).toMatch(/<summary[^>]*>.*MowBite.*<small[^>]*>1\.5\.0<\/small>.*Update available.*<\/summary>/);
    expect(html).toContain('>Update</button>');
    expect(seen(html)).not.toMatch(/<(button|span)/);
  });

  it('is open where nothing else has an update', () => {
    expect(part('mowbite', state(), {only: true})).toContain('<details open="">');
    expect(part('mowbite', state())).not.toContain('<details open="">');
  });

  it.each([
    ['mowbite', {mowbite: 'error registry'}, 'Download not possible.'],
    ['mowbite', {mowbite: `rolled_back ${NOW}`}, "The new version didn't start"],
    ['mowbite', {mowbite: 'unconfirmed'}, 'not confirmed yet'],
    ['mowbite', {mowbite_available: 'failed ghcr.io/mkaaaaaay/mowbite:latest'}, "This version didn't start, it's left out"],
    ['openmower', {openmower: 'nospace 7179 2942', openmower_nokeep: 'yes 5800 planner - -'}, 'Delete the old version and update</button>'],
    ['openmower', {openmower_running: 'missing', openmower_missing: '3 - new a b c /opt/stacks/openmower'}, "OpenMower isn't on the mower right now, the mower can't mow."],
    ['openmower', {openmower_running: 'missing', openmower_missing: '3 - new a b c /opt/stacks/openmower'}, 'Try again</button>'],
  ])('%s closed still says %o', (id, status, text) => {
    const html = part(id, state(status));
    expect(seen(html)).toContain(text);
    expect(times(html, text)).toBe(1);
    expect(times(part(id, state(status), {only: true}), text)).toBe(1);
  });

  describe("OpenMower's new version not compatible with the board's firmware", () => {
    const NEEDS = {openmower_available: 'yes ghcr.io/clemenselflein/open_mower_ros:edge', openmower_needs: 'sha256:ab sha256:cd yes'};
    const PAGE = 'http://mower.test:8083/';
    const card = (status: Record<string, string> = {}, page: string | null = PAGE) => part('openmower', state({...NEEDS, ...status}), {page});

    it("has its mark, the way to the updater's page and no update", () => {
      const html = card();
      expect(html).toMatch(/<summary[^>]*>.*Firmware update needed.*<\/summary>/);
      expect(seen(html)).toContain("The new version won't be installed because");
      expect(seen(html)).toMatch(/<a [^>]*href="http:\/\/mower\.test:8083\/"[^>]*>The updater's page<\/a>/);
      expect(html).not.toMatch(/>(Update|Try again)<\/button>/);
      expect(html).not.toContain('idle in the dock');
      expect(html).toContain('Automatically at night');
      expect(card({}, null)).not.toContain('<a ');
    });

    it('left out before or gone back by itself: said once, no try again until the firmware fits', () => {
      const left = card({openmower_available: 'failed x', openmower: 'skipped_failed', openmower_fw: 'sha256:ab'});
      expect(times(left, "won't be installed")).toBe(1);
      expect(left).not.toMatch(/start|Try again/);
      const back = {openmower_available: 'failed x', openmower: 'rolled_back firmware', openmower_fw: 'sha256:ab'};
      expect(times(card(back), 'went back to the previous one')).toBe(1);
      expect(card(back)).not.toMatch(/won&#x27;t be installed|Try again/);
      expect(card({...back, openmower_needs: 'sha256:ab sha256:cd no'})).toContain('Try again</button>');
    });

    it("doesn't offer deleting the old version first", () => {
      expect(card({openmower: 'nospace 7179 2942', openmower_nokeep: 'yes 5800 planner - -'})).not.toContain('Delete the old version');
    });

    it("keeps the download again when OpenMower isn't on the mower", () => {
      expect(card({openmower_running: 'missing', openmower_missing: '3 - new a b c /opt/stacks/openmower'})).toContain('Try again</button>');
    });
  });

  it('closed still says that the planner needs a newer OpenMower, a request that failed and that the page is to be loaded again', () => {
    expect(seen(part('openmower', state({}, {openmower: '1.4.0'})))).toContain("the MowBite Planner doesn't work");
    expect(seen(part('mowbite', state(), {error: 'The mower did not answer.'}))).toContain('The mower did not answer.');
    expect(seen(part('mowbite', state(), {children: createElement('button', null, 'Reload')}))).toContain('Reload');
  });

  it("while another one updates: only what runs, and that it's next", () => {
    const html = part('mowbite', state({mowbite: 'error registry'}), {off: true, queued: true});
    expect(seen(html)).toContain('Next in line.');
    expect(html).toMatch(/<select[^>]*disabled=""|<span>latest<\/span>/);
    expect(html).not.toContain('<button');
    expect(html).not.toContain('role="switch"');
  });

  it('has the automatic update as a switch', () => {
    expect(part('mowbite', state({}, {mowbite_auto: 1}))).toMatch(/<label[^>]*>Automatically at night<input type="checkbox" role="switch"[^>]* checked=""\/><\/label>/);
    expect(part('mowbite', state())).toMatch(/<input type="checkbox" role="switch" class="[^"]*"\/>/);
  });
});

describe('a line', () => {
  const line = (props: Partial<ComponentProps<typeof Line>>) => renderToStaticMarkup(createElement(Line, {name: 'MowBite', sub: null, ...props}));

  it('closed keeps what has to be answered in sight, open it comes last in it', () => {
    const props = {notes: 'a note', question: 'really?', folded: 'deleting', children: 'the rest'};
    expect(seen(line(props)).replace(/<[^>]*>/g, '')).toBe('a notereally?deleting');
    expect(line({...props, start: true}).replace(/<summary.*<\/summary>/, '').replace(/<[^>]*>/g, '')).toBe('a notethe restreally?');
  });
});

describe('the line of the switch to MowBite OS', () => {
  it("isn't there where the updater doesn't offer it", () => {
    expect(osLine(state())).toBe('');
  });

  it('is closed with what it is for', () => {
    const html = osLine(state({os_switch: 'yes 230 keep import'}));
    expect(html).toMatch(/<summary[^>]*>.*MowBite OS.*<small[^>]*>Switch to MowBite OS<\/small>.*<\/summary>/);
    expect(html).toContain('Switch to MowBite OS</button>');
    expect(seen(html)).not.toMatch(/<(button|span)/);
  });

  it.each([
    [{os_switch: 'yes 230 keep import', os: 'rolled_back health', os_at: `${NOW}`}, "MowBite OS didn't run as it should"],
    [{os_switch: 'yes 230 keep import', os: `back ${NOW - 60} map`}, 'with the map from MowBite OS.'],
    [{os_switch: 'yes 230 keep import', os: `back ${NOW - 90_000} old`}, 'is lost.'],
    [{os_switch: `on ${NOW - 60}`, os: `switched ${NOW - 60} import`}, 'To the setup</a>'],
    [{os_switch: `on ${NOW - 60}`, os: `switched ${NOW - 60} import nomap`}, "OpenMower's map couldn't be imported."],
    [{switch_os: 'openmower stop'}, 'Back to OpenMower</button>'],
  ])('closed still says %o', (status, text) => {
    const html = osLine(state(status as Record<string, string>));
    expect(seen(html)).toContain(text);
    expect(times(html, text)).toBe(1);
  });

  it('closed still says a request that failed, an old result is inside', () => {
    expect(seen(osLine(state({os_switch: 'yes 230 keep import'}), {error: 'The mower did not answer.'}))).toContain('The mower did not answer.');
    const old = osLine(state({os_switch: 'yes 230 keep import', os: `back ${NOW - 90_000} map`}));
    expect(old).toContain('with the map from MowBite OS.');
    expect(seen(old)).not.toContain('with the map from MowBite OS.');
  });
});

describe("the updater's own line", () => {
  const updater = (status: Record<string, string>, props: Partial<ComponentProps<typeof UpdaterCard>> = {}) => {
    const s = state({updater_running: '7cce417 2026-12-21', updater_available: 'yes ghcr.io/mkaaaaaay/mowbite-updater:latest', ...status});
    return renderToStaticMarkup(
      createElement(UpdaterCard, {info: selfInfo(s, NOW)!, s, locked: false, off: false, only: false, now: NOW, anyAuto: false, error: null, page: null, onUpdate: noop, ...props}),
    );
  };

  it('closed still says what went wrong and a request that failed', () => {
    expect(seen(updater({}))).not.toMatch(/<(button|span)/);
    expect(seen(updater({updater: `rolled_back ${NOW}`}))).toContain("didn't start");
    expect(seen(updater({}, {error: 'The mower did not answer.'}))).toContain('The mower did not answer.');
  });

  it('is open where nothing else has an update', () => {
    expect(updater({}, {only: true})).toContain('<details open="">');
  });
});
