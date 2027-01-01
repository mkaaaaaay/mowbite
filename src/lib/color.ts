// a color as #rrggbb, one from the theme (var(--…)) as it is now
export function asHex(color: string): string {
  const name = /^var\((--[\w-]+)\)$/.exec(color)?.[1];
  if (name) return typeof window === 'undefined' ? '#000000' : asHex(getComputedStyle(document.documentElement).getPropertyValue(name).trim());
  const short = /^#([\da-f])([\da-f])([\da-f])$/i.exec(color);
  return (short ? `#${short.slice(1).map((c) => c + c).join('')}` : color).toLowerCase();
}

export const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// a color with that opacity over another
export function mixOver(top: string, opacity: number, ground: string): string {
  const under = rgbOf(ground);
  return `#${rgbOf(top)
    .map((v, i) => Math.round(v * opacity + under[i] * (1 - opacity)).toString(16).padStart(2, '0'))
    .join('')}`;
}

// sRGB to CIE L*a*b* (D65)
function labOf(hex: string) {
  const [r, g, b] = rgbOf(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 841) / 108 + 4 / 29);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

// how far apart two colors look (CIE76)
export function colorDistance(a: string, b: string): number {
  const [p, q] = [labOf(a), labOf(b)];
  return Math.hypot(...p.map((v, i) => v - q[i]));
}
