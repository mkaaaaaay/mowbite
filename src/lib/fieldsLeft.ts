// whether a blur leaves the fields inside the element that listens: not a step to another one of them, nor the window
// losing the focus, its active element stays then
export const fieldsLeft = (
  e: {target: unknown; currentTarget: {contains(n: Node | null): boolean}; relatedTarget: unknown},
  active: unknown = document.activeElement,
) => active !== e.target && !e.currentTarget.contains(e.relatedTarget as Node | null);

// the focus went to what takes the fields out of sight: a link, a tab or a fold
export const leadsAway = (to: unknown) => !!(to as Element | null)?.closest('a, [role=tab], summary');
