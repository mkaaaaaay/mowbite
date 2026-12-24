import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';

const link = vi.hoisted(() => ({connected: false, unreachable: false}));
vi.mock('@/hooks/useMowerState', () => ({useMowerStateValue: (select: (l: typeof link) => unknown) => select(link)}));
vi.mock('next/link', () => ({default: (p: Record<string, unknown>) => createElement('a', p)}));

const {default: NoConnection} = await import('./NoConnection');
const html = (connected: boolean, unreachable: boolean, ...words: (string | false)[]) => {
  Object.assign(link, {connected, unreachable});
  return renderToStaticMarkup(createElement(NoConnection, null, ...words));
};

describe('NoConnection', () => {
  it('is connecting at first', () => {
    expect(html(false, false)).toMatch(/^<p[^>]*>connecting…<\/p>$/);
  });

  it("then says the mower can't be reached, with the way to its address", () => {
    const card = html(false, true);
    expect(card).toContain('reach the mower. Is it turned on and on the same network?');
    expect(card).toMatch(/<a href="\/settings#mowers"[^>]*>Mowers and their addresses are in the settings\./);
  });

  it("gives way to the page's own words once connected", () => {
    expect(html(true, false, 'loading…')).toBe('loading…');
    expect(html(true, false, false)).toBe('');
  });

  it('waits for the mower where the page says nothing of its own', () => {
    expect(html(true, false)).toMatch(/^<p[^>]*>waiting for the mower…<\/p>$/);
  });
});
