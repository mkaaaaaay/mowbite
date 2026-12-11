import {readdirSync, readFileSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

// The build joins the css files in an order of its own: a class that composes one of another file and sets a property
// that one sets too wins only while it comes later. Such a property goes in a rule of more weight (e.g. button.x).
const src = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = (dir: string): string[] =>
  readdirSync(dir, {withFileTypes: true}).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.module.css') ? [join(dir, e.name)] : [],
  );

// the declarations of each plain .class rule (also inside @media), by class
function rules(file: string): Map<string, string[]> {
  const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const out = new Map<string, string[]>();
  for (const m of text.matchAll(/(?<=^|[{}])\s*\.([\w-]+)\s*\{([^{}]*)\}/g)) out.set(m[1], [...(out.get(m[1]) ?? []), m[2]]);
  return out;
}
const props = (body: string) =>
  body
    .split(';')
    .map((d) => d.split(':')[0].trim())
    .filter((p) => p && p !== 'composes');

describe('classes composed from another css file', () => {
  it('set none of the properties of what they compose', () => {
    const clashes: string[] = [];
    for (const file of files(src))
      for (const [name, bodies] of rules(file))
        for (const body of bodies)
          for (const m of body.matchAll(/composes:\s*([\w\s-]+?)\s+from\s+['"]([^'"]+)['"]/g)) {
            const base = rules(join(dirname(file), m[2]));
            for (const other of m[1].split(/\s+/)) {
              const theirs = new Set((base.get(other) ?? []).flatMap(props));
              const both = props(body).filter((p) => theirs.has(p));
              if (both.length) clashes.push(`${relative(src, file)} .${name} over ${other}: ${both.join(', ')}`);
            }
          }
    expect(clashes).toEqual([]);
  });
});
