import {press} from '@/lib/press';
import type {ComponentProps} from 'react';

// a button that stops the mower or its blade, for any finger (lib/press). now: as it touches
export default function PressButton({onPress, now, ...rest}: Omit<ComponentProps<'button'>, 'onClick' | 'onPointerDown'> & {onPress: () => void; now?: boolean}) {
  return <button {...rest} {...press(onPress, now)} />;
}
