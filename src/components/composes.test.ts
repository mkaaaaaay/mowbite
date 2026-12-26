import {readFileSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';
import ts from 'typescript';
import {describe, expect, it} from 'vitest';
import {files, rules, src} from '@/test/css';

// The build joins the css files in an order of its own: where two files' classes meet and both set a property, the one that
// comes later wins. Such a property goes in a rule of more weight (e.g. button.x).
type Class = {file: string; name: string};
// the properties of a class on its own, those of its ::after and the like apart
function own({file, name}: Class): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const {selectors, values} of rules(file))
    for (const s of selectors) {
      const [, of, part] = s.match(/^\.([\w-]+)((?:::?[\w-]+)*)$/) ?? [];
      if (of === name) out.set(part, [...(out.get(part) ?? []), ...values.map(([p]) => p).filter((p) => p !== 'composes')]);
    }
  return out;
}
const same = (p: string, q: string) => p === q || p.startsWith(`${q}-`) || q.startsWith(`${p}-`);
// what two classes both set, told in clashes
function check(clashes: Set<string>, where: string, a: Class, b: Class) {
  if (a.file === b.file) return;
  for (const [part, mine] of own(a)) {
    const both = mine.filter((p) => own(b).get(part)?.some((q) => same(p, q)));
    if (both.length) clashes.add(`${where}: ${relative(src, a.file)} .${a.name}${part} and ${relative(src, b.file)} .${b.name}: ${both.join(', ')}`);
  }
}

// the classes of other files the rules of one compose, by its own
const composed = (file: string): [Class, Class][] =>
  rules(file).flatMap(({selectors, values}) =>
    values.flatMap(([p, value]) => {
      const [, others, from] = (p === 'composes' && value.match(/^(.+?)\s+from\s+['"](.+)['"]$/)) || [];
      return (others?.split(/\s+/) ?? []).flatMap((name) => selectors.map((s): [Class, Class] => [{file, name: s.slice(1)}, {file: join(dirname(file), from), name}]));
    }),
  );
const withComposed = (c: Class): Class[] => [c, ...composed(c.file).flatMap(([by, other]) => (by.name === c.name ? withComposed(other) : []))];

describe('classes composed from another css file', () => {
  it('set none of the properties of what they compose', () => {
    const clashes = new Set<string>();
    for (const file of files(/\.module\.css$/)) for (const [by, other] of composed(file)) check(clashes, 'composes', by, other);
    expect([...clashes]).toEqual([]);
  });
});

// the same for two files' classes on one element: side by side in a className, or passed to a component that adds its own
const parsed = new Map(
  files(/\.tsx$/).map((f) => [f, ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)]),
);
const walk = (node: ts.Node, visit: (n: ts.Node) => void) => {
  visit(node);
  node.forEachChild((n) => walk(n, visit));
};
// what a file imports, by its name there; a stylesheet another component hands on (driveStyles) as that stylesheet
function imports(file: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of parsed.get(file)!.statements)
    if (ts.isImportDeclaration(s) && s.importClause) {
      const from = (s.moduleSpecifier as ts.StringLiteral).text;
      const path = from.startsWith('@/') ? join(src, from.slice(2)) : join(dirname(file), from);
      if (s.importClause.name) out.set(s.importClause.name.text, path);
      const named = s.importClause.namedBindings;
      if (named && ts.isNamedImports(named)) for (const e of named.elements) out.set(e.name.text, handedOn(`${path}.tsx`, (e.propertyName ?? e.name).text) ?? path);
    }
  return out;
}
function handedOn(file: string, name: string): string | undefined {
  for (const s of parsed.get(file)?.statements ?? [])
    if (ts.isExportDeclaration(s) && s.exportClause && ts.isNamedExports(s.exportClause))
      for (const e of s.exportClause.elements) if (e.name.text === name && e.propertyName) return imports(file).get(e.propertyName.text);
}
// every className of a file: the element, its line, the css classes in it, whether it takes the className passed in and
// whether it's marked as only text
function classNames(file: string) {
  const from = imports(file);
  const out: {tag: string; line: number; classes: Class[]; takes: boolean; flat: boolean}[] = [];
  walk(parsed.get(file)!, (n) => {
    if (!ts.isJsxAttribute(n) || n.name.getText() !== 'className' || !n.initializer) return;
    const classes: Class[] = [];
    let takes = false;
    walk(n.initializer, (x) => {
      if (ts.isIdentifier(x) && x.text === 'className' && !ts.isPropertyAccessExpression(x.parent)) takes = true;
      if (!ts.isPropertyAccessExpression(x) || !ts.isIdentifier(x.expression)) return;
      const css = from.get(x.expression.text);
      if (css?.endsWith('.module.css')) classes.push({file: css, name: x.name.text});
    });
    const line = n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line + 1;
    const flat = n.parent.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText() === 'data-flat');
    out.push({tag: n.parent.parent.tagName.getText(), line, classes, takes, flat});
  });
  return out;
}

describe('classes of two css files on one element', () => {
  it('set no property both', () => {
    const clashes = new Set<string>();
    let passed = 0;
    for (const file of parsed.keys()) {
      const from = imports(file);
      for (const {tag, classes} of classNames(file)) {
        const where = `${relative(src, file)} <${tag}>`;
        const both = (a: Class, b: Class) => withComposed(a).forEach((x) => withComposed(b).forEach((y) => check(clashes, where, x, y)));
        classes.forEach((a, i) => classes.slice(i + 1).forEach((b) => both(a, b)));
        const component = `${from.get(tag)}.tsx`;
        if (!classes.length || !parsed.has(component)) continue;
        passed++;
        for (const theirs of classNames(component).filter((c) => c.takes)) for (const a of classes) for (const b of theirs.classes) both(a, b);
      }
    }
    expect(passed).toBeGreaterThan(20);
    expect([...clashes]).toEqual([]);
  });
});

// a button without a face of its own is only text and says so (data-flat, globals.css), else it's pressed like one with a face
describe('buttons that are only text', () => {
  const none = /^(none|transparent|0)$/;
  const values = (c: Class, property: string) =>
    withComposed(c).flatMap(({file, name}) => rules(file).flatMap((r) => (r.selectors.includes(`.${name}`) ? r.values.flatMap(([p, v]) => (same(p, property) ? [v] : [])) : [])));
  // pictures and places to tap without words, a choice with a look of its own
  const OTHERS = ['CameraView.module.css .tap', 'LoveMower.module.css .spot', 'ObstacleCard.module.css .icon', 'Login.module.css .pick'];

  it('are marked as that', () => {
    const missed: string[] = [];
    let marked = 0;
    for (const file of parsed.keys())
      for (const {tag, line, classes, flat} of classNames(file)) {
        if (tag !== 'button') continue;
        if (flat) marked++;
        const faces = classes.flatMap((c) => values(c, 'background'));
        const text = faces.length > 0 && faces.every((v) => none.test(v)) && classes.some((c) => values(c, 'border').some((v) => none.test(v)));
        const names = classes.map((c) => `${relative(join(src, 'components'), c.file)} .${c.name}`);
        if (text && !flat && !names.some((n) => OTHERS.includes(n))) missed.push(`${relative(src, file)}:${line} ${names.join(', ')}`);
      }
    expect(marked).toBeGreaterThan(50);
    expect(missed).toEqual([]);
  });
});
