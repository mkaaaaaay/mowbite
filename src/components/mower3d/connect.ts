type Spot = readonly [number, number];

// the line of a value to its part and the dot there, written only where it moved (the browser lays the page out again
// otherwise)
export function connect(g: Element, from: Spot, to: Spot) {
  const [x, y] = to.map((v) => v.toFixed(1));
  const path = `M${from.map((v) => v.toFixed(1))}L${x},${y}`;
  const [line, dot] = g.children;
  if (line.getAttribute('d') === path) return;
  line.setAttribute('d', path);
  dot.setAttribute('cx', x);
  dot.setAttribute('cy', y);
}
