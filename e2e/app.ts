import {DEMO_MOWER_ID, type DemoPart} from '@/lib/demo/flags';
import type {World} from '@/lib/demo/world';
import {isSoftware} from '@/lib/mower3d/context';
import {expect, test as base, type Locator, type Page} from '@playwright/test';
import {generate, parser, type Packet} from 'mqtt-packet';

// With E2E_URL the tests go to a MowBite with a mower or a simulator, else to the built app with the demo mower
export const SIM = !!process.env.E2E_URL;

// every test: the demo mower chosen (without a mower to go to), and nothing in the console that says something broke
export const test = base.extend<{errors: string[]}>({
  // (the fixture's own function named run, not use: the react hook rules would take it for one)
  page: async ({page}, run) => {
    if (!SIM) await page.addInitScript(() => localStorage.setItem('mower', 'demo'));
    await run(page);
  },
  errors: [
    async ({page}, run) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await run(errors);
      expect(errors, 'errors in the console').toEqual([]);
    },
    {auto: true},
  ],
});
export {expect};

// MowBite OS's parts the demo has behind a switch (lib/demo/flags), switched on before the page loads
export const demoWith = (page: Page, ...parts: DemoPart[]) =>
  page.addInitScript((names) => names.forEach((n) => ((window as unknown as Record<string, boolean>)[`mowbiteDemo${n}`] = true)), parts);

// a switch of the demo with a value (the reason something waits or is turned down with), before the page loads or
// while it runs
const setFlag = ([name, value]: readonly [string, unknown]) => void ((window as unknown as Record<string, unknown>)[name] = value);
export const demoFlag = (page: Page, name: string, value: unknown) => page.addInitScript(setFlag, [name, value] as const);
export const demoFlagNow = (page: Page, name: string, value: unknown) => page.evaluate(setFlag, [name, value] as const);

// the note about the login, as said before
export const noLoginNote = (page: Page) => page.addInitScript((id) => localStorage.setItem(`mowbite.loginNote.${id}`, 'true'), DEMO_MOWER_ID);

