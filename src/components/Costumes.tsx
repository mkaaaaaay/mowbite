'use client';

// what the eaters and the mower's icon wear on halloween, drawn in the eater's 64 box

export function WitchHat() {
  return (
    <g>
      <path
        d="M13.6 14.2 C16.8 9.2 19 3.4 21.6 -2.6 C23 -5.6 26.6 -7 30.2 -5.4 C26.8 -4.4 25.6 -1.4 25.9 2.6 C26.2 7.8 28.6 11.4 32.4 14.2 Z"
        fill="#3b2a5a"
        stroke="#241838"
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      <path d="M15.5 11.4 C20.3 12.7 26.1 12.7 30.6 11.5 L31.6 13.2 C26.6 14.6 19.8 14.6 14.6 13.1 Z" fill="#ff9800" />
      <rect x="21.4" y="11.6" width="3.2" height="2.6" rx="0.4" fill="none" stroke="#ffd54f" strokeWidth="0.8" />
      <ellipse cx="23" cy="14.6" rx="12.6" ry="2.5" fill="#2a1d42" />
      <path d="M21.2 5.2 l0.6 1.3 1.4 0.1 -1.1 0.9 0.4 1.4 -1.3 -0.8 -1.2 0.8 0.4 -1.4 -1.1 -0.9 1.4 -0.1 Z" fill="#ffd54f" />
    </g>
  );
}

// the same for the mower's icon on the map, any icon: upright over it, in the icon's -1..1 box. high: a side view (a
// figure, the openmower), its top is higher
export function MapHat({high}: {high?: boolean}) {
  return (
    <g transform={`translate(0 ${high ? -1.05 : -0.45}) scale(0.075) translate(-23 -14.6)`}>
      <WitchHat />
    </g>
  );
}
