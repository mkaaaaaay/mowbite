import {beforeEach, describe, expect, it, vi} from 'vitest';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v), removeItem: (k: string) => stored.delete(k)});
vi.stubGlobal('window', {});

// the page loaded again: what's kept is read anew
const load = async () => {
  vi.resetModules();
  return import('./useMapPrefs');
};

const OFF = ['planMopUp', 'planTransit'];
const all = () => true;

describe('the map options', () => {
  beforeEach(() => stored.clear());

  it('are the same for every map, a layer switched off on one stays off when another switches one off', async () => {
    stored.set('mapHidden', JSON.stringify(['track']));
    const {mapPrefs, changeMapPrefs} = await load();
    const before = mapPrefs();
    changeMapPrefs.toggleLayer('obstacle');
    changeMapPrefs.toggleLayer('nav');
    expect([...mapPrefs().hidden].sort()).toEqual(['nav', 'obstacle', ...OFF, 'track', 'transit']);
    expect(JSON.parse(stored.get('mapHidden')!).sort()).toEqual(['nav', 'obstacle', 'track']);
    // a change is a new snapshot, the one before stays as it was
    expect([...before.hidden]).toEqual(['track', 'planTransit', 'planMopUp', 'transit']);
    changeMapPrefs.toggleGrid();
    changeMapPrefs.toggleGrid();
    expect(mapPrefs().showGrid).toBe(true);
    expect(stored.get('mapGrid')).toBe('on');
  });

  it('leave out what only shows with a layer switched off, its tick stays', async () => {
    stored.set('mapShown', JSON.stringify(OFF));
    const {mapPrefs, changeMapPrefs, switchedOff} = await load();
    expect([...mapPrefs().hidden]).toEqual([]);
    changeMapPrefs.toggleLayer('stripes');
    expect([...mapPrefs().hidden].sort()).toEqual(['planMopUp', 'planTransit', 'planTurns', 'stripes']);
    expect([...mapPrefs().ticked.hidden]).toEqual(['stripes']);
    changeMapPrefs.toggleLayer('stripes');
    expect([...mapPrefs().hidden]).toEqual([]);
    // the cut width is there without the track
    changeMapPrefs.toggleLayer('track');
    expect([...mapPrefs().hidden].sort()).toEqual(['track', 'transit']);
    expect(switchedOff(mapPrefs(), all)).toBe(true);
  });

  it('keep every way to draw the rest of the plan, an unknown one is the usual', async () => {
    const {PLAN_STYLES} = await import('@/lib/mapThings');
    for (const {key} of PLAN_STYLES) {
      (await load()).changeMapPrefs.setPlanStyle(key);
      expect((await load()).mapPrefs().planStyle).toBe(key);
    }
    stored.set('planStyle', 'wavy');
    expect((await load()).mapPrefs().planStyle).toBe('dashed');
  });

  it("leave the plan's drives and its leftovers out until switched on, on a device that kept its layers before too", async () => {
    for (const before of [null, '[]', '["planTransit"]', 'null', 'x']) {
      stored.clear();
      if (before !== null) stored.set('mapHidden', before);
      const first = await load();
      expect([...first.mapPrefs().hidden].sort(), String(before)).toEqual(OFF);
      expect(first.switchedOff(first.mapPrefs(), all), 'nothing the owner switched off').toBe(false);
      first.changeMapPrefs.toggleLayer('planTransit');
      expect([...first.mapPrefs().hidden]).toEqual(['planMopUp']);
      // kept, also when another layer is switched off after it
      const next = await load();
      expect([...next.mapPrefs().hidden]).toEqual(['planMopUp']);
      next.changeMapPrefs.toggleLayer('track');
      expect(next.switchedOff(next.mapPrefs(), all)).toBe(true);
      expect([...(await load()).mapPrefs().hidden].sort()).toEqual(['planMopUp', 'track', 'transit']);
      const last = await load();
      last.changeMapPrefs.toggleLayer('planTransit');
      expect([...(await load()).mapPrefs().hidden].sort()).toEqual([...OFF, 'track', 'transit']);
    }
  });

  it('leave out a whole group and bring back what was ticked in it, kept for the next time', async () => {
    stored.set('mapHidden', '["order"]');
    stored.set('mapImagery', 'by');
    const {mapPrefs, changeMapPrefs, switchedOff} = await load();
    expect(switchedOff(mapPrefs(), all)).toBe(true);
    changeMapPrefs.toggleLayer('order');
    changeMapPrefs.toggleLayer('nav');
    changeMapPrefs.setCoverage('gps');
    changeMapPrefs.setGroup('areas', false);
    changeMapPrefs.setGroup('ground', false);
    for (const p of [mapPrefs(), (await load()).mapPrefs()]) {
      expect([...p.hidden].sort()).toEqual(['edges', 'nav', 'obstacle', 'order', ...OFF].sort());
      expect([p.showGrid, p.imagery, p.coverage]).toEqual([false, null, 'off']);
      expect([[...p.ticked.hidden].sort(), p.ticked.showGrid, p.ticked.imagery, p.ticked.coverage]).toEqual([['nav', ...OFF].sort(), true, 'by', 'gps']);
    }
    // the layers are kept without the group's
    expect(stored.get('mapHidden')).toBe('["nav"]');
    changeMapPrefs.toggleLayer('nav');
    expect(switchedOff(mapPrefs(), all), 'a group switched off').toBe(true);
    changeMapPrefs.setGroup('areas', true);
    changeMapPrefs.setGroup('ground', true);
    expect([...mapPrefs().hidden].sort()).toEqual(OFF);
    expect([mapPrefs().showGrid, mapPrefs().imagery, mapPrefs().coverage]).toEqual([true, 'by', 'gps']);
    expect(switchedOff(mapPrefs(), all)).toBe(false);
    expect(stored.has('mapGroupsOff')).toBe(false);
    stored.set('mapGroupsOff', '["gone","track"]');
    expect([...(await load()).mapPrefs().groupsOff]).toEqual(['track']);
  });

  it('keep the coverage for each mower, an older value for the whole device counts as off', async () => {
    stored.set('mapCoverage', 'gps');
    expect((await load()).mapPrefs().coverage).toBe('off');
    stored.set('appSettings', JSON.stringify({mowers: [{id: 't', name: 'Tron', host: 't'}]}));
    stored.set('mower', 't');
    const {mapPrefs, changeMapPrefs} = await load();
    changeMapPrefs.setCoverage('wifi');
    expect(mapPrefs().coverage).toBe('wifi');
    expect(stored.get('mapCoverage')).toBe('gps');
    expect((await load()).mapPrefs().coverage).toBe('wifi');
    stored.delete('mower');
    expect((await load()).mapPrefs().coverage).toBe('off');
  });

  it('take a view of the menu: its layers and groups, without the coverage, the imagery as it is', async () => {
    const {VIEWS, layersOf} = await import('@/lib/mapThings');
    const {mapPrefs, changeMapPrefs, showsView} = await load();
    const shown = () => VIEWS.filter((v) => showsView(mapPrefs(), v, all)).map((v) => v.key);
    expect(shown()).toEqual(['usual']);
    changeMapPrefs.setImagery('be');
    for (const v of VIEWS) {
      changeMapPrefs.toggleLayer('nav');
      changeMapPrefs.setCoverage('gps');
      expect(shown()).toEqual([]);
      changeMapPrefs.setView(v);
      expect(shown()).toEqual([v.key]);
      expect([mapPrefs().imagery, mapPrefs().coverage]).toEqual(['be', 'off']);
      const again = await load();
      expect(VIEWS.filter((w) => again.showsView(again.mapPrefs(), w, all)).map((w) => w.key)).toEqual([v.key]);
    }
    // a group the view leaves out is as usual when it's ticked again
    expect([...mapPrefs().groupsOff]).toEqual(['plan', 'track', 'warnings']);
    changeMapPrefs.setGroup('plan', true);
    expect(layersOf('plan').filter((l) => mapPrefs().hidden.has(l))).toEqual(['planTransit', 'planMopUp']);
  });

  it('keep an imagery off that its group switched off before a view', async () => {
    const {VIEWS} = await import('@/lib/mapThings');
    const {mapPrefs, changeMapPrefs} = await load();
    changeMapPrefs.setImagery('be');
    changeMapPrefs.setGroup('ground', false);
    changeMapPrefs.setView(VIEWS[0]);
    expect([mapPrefs().imagery, mapPrefs().ticked.lastImagery, mapPrefs().showGrid]).toEqual([null, 'be', true]);
  });

  it('keep the same layers hidden while something else is switched', async () => {
    const {mapPrefs, changeMapPrefs} = await load();
    changeMapPrefs.setGroup('warnings', false);
    const {hidden} = mapPrefs();
    changeMapPrefs.toggleGrid();
    expect(mapPrefs().hidden).toBe(hidden);
    changeMapPrefs.toggleLayer('track');
    expect([mapPrefs().hidden.has('track'), mapPrefs().hidden.has('checks')]).toEqual([true, true]);
    changeMapPrefs.setGroup('warnings', true);
    expect(mapPrefs().hidden.has('checks')).toBe(false);
  });

  it('count as switched off only by what the menu offers', async () => {
    const {offersLayer} = await import('@/lib/mapThings');
    const {mapPrefs, changeMapPrefs, switchedOff} = await load();
    const offers = {body: true, swath: true, planParts: true, planMopUp: false, planRest: false, planner: false};
    const off = (planner: boolean) => switchedOff(mapPrefs(), (l) => offersLayer({...offers, planner}, l));
    changeMapPrefs.toggleLayer('margins');
    expect([off(false), off(true)]).toEqual([false, true]);
    changeMapPrefs.toggleLayer('margins');
    changeMapPrefs.setGroup('warnings', false);
    expect([off(false), off(true)]).toEqual([false, true]);
    changeMapPrefs.setGroup('ground', false);
    expect(off(false)).toBe(true);
  });

  it('tell a view by the layers there are to switch', async () => {
    const {VIEWS} = await import('@/lib/mapThings');
    stored.set('mapHidden', JSON.stringify(['margins']));
    const {mapPrefs, showsView} = await load();
    expect(showsView(mapPrefs(), VIEWS[0], () => true)).toBe(false);
    expect(showsView(mapPrefs(), VIEWS[0], (l) => l !== 'margins')).toBe(true);
  });

  it('start without the grid and the outlines on the realistic map, switched there for it alone', async () => {
    const {mapPrefs, changeMapPrefs, realPrefs, switchedOff} = await load();
    const real = () => realPrefs(mapPrefs());
    expect(real().showGrid).toBe(false);
    expect([...real().hidden].sort()).toEqual(['body', 'edges', ...OFF]);
    expect(switchedOff(real(), all), 'nothing the owner switched off').toBe(false);
    real().toggleGrid();
    real().toggleLayer('body');
    expect(real().showGrid).toBe(true);
    expect(real().hidden.has('body')).toBe(false);
    expect([mapPrefs().showGrid, mapPrefs().hidden.has('body')]).toEqual([true, false]);
    expect(stored.get('mapGrid')).toBeUndefined();
    // the others are the same on every map, the hidden layers the same object until one changes
    const {hidden} = real();
    changeMapPrefs.setPlanStyle('solid');
    expect(real().hidden).toBe(hidden);
    real().toggleLayer('track');
    expect(mapPrefs().hidden.has('track')).toBe(true);
    expect(switchedOff(real(), all)).toBe(true);
    const next = await load();
    expect(next.realPrefs(next.mapPrefs()).showGrid).toBe(true);
  });

  it('go back to how the realistic map is at first with a ready-made choice', async () => {
    const {mapPrefs, realPrefs, showsView} = await load();
    const {VIEWS} = await import('@/lib/mapThings');
    const real = () => realPrefs(mapPrefs());
    expect(showsView(real(), VIEWS[0], all)).toBe(true);
    real().toggleLayer('edges');
    expect(showsView(real(), VIEWS[0], all)).toBe(false);
    real().setView(VIEWS[0]);
    expect(showsView(real(), VIEWS[0], all)).toBe(true);
  });
});
