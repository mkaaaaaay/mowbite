import {useId} from 'react';

interface IconProps {
  size?: number;
}

export function PlayIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

// a round arrow, the normal way round (clockwise) or the other (reverse)
export function TurnIcon({size = 20, reverse = false}: IconProps & {reverse?: boolean}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={reverse ? {transform: 'scaleX(-1)'} : undefined} aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.34-5.66" />
      <path d="M20 4v5h-5" />
    </svg>
  );
}

export function PauseIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <rect x="6" y="5" width="4" height="14" rx="1.5" />
      <rect x="14" y="5" width="4" height="14" rx="1.5" />
    </svg>
  );
}

export function HomeIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 11.5 12 4l8 7.5" />
      <path d="M6 10v9a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-9" />
      <path d="M10 20v-6h4v6" />
    </svg>
  );
}

export function SkipIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M5 5v14l9-7z" />
      <rect x="16" y="5" width="3" height="14" />
    </svg>
  );
}

export function WarningIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3 2 20h20L12 3z" />
      <line x1="12" y1="10" x2="12" y2="14" />
      <circle cx="12" cy="17.3" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function BatteryIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="7" width="18" height="10" rx="2" />
      <line x1="22" y1="10.5" x2="22" y2="13.5" />
      <rect x="4" y="9" width="10" height="6" fill="currentColor" stroke="none" />
    </svg>
  );
}

export const line = {fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round'} as const;

export function PencilIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="m13.5 6.5 4 4" />
    </svg>
  );
}

// a winding path with a start point, for recording by driving
export function RouteIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <circle cx="6" cy="18" r="2" />
      <path d="M8 18h8a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h10" />
    </svg>
  );
}

export function UndoIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  );
}

export function RedoIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M15 14l5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </svg>
  );
}

export function CheckIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

export function ScissorsIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M8.1 8.1 20 20M8.1 15.9 20 4" />
    </svg>
  );
}

// two overlapping shapes becoming one
export function MergeIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <rect x="3" y="3" width="11" height="11" rx="2" />
      <rect x="10" y="10" width="11" height="11" rx="2" />
    </svg>
  );
}

// a shape with a bite taken out where another one lies over it
export function SubtractIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M14 10V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h5" />
      <rect x="10" y="10" width="11" height="11" rx="2" strokeDasharray="2.5 2.5" />
    </svg>
  );
}

// a horseshoe magnet: points that snap, an area laid against another
export function MagnetIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M5 3h5v9a2 2 0 0 0 4 0V3h5v9a7 7 0 0 1-14 0Z" />
      <path d="M5 7h5M14 7h5" />
    </svg>
  );
}

// arrows all four ways: moving something by hand until it fits
export function MoveIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M12 3v18M3 12h18" />
      <path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
    </svg>
  );
}

// a wiggly line smoothed out
export function SimplifyIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M3 17 7 13l3 3 4-6 3 3 4-5" />
      <circle cx="3" cy="17" r="0.6" />
      <circle cx="21" cy="8" r="0.6" />
    </svg>
  );
}

export function TrashIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M4 7h16M10 11v6M14 11v6" />
      <path d="M6 7l1 13h10l1-13M9 7V4h6v3" />
    </svg>
  );
}

// recording: a pin where a point goes
export function PinIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 1 1 13 0C18.5 15.4 12 21 12 21Z" />
      <circle cx="12" cy="10.5" r="2.2" />
    </svg>
  );
}

// points set along the way by themselves
export function AutoPointsIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M3 18c4-1 5-8 9-8s5 6 9 4" strokeDasharray="0.1 4.2" />
      <circle cx="3" cy="18" r="1.4" fill="currentColor" />
      <circle cx="21" cy="14" r="1.4" fill="currentColor" />
      <path d="M15 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1z" strokeWidth={1.6} />
    </svg>
  );
}

