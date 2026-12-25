'use client';

import {useEffect, useMemo, useRef, useState} from 'react';
import {tr, useLang} from '@/lib/i18n';
import {SearchIcon} from '@/components/icons';
import {marked, matchesAll, searchWords} from '@/lib/searchText';

// what matches in a group: its title, its line, or inside it the label of a setting or what a button says (read from
// the page, so the groups stay the one place the texts are written)
interface Hit {
  id: string;
  title: string;
  icon: string;
  // the setting or the button, none when the group itself matched
  label?: string;
  where?: HTMLElement;
  // the group's line, when the group matched by it alone
  hint?: string;
}

const LABELS = ':scope > div :is(label, h2, summary, button, a)';
const MAX_HITS = 40;

// a label's own words, without the field or the buttons inside it
function labelText(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('input, select, textarea, button, small, svg, [role="status"]').forEach((n) => n.remove());
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

// the groups (one can be a link to a page of its own) named like the search first with what matched inside them, then the
// others, each as on the page
function find(words: string[]): Hit[] {
  const named: Hit[] = [];
  const others: Hit[] = [];
  document.querySelectorAll<HTMLElement>('[role="tabpanel"] :is(details[id]:has(> summary [data-title]), a[id]:has([data-title]))').forEach((g) => {
    const head = g.matches('a') ? g : g.querySelector(':scope > summary');
    const titleEl = head?.querySelector('[data-title]');
    const title = titleEl ? labelText(titleEl) : '';
    const hint = head?.querySelector('small')?.textContent ?? '';
    const icon = head?.querySelector('[data-icon]')?.innerHTML ?? '';
    const base = {id: g.id, title, icon};
    const byTitle = matchesAll(title, words);
    const hits = byTitle ? named : others;
    // a button named like its group is the group
    const seen = new Set<string>([title]);
    const before = hits.length;
    if (byTitle) hits.push(base);
    else if (matchesAll(title + ' ' + hint, words)) hits.push({...base, hint});
    g.querySelectorAll(LABELS).forEach((l) => {
      // a button on its own with plain words: one inside a label belongs to that, a row of several parts is no name
      if (l.matches('button, a') && (l.closest('label, summary') || l.querySelector(':scope > :not(svg)'))) return;
      const label = labelText(l);
      if (label.length < 3 || label.length > 90 || seen.has(label) || !matchesAll(label, words)) return;
      seen.add(label);
      hits.push({...base, label, where: l as HTMLElement});
    });
    // found by nothing else, only by one of its other words: that word under the title
    const word = hits.length === before && g.dataset.words?.split(', ').find((k) => matchesAll(`${title} ${hint} ${k}`, words));
    if (word) hits.push({...base, hint: word});
  });
  return [...named, ...others].slice(0, MAX_HITS);
}

// to the group (its tab, opened and scrolled to) and in it to the setting, which shows for a moment. to the page of one
// that's a link
function go(hit: Hit) {
  const link = document.getElementById(hit.id);
  if (link?.matches('a')) return link.click();
  history.replaceState(null, '', window.location.pathname + window.location.search);
  window.location.hash = hit.id;
  setTimeout(() => {
    const found = hit.where?.isConnected ? hit.where : document.getElementById(hit.id);
    if (!found) return;
    // in a line that's folded: opened up with it
    const inside = found.matches('summary') ? found.parentElement! : found;
    for (let d = inside.parentElement?.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
    if (found === hit.where) found.scrollIntoView({block: 'center'});
    found.dataset.found = '';
    found.onanimationend = (e) => {
      if (e.target !== found) return;
      delete found.dataset.found;
      found.onanimationend = null;
    };
  }, 120);
}

// a text of a hit, what was searched marked in it
function Marked({text, words}: {text: string; words: string[]}) {
  return marked(text, words).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text));
}

// the page only needs to know whether there is a search, so the keys don't draw it again
export function SettingsSearch({onSearching, styles}: {onSearching: (searching: boolean) => void; styles: Record<string, string>}) {
  useLang();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const searching = query.trim() !== '';
  const words = useMemo(() => searchWords(query), [query]);
  const box = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const pick = (hit: Hit) => {
    setQuery('');
    go(hit);
  };
  // up and down through the hits, up from the first back into the field; escape empties the field from a hit too
  const walk = (e: React.KeyboardEvent<HTMLUListElement>) => {
    if (e.key === 'Escape') {
      setQuery('');
      box.current?.focus();
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const item = (e.target as HTMLElement).closest('li');
    const next = (e.key === 'ArrowDown' ? item?.nextElementSibling : item?.previousElementSibling)?.querySelector('button');
    if (!next && e.key === 'ArrowDown') return;
    e.preventDefault();
    (next ?? box.current)?.focus();
  };
  useEffect(() => onSearching(searching), [searching, onSearching]);
  useEffect(() => {
    if (!searching) return;
    // read from the page after it has drawn, and again when a group or a setting comes or goes (the mower tells what it
    // has later); a live value changing its text is no reason
    const read = () => {
      const next = find(words);
      setHits((old) => (old.length === next.length && old.every((h, i) => h.id === next[i].id && h.label === next[i].label && h.hint === next[i].hint) ? old : next));
    };
    read();
    let frame = 0;
    const watch = new MutationObserver((changes) => {
      if (!changes.some((c) => [...c.addedNodes, ...c.removedNodes].some((n) => n.nodeType === Node.ELEMENT_NODE))) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    });
    document.querySelectorAll('[role="tabpanel"]').forEach((p) => watch.observe(p, {childList: true, subtree: true}));
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [words, searching]);
  return (
    <>
      <div className={styles.searchBox}>
        <SearchIcon size={18} />
        <input
          ref={box}
          type="search"
          className={styles.search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQuery('');
            else if (e.key === 'Enter' && hits[0]) pick(hits[0]);
            else if (e.key === 'ArrowDown' && hits[0]) {
              e.preventDefault();
              list.current?.querySelector('button')?.focus();
            }
          }}
          enterKeyHint="go"
          placeholder={tr('Search settings')}
          aria-label={tr('Search settings')}
          autoCapitalize="off"
          autoCorrect="off"
        />
      </div>
      {searching && (
        <ul ref={list} className={styles.hits} aria-label={tr('Search settings')} onKeyDown={walk}>
          {hits.length === 0 && <li className={styles.dim}>{tr('No settings found for “{q}”.', {q: query.trim()})}</li>}
          {hits.map((h) => (
            <li key={h.id + (h.label ?? '')}>
              <button type="button" onClick={() => pick(h)}>
                <span className={styles.groupIcon} dangerouslySetInnerHTML={{__html: h.icon}} />
                <span className={styles.groupTitle}>
                  <span>
                    <Marked text={h.title} words={words} />
                    {h.label && (
                      <>
                        {' › '}
                        <Marked text={h.label} words={words} />
                      </>
                    )}
                  </span>
                  {h.hint && (
                    <small>
                      <Marked text={h.hint} words={words} />
                    </small>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