// the demo mower as the app reaches it (lib/demo/client): what it has on a topic now, and a call to it like another phone
// would make one
export type DemoMower = Pick<World, 'retained' | 'published' | 'ahead' | 'stick' | 'emergency' | 'refuseReset' | 'cameras' | 'set' | 'remote' | 'inspect'> & {drop: () => void; back: () => void};
export const demoHas = async <T>(page: Page, topic: string): Promise<T> => {
  await page.waitForFunction(() => 'mowbiteDemo' in window);
  return page.evaluate((t) => JSON.parse((window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.retained(t)[0][1]), topic);
};

// what the app says where something only works at home
export const HOME_ONLY = "This only works while you're connected to the mower at home.";

// the demo mower's emergency stop (0 or 1), its state now, and its parameters
export const demoStopped = async (page: Page) => (await demoHas<{emergency: number}>(page, 'robot_state/json')).emergency;
export const demoState = async (page: Page) => (await demoHas<{current_state: string}>(page, 'robot_state/json')).current_state;
export const demoParams = (page: Page) => demoHas<Record<string, unknown>>(page, 'params/json');
// it's out mowing when the demo opens: sent home, and the way there driven at once
// the blade by hand in recording mode: on takes two taps, the second counts after a moment
export async function bladeOn(page: Page, say: (text: string) => string = (text) => text) {
  const on = page.locator('button:visible', {hasText: say('Blade on')});
  await on.click();
  await expect(on).toHaveText(say('Sure? Blade on'));
  await page.waitForTimeout(700);
  await on.click();
}

export async function demoDocked(page: Page) {
  await page.waitForFunction(() => 'mowbiteDemo' in window);
  await page.evaluate(() => {
    const demo = (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo;
    demo.published('action', 'mower_logic:mowing/abort_mowing');
    demo.ahead(1800);
  });
  await expect.poll(() => demoState(page)).toBe('IDLE');
}
// the demo as a mower with MowBite OS and its host, as the platform named, idle on its station
export async function demoPlatform(page: Page, platform: string, path: string, ...parts: DemoPart[]) {
  await demoWith(page, 'Os', 'Host', ...parts);
  await demoFlag(page, 'mowbiteDemoPlatform', platform);
  await page.goto(path);
  await demoDocked(page);
}
// an action as another phone would send it
export const demoAction = (page: Page, action: string) =>
  page.evaluate((a) => (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.published('action', a), action);
// the emergency stop as a bumper or the lift sets it, with the reasons its line in the ros log gives
export const demoEmergency = (page: Page, reasons?: string[]) =>
  page.evaluate((r) => (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.emergency(r), reasons);
// a reset turned down the way MowBite OS does it (EMERGENCY_RESET_REFUSED with these fields), null lets it go again
export const demoRefuseReset = (page: Page, why: Record<string, unknown> | null) =>
  page.evaluate((w) => (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.refuseReset(w), why);
// one it turns down, as MowBite OS says it
export const STILL_TILTED = {reason: 'STILL_TILTED', angle: 34.4, limit: 26, severity: 'warning', resume: 'user', message: 'still tilted by 34 deg'};
// the connection to the demo mower lost, and back
export const demoDrop = (page: Page) => page.evaluate(() => (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.drop());
export const demoBack = (page: Page) => page.evaluate(() => (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.back());
// what goes on around the demo mower (World.set), e.g. the receiver's accuracy
export const demoAround = (page: Page, change: Parameters<World['set']>[0]) =>
  page.evaluate((c) => (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.set(c), change);
// the stick's last command the demo mower took (m/s, rad/s)
export const demoBlade = (page: Page) => page.evaluate(() => (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.inspect().blade);
export const demoStick = (page: Page) => page.evaluate(() => (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.stick());
// seconds driven at once
export const demoAhead = (page: Page, seconds: number) => page.evaluate((s) => (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.ahead(s), seconds);
// the cameras' process of MowBite OS coming up or going while the app is open
export const demoCameras = (page: Page, on: boolean) => page.evaluate((o) => (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.cameras(o), on);
export const demoCall = (page: Page, method: string, params: unknown) =>
  page.evaluate(
    ([method, params]) =>
      (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.published('rpc/request', JSON.stringify({jsonrpc: '2.0', method, params, id: 'another-phone'})),
    [method, params] as const,
  );

// the map on the page that's shown (the editor is kept hidden while other pages are open)
export const visibleAreas = (page: Page) => page.locator('polygon[data-area]:visible');

// a tab of the tab bar by its page (the links end in a slash in the built app)
// (the visible one: on a phone the logo, also a link to the overview, isn't shown)
export const tab = (page: Page, path: string) => page.locator(`nav a[href="${path === '/' ? '/' : `${path}/`}"]:visible`).first();

// to a group of the settings within the app: loading a page anew starts the demo mower over, what was changed is gone
export async function settings(page: Page, group: string) {
  await tab(page, '/settings').click();
  await expect(page.getByRole('heading', {level: 1, name: 'Settings'})).toBeVisible();
  await page.evaluate((h) => (window.location.hash = h), group);
  await expect(page.locator(`details#${group}`)).toHaveAttribute('open', '');
}

export async function openMap(page: Page) {
  await page.goto('/');
  await tab(page, '/map').click();
  await expect(page).toHaveURL(/\/map\/?$/);
  await expect(visibleAreas(page).first()).toBeVisible();
}

// the layers of the map open, and one of their groups in them
export async function openLayers(page: Page, group?: string) {
  const layers = page.getByRole('group', {name: 'Layers', exact: true});
  if (!(await layers.isVisible())) await page.getByRole('button', {name: 'Layers'}).first().click();
  if (!group) return layers;
  const head = layers.getByRole('button', {name: group, exact: true}).and(page.locator('[aria-expanded]'));
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  return layers.getByRole('group', {name: group, exact: true});
}

// a step of the setup that passed stays open like after a touch, on a slow machine the next one opens before a test looks again
export const stepsStay = (page: Page) =>
  page.addInitScript(() => {
    setInterval(() => document.querySelector('main[data-view]')?.dispatchEvent(new Event('pointerdown', {bubbles: true})), 200);
  });

// in the dock without a job, saving the map asks nothing about one then
export async function demoNoJob(page: Page) {
  await demoDocked(page);
  await demoAction(page, 'mower_logic:idle/reset_job');
}

// a point on the map in the biggest mowing area, away from the buttons on the map and from what lies on the lawn (by its
// geometry: while decorating the areas take no taps)
export function lawnPoint(page: Page): Promise<{x: number; y: number}> {
  return page.evaluate(() => {
    const visible = [...document.querySelectorAll<SVGPolygonElement>('polygon[data-area]')].filter((p) => p.getBoundingClientRect().width > 0);
    const kind = (p: Element) => p.getAttribute('class') ?? '';
    const size = (p: Element) => p.getBoundingClientRect().width * p.getBoundingClientRect().height;
    const lawn = visible.filter((p) => kind(p).includes('mowArea')).sort((a, b) => size(b) - size(a))[0];
    const others = visible.filter((p) => p !== lawn && !kind(p).includes('mowArea'));
    const inside = (p: SVGPolygonElement, x: number, y: number) => {
      const m = p.getScreenCTM()?.inverse();
      return !!m && p.isPointInFill(new DOMPoint(x, y).matrixTransform(m));
    };
    const frame = lawn.closest('svg')!.parentElement!.parentElement!.getBoundingClientRect();
    const r = lawn.getBoundingClientRect();
    const x0 = Math.max(r.left, frame.left + 30);
    const x1 = Math.min(r.right, frame.right - 70);
    const y0 = Math.max(r.top, frame.top + 50);
    const y1 = Math.min(r.bottom, frame.bottom - 50);
    // rings outwards from the middle until a spot on the lawn and on nothing else
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    for (let d = 0; d < Math.max(x1 - x0, y1 - y0); d += 4) {
      for (const [x, y] of [[cx + d, cy], [cx - d, cy], [cx, cy + d], [cx, cy - d], [cx + d, cy + d], [cx - d, cy - d]]) {
        if (x <= x0 || x >= x1 || y <= y0 || y >= y1) continue;
        if (!inside(lawn, x, y) || others.some((o) => inside(o, x, y)) || document.elementFromPoint(x, y)?.closest('button')) continue;
        return {x, y};
      }
    }
    throw new Error('no free spot on the lawn');
  });
}

// a free spot on an area of this kind, the biggest one in view: its middle or a point of its outline
export const areaPoint = (page: Page, kind: string, corner = false) =>
  page.evaluate(([kind, corner]) => {
    const free = (p: {x: number; y: number}) => document.elementFromPoint(p.x, p.y)?.closest('svg, [class*="sheet"]') != null;
    const spots = [...document.querySelectorAll<SVGPolygonElement>('polygon[data-area]')]
      .filter((p) => (p.getAttribute('class') ?? '').includes(`${kind}Area`) && p.getBoundingClientRect().width > 0)
      .sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height)
      .map((p) => {
        const r = p.getBoundingClientRect();
        const q = corner ? p.points[0] : null;
        const at = q ? q.matrixTransform(p.getScreenCTM()!) : {x: r.left + r.width / 2, y: r.top + r.height / 2};
        return {x: at.x, y: at.y};
      });
    const spot = spots.find(free);
    if (!spot) throw new Error(`no ${kind} in view`);
    return spot;
  }, [kind, corner] as const);

// the points of the area being edited on the screen, the ones a finger can reach first (not under a bar on the map),
// nearest the middle of the map first
export const handles = (page: Page) =>
  page.evaluate(() => {
    const circles = [...document.querySelectorAll('circle')].filter((c) => /vertex|activeVertex/.test(c.getAttribute('class') ?? '') && c.getBoundingClientRect().width > 0);
    const frame = circles[0]?.closest('svg')?.parentElement?.parentElement?.getBoundingClientRect();
    const mid = frame ? {x: frame.left + frame.width / 2, y: frame.top + frame.height / 2} : {x: 0, y: 0};
    return circles
      .map((c) => {
        const r = c.getBoundingClientRect();
        const at = {x: r.left + r.width / 2, y: r.top + r.height / 2};
        return {...at, free: document.elementFromPoint(at.x, at.y) instanceof SVGElement, d: Math.hypot(at.x - mid.x, at.y - mid.y)};
      })
      .sort((a, b) => Number(b.free) - Number(a.free) || a.d - b.d)
      .map(({x, y}) => ({x, y}));
  });

// the outline of the area being edited, to see whether it moved
export const pickedOutline = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll('polygon')].find((p) => /selected\b|selected_/.test(p.getAttribute('class') ?? '') && p.getBoundingClientRect().width > 0)?.getAttribute('points') ?? '');

// several fingers by their numbers (playwright's touchscreen has one and only taps): down at a spot, moved, up again
export async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const on = new Map<number, {x: number; y: number}>();
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', ids: number[]) =>
    cdp.send('Input.dispatchTouchEvent', {type, touchPoints: ids.map((id) => ({...on.get(id)!, id, radiusX: 4, radiusY: 4}))});
  return {
    async down(id: number, at: {x: number; y: number}) {
      on.set(id, at);
      await send('touchStart', [...on.keys()]);
    },
    async move(id: number, to: {x: number; y: number}) {
      on.set(id, to);
      await send('touchMove', [...on.keys()]);
    },
    async up(id: number) {
      // (the last one ends with none left, before that the one that goes is named)
      await send('touchEnd', on.size > 1 ? [id] : []);
      on.delete(id);
    },
  };
}
export async function middle(of: Locator) {
  const b = (await of.boundingBox())!;
  return {x: b.x + b.width / 2, y: b.y + b.height / 2};
}

// a finger: held at from for a moment, then moved to to and let go. playwright's touchscreen only taps
export async function touchDrag(page: Page, from: {x: number; y: number}, to: {x: number; y: number}, {hold = 450, steps = 12, during}: {hold?: number; steps?: number; during?: () => Promise<void>} = {}) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, points: {x: number; y: number}[]) => cdp.send('Input.dispatchTouchEvent', {type: type as 'touchStart', touchPoints: points.map((p, id) => ({...p, id, radiusX: 4, radiusY: 4, force: 1}))});
  await touch('touchStart', [from]);
  await page.waitForTimeout(hold);
  for (let i = 1; i <= steps; i++) {
    await touch('touchMove', [{x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps}]);
    await page.waitForTimeout(30);
  }
  await during?.();
  await touch('touchEnd', []);
  await cdp.detach();
}

// the demo mower driven with the stick at once, as if the seconds had passed: [m/s forward, rad/s left, seconds] each,
// 0 and 0 the stick let go (else the last move goes on for a second once the clock gets there)
export const demoDrive = (page: Page, moves: [number, number, number][]) =>
  page.evaluate((moves) => {
    type Demo = {published(topic: string, message: Uint8Array): void; tick(now: number): void};
    const demo = (window as unknown as {mowbiteDemo: Demo}).mowbiteDemo;
    // the stick's command as bson {vx, vz}, like lib/teleop
    const twist = (vx: number, vz: number) => {
      const d = new DataView(new ArrayBuffer(29));
      let o = 0;
      d.setInt32(o, 29, true);
      o += 4;
      for (const [k, v] of [['vx', vx], ['vz', vz]] as const) {
        d.setUint8(o++, 1);
        for (const c of k + '\0') d.setUint8(o++, c.charCodeAt(0));
        d.setFloat64(o, v, true);
        o += 8;
      }
      return new Uint8Array(d.buffer);
    };
    // the demo's clock to now first: the first step as long as the others, not as long as since its last tick
    let t = Date.now();
    demo.tick(t);
    for (const [vx, vz, s] of moves)
      for (let i = 0; i < s * 5; i++) {
        demo.published('teleop', twist(vx, vz));
        demo.tick((t += 200));
      }
  }, moves);

// the record page's guide for the docking station, from the mower standing in it: measured there, backed out 1.5 m and
// measured there, saved (said: how it compares to the one before), driven in again and recording mode ended
export async function recordStation(page: Page, said: string) {
  await expect(page.getByText('it measures where it charges')).toBeVisible();
  expect(await demoState(page)).toBe('AREA_RECORDING');
  await expect(page.getByText('Back it straight out', {exact: true})).toBeVisible({timeout: 15_000});
  await demoDrive(page, [
    [-0.25, 0, 6],
    [0, 0, 1],
  ]);
  await expect(page.getByText('it measures the way out')).toBeVisible({timeout: 15_000});
  const save = page.getByRole('button', {name: 'Save dock'});
  await expect(save).toBeVisible({timeout: 15_000});
  await save.click();
  await expect(page.getByText(said)).toBeVisible();
  // straight in again until it charges, then out of recording mode: the page tells it once more
  await demoDrive(page, [
    [0.25, 0, 6],
    [0, 0, 1],
  ]);
  await expect(page.getByText('In the dock. Now end recording mode.')).toBeVisible();
  await page.getByRole('button', {name: 'End recording mode'}).click();
  await expect.poll(() => demoState(page)).toBe('IDLE');
  await expect(page.getByText(said)).toBeVisible();
}

// the sizes of an NX as delivered
export const NX = {width: 0.42, front: 0.43, rear: 0.16, blade: 0.18, bladeAhead: 0.185, bladeOffset: 0};

// the 3D view: with the graphics chip, which a headless chrome leaves out otherwise (test.use)
export const WITH_CHIP = {launchOptions: {args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu']}};
export async function needsChip(page: Page) {
  const chip = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2', {failIfMajorPerformanceCaveat: true});
    return gl && String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  });
  test.skip(!chip || isSoftware(chip), 'needs a graphics chip');
}
export const view3d = (page: Page) => page.locator('[data-view3d]');
export const model3d = (page: Page) => page.locator('[data-model3d]:visible');
export const cube = (page: Page) => page.getByRole('button', {name: 'Open 3D view'});
export async function open3d(page: Page) {
  await cube(page).click();
  await expect(view3d(page)).toHaveAttribute('data-view3d', 'ready');
}

// what doesn't fit into a part of the page: sticks out at its sides or is wider than its own box (a text button by more than
// its patch, globals.css)
export const cutOff = (part: Locator) =>
  part.evaluate((box) => {
    const {left, right} = box.getBoundingClientRect();
    return [...box.querySelectorAll<HTMLElement>('*')]
      .filter((e) => e.checkVisibility())
      .filter((e) => e.getBoundingClientRect().left < left - 0.5 || e.getBoundingClientRect().right > right + 0.5 || (e.clientWidth > 0 && e.scrollWidth > e.clientWidth + (e.matches('[data-flat]') ? 8 : 0)))
      .map((e) => `${e.tagName} ${e.textContent?.slice(0, 40)}`);
  });

// a page driven by hand (recording, mowing by hand) as it stands: where its buttons are (on the page, scrolled or not), what lies under the blade's note
// and which button isn't on top at its own middle
export const layoutNow = (page: Page) =>
  page.evaluate(() => {
    const shown = (e: Element) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    const box = (e: Element) => {
      const {x, y, width, height} = e.getBoundingClientRect();
      return [x, y, width, height].map(Math.round);
    };
    const hit = (a: number[], b: number[]) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
    const note = document.querySelector('[data-blade-note]');
    const n = note && shown(note) ? box(note) : null;
    // across the remote covers the page: its own buttons, each on top. upright the page's, none under the note
    const remote = document.querySelector('[class*="bottomBar"]')?.parentElement;
    const at: Record<string, number[]> = {};
    const under: string[] = [];
    const covered: string[] = [];
    for (const b of (remote ?? document).querySelectorAll('button')) {
      if (!shown(b) || note?.contains(b)) continue;
      const name = (b.textContent?.trim() || b.getAttribute('aria-label') || '').slice(0, 40);
      const q = box(b);
      at[name] = [q[0] + scrollX, q[1] + scrollY, q[2], q[3]];
      if (n && hit(q, n)) under.push(name);
      const [cx, cy] = [q[0] + q[2] / 2, q[1] + q[3] / 2];
      if (cx < 0 || cy < 0 || cx >= innerWidth || cy >= innerHeight) continue;
      const top = document.elementFromPoint(cx, cy);
      if (remote ? !top || !b.contains(top) : !!top && !!note?.contains(top)) covered.push(name);
    }
    // the pads and the stick, the emergency stop's box where the stick was and the step at the top
    for (const e of document.querySelectorAll('[class*="padLeft"], [class*="padRight"], [class*="stick"], [class*="say"], [class*="remoteWarn"]'))
      // (a pad that can't drive counts as nothing one taps)
      if (n && shown(e) && !note!.contains(e) && !e.contains(note) && !e.querySelector('[class*="off"]') && hit(box(e), n))
        under.push(e.className.split('_')[0] || e.className);
    const within = (q: number[]) => q[0] >= 0 && q[1] >= 0 && q[0] + q[2] <= innerWidth && q[1] + q[3] <= innerHeight;
    const inside = !!n && within(n);
    // across: each button whole on the screen, the stack from the bottom at least 8 px under the bar at the top
    const cut = remote ? [...remote.querySelectorAll('button')].filter((b) => shown(b) && !within(box(b))).map((b) => b.textContent?.trim() ?? '') : [];
    const topBar = remote?.querySelector('[class*="topBar"]');
    const stack = [...(remote?.querySelectorAll('[class*="remoteWarn"], [data-blade-note]') ?? [])].filter(shown).map((e) => box(e)[1]);
    const belowTop = topBar && stack.length ? Math.min(...stack) - (box(topBar)[1] + box(topBar)[3]) : null;
    // the step's pill next to the blade's off: on no pad, not on what to do now or an emergency stop's box, on no other
    // part of the bar; the bar's parts all on the screen
    const step = remote?.querySelector('[class*="stepPill"]');
    const onStep =
      step && shown(step)
        ? [...remote!.querySelectorAll('[class*="padLeft"], [class*="padRight"], [data-hint-box], [class*="remoteWarn"], [class*="topBar"] > *')]
            .filter((e) => e !== step && shown(e) && hit(box(e), box(step)))
            .map((e) => e.className.toString().split('_')[0] || e.tagName)
        : [];
    for (const e of topBar?.children ?? []) if (shown(e) && (box(e)[0] < 0 || box(e)[0] + box(e)[2] > innerWidth)) onStep.push('off the screen');
    // upright: room between what's at the top (with the note) and what's under it on the map, the stick, the box where it
    // was or the hint over it
    // (what has gone from it keeps its room unseen: only what shows counts)
    const head = remote ? null : document.querySelector('[class*="_head"]');
    const seen = head && shown(head) ? [...head.children].filter(shown).map(box) : [];
    const h = seen.length
      ? (() => {
          const [x, y] = [Math.min(...seen.map((q) => q[0])), Math.min(...seen.map((q) => q[1]))];
          return [x, y, Math.max(...seen.map((q) => q[0] + q[2])) - x, Math.max(...seen.map((q) => q[1] + q[3])) - y];
        })()
      : null;
    const parts = remote ? [] : [...document.querySelectorAll('[class*="sidewaysHint"], [class*="stick"]')].filter(shown).map((e) => box(e)[1]);
    const clear = h && parts.length ? Math.min(...parts) - (h[1] + h[3]) : null;
    // the (i)'s tap, with the room it reaches out, at least this far from each other button
    const i = note?.querySelector('button');
    let iGap: number | null = null;
    if (i && shown(i)) {
      const r = i.getBoundingClientRect();
      const a = getComputedStyle(i, '::after');
      const [l, t, rr, bb] = [r.left + parseFloat(a.left), r.top + parseFloat(a.top), r.right - parseFloat(a.right), r.bottom - parseFloat(a.bottom)];
      for (const b of (remote ?? document).querySelectorAll('button')) {
        if (b === i || !shown(b)) continue;
        const q = b.getBoundingClientRect();
        const gap = Math.max(q.left - rr, l - q.right, q.top - bb, t - q.bottom);
        iGap = iGap === null ? gap : Math.min(iGap, gap);
      }
    }
    // upright the mower's mark not under what's at the top, the hint over the sideways layout clear of the grid's line
    const mark = remote ? null : document.querySelector('section svg g[class$="_mower"]');
    let mowerFree: boolean | null = null;
    if (mark && h) {
      const m = box(mark);
      const [cx, cy] = [m[0] + m[2] / 2, m[1] + m[3] / 2];
      mowerFree = !(cx >= h[0] && cx <= h[0] + h[2] && cy >= h[1] && cy <= h[1] + h[3]);
    }
    const hint = remote ? null : document.querySelector('[class*="sidewaysHint"]');
    const grid = remote ? null : document.querySelector('[class*="gridLabel"]');
    const overGrid = hint && grid && shown(hint) && shown(grid) ? box(grid)[1] - (box(hint)[1] + box(hint)[3]) : null;
    return {at, note: n, under, covered, inside, cut, belowTop, onStep, clear, mowerFree, overGrid, iGap};
  });
// the buttons that are there both times and not where they were
export const moved = (a: Record<string, number[]>, b: Record<string, number[]>) =>
  Object.fromEntries(Object.keys(a).filter((k) => k in b && String(a[k]) !== String(b[k])).map((k) => [k, [a[k], b[k]]]));

// Stands in for the brokers in the test's network: what each has kept, by host and port, and what it answers to a call
// ('rpc system.info'). any other address answers nothing
export async function brokers(page: Page, at: Record<string, Record<string, unknown>>) {
  await page.context().routeWebSocket(/.*/, (ws) => {
    const kept = at[new URL(ws.url()).host];
    if (!kept) return;
    const p = parser();
    const send = (packet: Packet) => ws.send(generate(packet));
    p.on('packet', (packet: Packet) => {
      if (packet.cmd === 'connect') send({cmd: 'connack', returnCode: 0, sessionPresent: false} as Packet);
      if (packet.cmd === 'pingreq') send({cmd: 'pingresp'} as Packet);
      if (packet.cmd === 'publish' && packet.topic === 'rpc/request') {
        const {id, method} = JSON.parse(packet.payload.toString());
        const result = kept[`rpc ${method}`];
        if (result) send({cmd: 'publish', topic: 'rpc/response', payload: JSON.stringify({jsonrpc: '2.0', id, result}), qos: 0, retain: false, dup: false} as Packet);
      }
      if (packet.cmd !== 'subscribe') return;
      send({cmd: 'suback', messageId: packet.messageId, granted: packet.subscriptions.map(() => 0)} as Packet);
      for (const {topic} of packet.subscriptions)
        if (kept[topic]) send({cmd: 'publish', topic, payload: JSON.stringify(kept[topic]), qos: 0, retain: true, dup: false} as Packet);
    });
    ws.onMessage((m) => void p.parse(typeof m === 'string' ? Buffer.from(m) : m));
  });
}