// an outline closed and done
export function OutlineDoneIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M4 17V7l7-3 9 4-2 11-9 1z" strokeDasharray="3 2.4" />
      <path d="m8.5 12.5 2.5 2.5 5-5.5" />
    </svg>
  );
}

// recording a new line: a dot in a ring
export function RecordIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3.5" fill="currentColor" />
    </svg>
  );
}

// the blade from above
export const BLADE = (
  <>
    <circle cx="12" cy="12" r="2" />
    <path d="M12 10c0-4 1.5-6 4-7-1 3-1 5-3 7M14 12c4 0 6 1.5 7 4-3-1-5-1-7-3M12 14c0 4-1.5 6-4 7 1-3 1-5 3-7M10 12c-4 0-6-1.5-7-4 3 1 5 1 7 3" />
  </>
);

export function BladeIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      {BLADE}
    </svg>
  );
}

// struck through, a gap around the stroke: what switches it off
export function BladeOffIcon({size = 20}: IconProps) {
  const gap = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <mask id={gap}>
        <rect width="24" height="24" fill="#fff" stroke="none" />
        <path d="M2 2l20 20" stroke="#000" strokeWidth={5} />
      </mask>
      <g mask={`url(#${gap})`}>{BLADE}</g>
      <path d="M2 2l20 20" />
    </svg>
  );
}

export function CloseIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

// how fast: a gauge
export function SpeedIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M6.3 18.7a8 8 0 1 1 11.4 0" />
      <path d="m12 13 3.5-3.5" />
      <circle cx="12" cy="13" r="1.2" />
    </svg>
  );
}

// the phone turned on its side
export function RotateIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <rect x="3" y="9" width="14" height="9" rx="2" />
      <path d="M8 4h5a5 5 0 0 1 5 5v1" />
      <path d="m16 8 2 2 2-2" />
    </svg>
  );
}

// the map's own buttons: zoom, layers, follow the mower, the whole map, keep it at the top
export function PlusIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function MinusIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M5 12h14" />
    </svg>
  );
}

export function LayersIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M12 3 3 8l9 5 9-5-9-5Z" />
      <path d="m3 12 9 5 9-5" />
      <path d="m3 16 9 5 9-5" />
    </svg>
  );
}

export function FollowIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
      <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
    </svg>
  );
}

export function FitIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </svg>
  );
}

// back out of the whole screen
export function ShrinkIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
    </svg>
  );
}

export function PulseIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M3 12h4l3-7 4 14 3-7h4" />
    </svg>
  );
}

export function SparkIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <path d="M8 0l1.9 6.1L16 8l-6.1 1.9L8 16l-1.9-6.1L0 8l6.1-1.9z" />
    </svg>
  );
}

export function CubeIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10" />
    </svg>
  );
}

export function SlidersIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
      <circle cx="16" cy="7" r="3" />
      <circle cx="8" cy="17" r="3" />
    </svg>
  );
}

export function FromBelowIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M4 10h16M7 10V6h10v4M12 21v-7M9 17l3-3 3 3" />
    </svg>
  );
}

export function ResetViewIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4" />
    </svg>
  );
}

// a camera's picture, off: not shown
export function CameraIcon({size = 20, off = false}: IconProps & {off?: boolean}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <rect x="3" y="7" width="12" height="10" rx="2" />
      <path d="m15 11 6-3v8l-6-3" />
      {off && <path d="M4 4l16 16" />}
    </svg>
  );
}

// a photo taken by a camera, off: gone
export function PhotoIcon({size = 20, off = false}: IconProps & {off?: boolean}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M4.5 7.5h2.6L8.7 5h6.6l1.6 2.5h2.6A1.5 1.5 0 0 1 21 9v8.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5V9a1.5 1.5 0 0 1 1.5-1.5Z" />
      <circle cx="12" cy="13" r="3.2" />
      {off && <path d="M3 3.5l18 17.5" />}
    </svg>
  );
}

// a microphone
export function MicIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

