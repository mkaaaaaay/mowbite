import type {PlannerSetting} from './mowerBody';
import {layoutWorks} from './plannerFields';

// The outline passes, the passes around obstacles and the lane spacing picked by the planner itself (auto_layout). It
// says which settings that covers, for all areas which of them no area goes by (ignored), and with an area's plan which
// ones that one didn't go by (no_effect).

export interface Layout {
  // it counts for one area at least
  works: boolean;
  on: boolean;
  // both
  active: boolean;
  covers: (key: string) => boolean;
  // set, but it changes nothing: for an area with a plan as the plan says, else as for all areas
  unused: (key: string) => boolean;
  // the planner picks it in place of what's set
  picks: (key: string) => boolean;
  // the area's plan goes without it and nothing is picked in its place either
  gone: (key: string) => boolean;
  // the planner picks some of them, for all areas: all of them for every area
  any: boolean;
  everywhere: boolean;
  // on, but the planner can't pick anything for this area
  refused: boolean;
}

// on: as switched just now. noEffect: from the area's plan
export function layoutOf(all: Record<string, PlannerSetting>, on: boolean, noEffect?: string[]): Layout {
  const layout = all.auto_layout;
  const works = layoutWorks(all);
  const active = on && works;
  const list = layout?.covers ?? [];
  const covers = (key: string) => list.includes(key);
  const unused = (key: string) => !!layout && (noEffect ? noEffect.includes(key) : !!all[key]?.ignored);
  const refused = !!noEffect?.includes('auto_layout');
  const picks = (key: string) => on && !refused && covers(key) && unused(key);
  // (the overlap is set with the lane spacing: a narrow strip alone still goes by it)
  const rows = list.filter((key) => key !== 'overlap' || !covers('lane_spacing_mode'));
  return {
    works,
    on,
    active,
    covers,
    unused,
    picks,
    gone: (key) => !!noEffect?.includes(key) && !picks(key),
    any: list.some(picks),
    everywhere: rows.every((key) => !all[key]?.settable || picks(key)),
    refused: active && refused,
  };
}
