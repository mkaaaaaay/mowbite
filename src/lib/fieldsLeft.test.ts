import {describe, expect, it} from 'vitest';
import {fieldsLeft, leadsAway} from './fieldsLeft';

describe('leaving the fields of a group', () => {
  const [server, token, button] = ['server', 'token', 'button'].map((name) => ({name}) as unknown as Node);
  const currentTarget = {contains: (n: Node | null) => n === server || n === token};
  const body = {};

  it('counts once the focus goes elsewhere, not to the other field', () => {
    expect(fieldsLeft({target: server, currentTarget, relatedTarget: token}, body)).toBe(false);
    expect(fieldsLeft({target: token, currentTarget, relatedTarget: button}, body)).toBe(true);
    expect(fieldsLeft({target: token, currentTarget, relatedTarget: null}, body)).toBe(true);
  });

  it("doesn't count when only the window lost the focus: the field stays the active one", () => {
    expect(fieldsLeft({target: token, currentTarget, relatedTarget: null}, token)).toBe(false);
  });

  it('leads away from them with a link, a tab or a fold, not with a button or nothing', () => {
    const to = (tag: string) => ({closest: (selector: string) => (selector.split(', ').includes(tag) ? {} : null)});
    expect(['a', '[role=tab]', 'summary'].map((tag) => leadsAway(to(tag)))).toEqual([true, true, true]);
    expect(leadsAway(to('button'))).toBe(false);
    expect(leadsAway(null)).toBe(false);
  });
});
