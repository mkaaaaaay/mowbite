const POINTS = ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'];
// the point of the compass nearest to a direction, in degrees clockwise from east
export const compass = (deg: number): string => POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
