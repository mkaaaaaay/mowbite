import type {Pen, Point} from './play';
import type {Moment, Shot, StagePlay} from './stage';

// a stage played on as the page does, with what's written over it and where, the colors drawn in and those of the rings, and
// how far what's drawn reaches
export function played<Shown>(play: StagePlay<Shown>, calm = false) {
  const moment: Moment = {time: 0, stood: 0, saved: null, dt: 0, calm};
  return (shown: Shown, seconds: number, saved = false): Shot & {words: string[]; spots: Point[]; inks: string[]; rings: string[]; wide: number} => {
    let shot!: Shot;
    let [words, spots, inks, rings, wide]: [string[], Point[], string[], string[], number] = [[], [], [], [], 0];
    const pen: Pen = {
      line: (_points, ink) => inks.push(ink),
      dot() {},
      ring: (_at, _r, ink) => rings.push(ink),
      area: (points) => (wide = (Math.max(...points.map(([x]) => x)) - Math.min(...points.map(([x]) => x))) / 2),
      text(word, at) {
        words.push(word);
        spots.push(at);
      },
    };
    for (let t = 0; t < seconds; t += 0.05) {
      moment.dt = 0.05;
      moment.time += 0.05;
      moment.stood += 0.05;
      moment.saved = saved ? (moment.saved ?? -0.05) + 0.05 : null;
      shot = play.shoot(shown, moment);
      [words, spots, inks, rings, wide] = [[], [], [], [], 0];
      play.over(pen, ([x, y]) => [x, y], shown, moment);
    }
    return {...shot, words, spots, inks, rings, wide};
  };
}
export const isGreen = ({picture: {color}}: Shot) => color[1] > color[2] && color[1] > color[0];