// corners of a box around a dot: what the mower recognises in its picture
export function DetectIcon({size = 20, off = false}: IconProps & {off?: boolean}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 4l16 16" />}
    </svg>
  );
}

export function PushPinIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="M9 3h6l-1 6 4 3v2H6v-2l4-3-1-6Z" />
      <path d="M12 14v7" />
    </svg>
  );
}

// a little arrow to the right: a row that opens something
export function ChevronIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

// a clock turned back: an older state was brought back
export function TurnedBackIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M4 12a8 8 0 1 0 2.34-5.66" />
      <path d="M4 4v5h5" />
      <path d="M12 8v4l3 2" />
    </svg>
  );
}

// two sheets: copies the text beside it
export function CopyIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </svg>
  );
}

// an open book, in front of a link to a guide
export function GuideIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M3 5h5a4 4 0 0 1 4 4v11a3 3 0 0 0-3-3H3z" />
      <path d="M21 5h-5a4 4 0 0 0-4 4v11a3 3 0 0 1 3-3h6z" />
    </svg>
  );
}

// a padlock, its shackle open or shut; without a size the page's style sizes it
export function LockIcon({open, size}: IconProps & {open: boolean}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d={open ? 'M8 11V7a4 4 0 0 1 7.5-2' : 'M8 11V7a4 4 0 0 1 8 0v4'} />
    </svg>
  );
}

// an eye, struck through while what it shows is hidden
export function EyeIcon({size = 20, shut}: IconProps & {shut: boolean}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {shut && <path d="M4 4l16 16" />}
    </svg>
  );
}

export function BackIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line}>
      <path d="m15 6-6 6 6 6" />
    </svg>
  );
}

// a crescent moon, for a quiet time
export function MoonIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.2 15.3A9 9 0 0 1 8.7 3.8a9 9 0 1 0 11.5 11.5z" />
    </svg>
  );
}

// a shield: with a tick it watches, with two bars it's paused, with a mark it's the alarm itself
const SHIELD = {plain: '', tick: 'M8.6 12.2l2.4 2.4 4.6-4.9', bars: 'M10 9.5v5M14 9.5v5', mark: 'M12 8v4.6M12 15.9v.1'};
export function ShieldIcon({size = 20, sign = 'plain'}: IconProps & {sign?: keyof typeof SHIELD}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d={`M12 3l7.5 2.8v5.4c0 4.6-3.1 8-7.5 9.8-4.4-1.8-7.5-5.2-7.5-9.8V5.8z${SHIELD[sign]}`} />
    </svg>
  );
}
// the dock, a house with a flash
export function DockIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M4 11.5 12 4l8 7.5M6 10v9a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-9M12.8 11.2l-2.4 3.2h3.2l-2.4 3.2" />
    </svg>
  );
}
export function TreeIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M12 21v-7M12 17l3-2.4M7.6 14.5a4.2 4.2 0 0 1-1-8 5.6 5.6 0 0 1 10.8 0 4.2 4.2 0 0 1-1 8zM5 21h14" />
    </svg>
  );
}
// a lawn mown in stripes
export function StripesIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <rect x="3.5" y="3.5" width="17" height="17" rx="3.5" />
      <path d="M8.5 20.5 20.5 8.5M3.5 15.5l12-12" />
    </svg>
  );
}
export function SunIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4" />
    </svg>
  );
}
export function HandIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M7 12.5V6.2a1.4 1.4 0 0 1 2.8 0V11M9.8 10.6V4.6a1.4 1.4 0 0 1 2.8 0v6M12.6 10.8V5.6a1.4 1.4 0 0 1 2.8 0v6.2M15.4 12V8.4a1.4 1.4 0 0 1 2.8 0v5.8c0 4-2.4 6.6-6 6.6-3 0-4.6-1.4-6-4L4 13.4a1.4 1.4 0 0 1 2.4-1.4z" />
    </svg>
  );
}
// a light bulb, in front of showing a light on the mower
export function BulbIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M12 2.5a6.5 6.5 0 0 0-3.8 11.8V17h7.6v-2.7A6.5 6.5 0 0 0 12 2.5zM9 21h6" />
    </svg>
  );
}

