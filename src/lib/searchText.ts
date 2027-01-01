// lower case without accents, so "grosse" finds "Größe"
export const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

export const searchWords = (query: string) => plain(query).split(/\s+/).filter(Boolean);

export const matchesAll = (text: string, words: string[]) => {
  const flat = plain(text);
  return words.every((w) => flat.includes(w));
};

// a text in pieces as it is written, those that match one of the words marked
export function marked(text: string, words: string[]): {text: string; hit: boolean}[] {
  // each letter with the place in the plain text it starts at (one letter can be two there, or none)
  const letters = [...text];
  const starts: number[] = [];
  let flat = '';
  for (const letter of letters) {
    starts.push(flat.length);
    flat += plain(letter);
  }
  const hit = new Array<boolean>(flat.length).fill(false);
  for (const word of words.filter(Boolean)) for (let at = flat.indexOf(word); at >= 0; at = flat.indexOf(word, at + 1)) hit.fill(true, at, at + word.length);
  const pieces: {text: string; hit: boolean}[] = [];
  letters.forEach((letter, i) => {
    const end = starts[i + 1] ?? flat.length;
    // a letter that is nothing in the plain text (an accent on its own) goes with the one before
    const last = pieces.at(-1);
    const on = end > starts[i] ? hit.slice(starts[i], end).some(Boolean) : (last?.hit ?? false);
    if (last?.hit === on) last.text += letter;
    else pieces.push({text: letter, hit: on});
  });
  return pieces;
}
