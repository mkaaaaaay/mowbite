// what a stick or pad of the remote control takes: a finger, or the main button of a mouse or pen
export const takesPress = (e: Pick<PointerEvent, 'button'>) => e.button === 0;
// a move with nothing pressed: the press ended without its pointerup reaching the page
export const pressGone = (e: Pick<PointerEvent, 'buttons'>) => e.buttons === 0;
