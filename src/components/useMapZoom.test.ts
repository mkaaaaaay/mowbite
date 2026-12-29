import {afterEach, expect, test, vi} from 'vitest';
import {pageWaits} from './useMapZoom';

afterEach(() => vi.unstubAllGlobals());

test('the grass and the leaves wait until the last hold on them ends', () => {
  const marks = new Set<string>();
  const el = {setAttribute: (name: string) => marks.add(name), removeAttribute: (name: string) => marks.delete(name)};
  vi.stubGlobal('document', {querySelectorAll: () => [el]});
  const moved = pageWaits();
  const turned = pageWaits();
  expect(marks.size).toBe(1);
  moved();
  expect(marks.size).toBe(1);
  turned();
  expect(marks.size).toBe(0);
});