// a list with ticks, for the setup
export function ChecklistIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="m3.5 6 1.5 1.5L8 4.5M3.5 12.5 5 14l3-3M3.5 19l1.5 1.5L8 17.5M12 6h9M12 12.5h9M12 19h9" />
    </svg>
  );
}

// a ruler, for sizes and calibration
export function RulerIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <rect x="2" y="8" width="20" height="8" rx="1.5" />
      <path d="M6 8v3M10 8v4M14 8v3M18 8v4" />
    </svg>
  );
}

// a loudspeaker with waves, for sounds
export function SpeakerIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
    </svg>
  );
}

// the arcs of a Wi-Fi signal, with an arrow pointing out where it is passed on
export function WifiIcon({size = 20, out = false}: IconProps & {out?: boolean}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.7 16a5 5 0 0 1 6.6 0" />
      <circle cx="12" cy="19.5" r="0.6" />
      {out && <path d="M17 3h4v4M21 3l-5 5" />}
    </svg>
  );
}

// what a signal doesn't reach is drawn this pale
const UNLIT = 0.28;
const lit = (on: boolean) => (on ? undefined : UNLIT);

// how strong the Wi-Fi is, like on a phone. arcs: how many of the two are full
export function WifiSignalIcon({size = 24, arcs}: IconProps & {arcs: number}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.25} strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="17.7" r="1.95" fill="currentColor" stroke="none" />
      <path d="M7.4 12.7a10.4 10.4 0 0 1 9.2 0" opacity={lit(arcs > 0)} />
      <path d="M3.35 8.6a15.4 15.4 0 0 1 17.3 0" opacity={lit(arcs > 1)} />
    </svg>
  );
}

// no Wi-Fi: its arcs struck through
export function WifiOffIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M3 3l18 18M2 9.2a14.5 14.5 0 0 1 4.6-3M10.4 5.1A14.5 14.5 0 0 1 22 9.2M5.4 12.8a9.7 9.7 0 0 1 4.8-2.6M14.9 10.6a9.7 9.7 0 0 1 3.7 2.2M8.7 16.3a5 5 0 0 1 5.6-.9" />
      <circle cx="12" cy="19.7" r="0.6" fill="currentColor" />
    </svg>
  );
}

// the bars of a mobile signal
export function SignalIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M5 20v-4M10 20v-8M15 20V8M20 20V4" />
    </svg>
  );
}

// a globe, for the way from away
export function GlobeIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3Z" />
    </svg>
  );
}

// a prompt in a terminal
export function TerminalIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <rect x="2.5" y="4.5" width="19" height="15" rx="2" />
      <path d="m7 10 3 2.5L7 15M12.5 15H17" />
    </svg>
  );
}

// a radio mast sending, for the correction data
export function MastIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M12 11v10M8.5 21 12 11l3.5 10M9.5 17h5M7.5 7.5a6 6 0 0 0 0 5M16.5 7.5a6 6 0 0 1 0 5" />
      <circle cx="12" cy="9.5" r="1" />
    </svg>
  );
}

// a satellite: a square body, a plain solar panel each side with a gap, a signal arc below
export function SatelliteIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <g transform="rotate(45 11 11)">
        <rect x="8.25" y="8.25" width="5.5" height="5.5" rx="0.8" />
        <rect x="0.5" y="9.25" width="5" height="3.5" rx="0.4" fill="currentColor" strokeWidth={1.2} />
        <rect x="16.5" y="9.25" width="5" height="3.5" rx="0.4" fill="currentColor" strokeWidth={1.2} />
      </g>
      <path d="M3 15a8 8 0 0 0 6 6M3 19a4 4 0 0 0 2 2" />
    </svg>
  );
}

