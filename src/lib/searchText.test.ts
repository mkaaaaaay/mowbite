import {describe, expect, it} from 'vitest';
import {marked, plain, searchWords} from './searchText';

const hits = (text: string, query: string) =>
  marked(text, searchWords(query))
    .filter((p) => p.hit)
    .map((p) => p.text);

describe('the text of a search', () => {
  it('is compared in lower case and without accents', () => {
    expect(plain('Größe')).toBe('grosse');
    expect(plain('Lautstärke')).toBe('lautstarke');
    expect(searchWords('  Talk   VOLUME ')).toEqual(['talk', 'volume']);
  });

  it('marks what matched as it is written, in pieces that give the text again', () => {
    expect(marked('Talk volume 80 %', ['volume'])).toEqual([
      {text: 'Talk ', hit: false},
      {text: 'volume', hit: true},
      {text: ' 80 %', hit: false},
    ]);
    expect(hits('Sprachlautstärke 80 %', 'lautstarke')).toEqual(['lautstärke']);
    expect(hits('Größe des Mähers', 'grosse mah')).toEqual(['Größe', 'Mäh']);
    expect(hits('Straße', 'ss')).toEqual(['ß']);
    expect(hits('Wi-Fi extender', 'wi fi')).toEqual(['Wi', 'Fi']);
    expect(marked('Docking', ['xyz'])).toEqual([{text: 'Docking', hit: false}]);
    expect(marked('Docking', [])).toEqual([{text: 'Docking', hit: false}]);
  });

  it('marks every place a word is found, overlapping ones as one', () => {
    expect(hits('Update updates', 'update')).toEqual(['Update', 'update']);
    expect(hits('Mowing', 'mow owi')).toEqual(['Mowi']);
  });
});
