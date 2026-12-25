import type {PointerEvent} from 'react';
import {describe, expect, it, vi} from 'vitest';
import {press} from './press';

// a button 100 wide and 50 high at 0/0, and events as the browser sends them to it
class Button extends EventTarget {
  disabled = false;
  getBoundingClientRect = () => ({left: 0, right: 100, top: 0, bottom: 50});
}
const event = (type: string, more: object = {}) => Object.assign(new Event(type, {cancelable: true}), more);

function setup(now = false) {
  const act = vi.fn();
  const button = new Button();
  const on = press(act, now);
  return {
    act,
    button,
    down: (more: object = {}) =>
      on.onPointerDown({currentTarget: button, pointerType: 'touch', pointerId: 1, isPrimary: true, ...more} as unknown as PointerEvent<HTMLButtonElement>),
    up: (clientX: number, clientY: number, pointerId = 1) => button.dispatchEvent(event('pointerup', {clientX, clientY, pointerId})),
    cancel: () => button.dispatchEvent(event('pointercancel', {pointerId: 1})),
    // whether the browser still makes a click of the touch
    clicks: () => button.dispatchEvent(event('touchend')),
    click: on.onClick,
  };
}

describe('press', () => {
  it('acts once as the finger lifts, without a click after it', () => {
    const b = setup();
    b.down();
    expect(b.act).not.toHaveBeenCalled();
    b.up(50, 25);
    expect(b.act).toHaveBeenCalledTimes(1);
    expect(b.clicks()).toBe(false);
    b.up(50, 25);
    expect(b.act).toHaveBeenCalledTimes(1);
  });
  it('takes a finger that slipped a little off the button, not one that went elsewhere', () => {
    const b = setup();
    b.down();
    b.up(120, 25);
    expect(b.act).toHaveBeenCalledTimes(1);
    b.down();
    b.up(50, 90);
    b.down();
    b.up(-30, 25);
    expect(b.act).toHaveBeenCalledTimes(1);
  });
  it('acts as a second finger touches, or any with now', () => {
    const b = setup();
    b.down({isPrimary: false, pointerId: 2});
    expect(b.act).toHaveBeenCalledTimes(1);
    b.up(50, 25, 2);
    expect(b.act).toHaveBeenCalledTimes(1);
    const n = setup(true);
    n.down();
    n.up(50, 25);
    expect(n.act).toHaveBeenCalledTimes(1);
    expect(n.clicks()).toBe(false);
  });
  it('lets go when the browser takes the touch for a scroll, another finger lifting changes nothing', () => {
    const b = setup();
    b.down();
    b.cancel();
    b.up(50, 25);
    expect(b.act).not.toHaveBeenCalled();
    b.down();
    b.up(50, 25, 7);
    expect(b.act).not.toHaveBeenCalled();
    b.up(50, 25);
    expect(b.act).toHaveBeenCalledTimes(1);
  });
  it('leaves the mouse and the keys to the click, and a locked button alone', () => {
    const b = setup(true);
    b.down({pointerType: 'mouse'});
    expect(b.act).not.toHaveBeenCalled();
    expect(b.clicks()).toBe(true);
    b.click();
    expect(b.act).toHaveBeenCalledTimes(1);
    b.button.disabled = true;
    b.down();
    expect(b.act).toHaveBeenCalledTimes(1);
  });
});