// a traffic cone, for obstacles
export function ConeIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M10 4h4l5 16H5zM7.8 13h8.4M9 8.5h6M3 20h18" />
    </svg>
  );
}

// a cloud with rain, for rain and the automatic mode
export function RainIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M7 16a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 8a4 4 0 0 1 0 8M8 19l-1 2M12 19l-1 2M16 19l-1 2" />
    </svg>
  );
}

// a closed book, for the journal; the open one is the guides'
export function JournalIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM4 19a2 2 0 0 1 2-2h13M9 8h6" />
    </svg>
  );
}

// blades of grass in two tufts with a gap between, for the leftovers
export function LeftoversIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path
        d="M2 20Q2 15 1.5 11Q3.5 15 4 20zM4.5 20Q4.5 12 6.5 5Q7.5 13 7.5 20zM8 20Q8.5 16 10 12.5Q10 16.5 10.5 20zM22 20Q22 15 22.5 11Q20.5 15 20 20zM19.5 20Q19.5 12 17.5 5Q16.5 13 16.5 20zM16 20Q15.5 16 14 12.5Q14 16.5 13.5 20z"
        fill="currentColor"
        strokeWidth={1}
      />
    </svg>
  );
}

// lanes back and forth on a lawn, for the planner
export function PlannerIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M8 17V8.5a1.75 1.75 0 0 1 3.5 0v7a1.75 1.75 0 0 0 3.5 0V7" />
    </svg>
  );
}

// an arrow down in a circle, for updates
export function UpdateIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v8M8.5 12.5l3.5 3.5 3.5-3.5" />
    </svg>
  );
}

// a drive, for the data on the mower
export function StorageIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <ellipse cx="12" cy="6" rx="8" ry="3" />
      <path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
    </svg>
  );
}

// a parcel, for the support package
export function PackageIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M12 3 20.5 7.5v9L12 21l-8.5-4.5v-9zM3.5 7.5 12 12l8.5-4.5M12 12v9M7.7 5.2l8.6 4.6" />
    </svg>
  );
}

// a sheet with a folded corner, for the garden file
export function FileIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5" />
    </svg>
  );
}

// a bell, for notifications
export function BellIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4" />
    </svg>
  );
}

// a palette, for the appearance
export function PaletteIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M12 3a9 9 0 0 0 0 18c1.4 0 2-1 1.5-2.2-.5-1.2.2-2.3 1.5-2.3h2.5a3.5 3.5 0 0 0 3.5-3.5C21 7 17 3 12 3z" />
      <circle cx="7.5" cy="11" r="0.6" />
      <circle cx="10" cy="7.5" r="0.6" />
      <circle cx="14.5" cy="7.5" r="0.6" />
    </svg>
  );
}

// a phone, for this app
export function PhoneIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
      <path d="M11 18.5h2" />
    </svg>
  );
}

// a robotic mower from the side: a flat wedge, a big wheel at the back and a small one in front
export function MowerIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M2.5 15v-2.5a2 2 0 0 1 2-2H10l11 4.5V15z" />
      <circle cx="7" cy="16" r="3.5" />
      <circle cx="18.5" cy="17" r="2" />
    </svg>
  );
}

// a magnifying glass, for the search
export function SearchIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </svg>
  );
}

// handed on to another app
export function ShareIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <circle cx="18" cy="5.5" r="2.6" />
      <circle cx="6" cy="12" r="2.6" />
      <circle cx="18" cy="18.5" r="2.6" />
      <path d="m8.3 10.8 7.4-4.1M8.3 13.2l7.4 4.1" />
    </svg>
  );
}
// a key taken back
export function BackspaceIcon({size = 20}: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M8.5 5.5H20a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H8.5L2.5 12zM12 9.5l5 5M17 9.5l-5 5" />
    </svg>
  );
}
