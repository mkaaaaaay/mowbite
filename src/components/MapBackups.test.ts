import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import type {BackupInfo, Backups} from '@/lib/backups';
import MapBackups, {backupLabel} from './MapBackups';

const nothing = async () => {};
// the list's lines as text, a "|" between the parts of the markup
const said = (backups: Backups, mapSha: string | null = null) => {
  const html = renderToStaticMarkup(
    createElement(MapBackups, {backups, mapSha, onCreate: nothing, onPreview: nothing, onDelete: nothing, onDownload: nothing, onDownloadGeo: nothing, onFile: () => {}, geo: null}),
  );
  return {html, text: html.replace(/&#x27;/g, "'").replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')};
};
const at = (day: number, over: Partial<BackupInfo>): BackupInfo => ({id: String(day), t: Date.UTC(2020, 0, day, 12) / 1000, name: '', areas: 2, auto: true, size: 1, ...over});
const kept = (sha256: string, fits = true) => ({kept: {sha256, fits}});
const KEEP = {auto: 30, hand: 50};

describe("the container's backups", () => {
  it('stay one list, a name is optional', () => {
    const {html, text} = said({list: [at(9, {name: 'before saving'}), at(8, {name: 'Mine', auto: false}), ...[7, 6, 5, 4, 3, 2].map((d) => at(d, {}))], keep: KEEP}, 'ab');
    expect(html.match(/<ul/g)).toHaveLength(1);
    expect(html.match(/<li/g)).toHaveLength(8);
    expect(text).toMatch(/\|[^|]+ · before saving\|2 areas\|Preview\|/);
    expect(html).toContain('placeholder="Name (optional)"');
    expect(html).not.toContain('disabled');
    expect(text).toContain('Before every save the current map is backed up automatically, and the last 30 are kept.');
    for (const s of ['Created by you', 'Automatic|', 'Show more', '|current map|', 'no longer matches']) expect(text).not.toContain(s);
  });
});

describe('the backups MowBite OS keeps itself', () => {
  const list = [
    at(9, {name: 'before a recording', ...kept('aa')}),
    at(8, {name: 'Spring', auto: false, ...kept('ab')}),
    at(7, {name: 'First', auto: false, ...kept('bb', false)}),
    at(6, {name: '', ...kept('cc', false)}),
    at(3, {name: 'Old one', auto: false}),
    at(2, {name: '', auto: false}),
  ];

  it('those made by hand come first, each named with the time below, then the automatic ones by their time', () => {
    const {text} = said({list, keep: KEEP, byMower: true}, 'ab');
    const [, own, auto] = text.split(/Created by you\|4\||Automatic\|2\|/);
    const when = (day: number) => backupLabel(at(day, {}));
    const buttons = '|Preview|Download|Delete|';
    expect(own).toBe(
      `Spring|current map|${when(8)} · 2 areas${buttons}First|no longer matches|${when(7)} · 2 areas${buttons}Old one|${when(3)} · 2 areas${buttons}${when(2)}|2 areas${buttons}`,
    );
    // one made before something the app doesn't know has no word for it
    expect(auto.startsWith(`${when(9)}|before a recording · 2 areas${buttons}${when(6)}|no longer matches|2 areas${buttons}`)).toBe(true);
  });

  it('a group without any is left out, five automatic ones show at first', () => {
    const many = [9, 8, 7, 6, 5, 4].map((d) => at(d, kept('aa')));
    const {html, text} = said({list: many, keep: KEEP, byMower: true});
    expect(text).not.toContain('Created by you');
    expect(text).toContain('Automatic|6|');
    expect(html.match(/<li/g)).toHaveLength(5);
    expect(text).toContain('|Show more|');
    expect(said({list: many.slice(1), keep: KEEP, byMower: true}).text).not.toContain('Show more');
    const none = said({list: [], keep: KEEP, byMower: true});
    expect(none.text).toContain('No backups yet.');
    expect(none.html).not.toContain('<h3');
  });

  it('need a name, and say how many the mower keeps and that one before a change is missing', () => {
    const {html, text} = said({list: [], keep: {auto: 12, hand: 50}, byMower: true, failed: Date.UTC(2020, 0, 5, 12) / 1000});
    expect(html).toMatch(/placeholder="Backup name"[^>]*>\s*<button[^>]*disabled/);
    expect(text).toContain('It keeps up to 12 of the newest backups. Your own stay until you delete them.');
    expect(text).toContain(`The mower couldn't back up the map before the last change (${backupLabel(at(5, {}))}). Check its free storage.`);
  });
});
