import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';

const kept = vi.hoisted(() => ({drop: null as string | null}));
vi.mock('./RecordingWatch', () => ({useRecordingJob: () => kept}));

const {default: JobNote} = await import('./JobNote');
const html = () => renderToStaticMarkup(createElement(JobNote, {className: 'note'}));

describe('JobNote', () => {
  it('says nothing without a job that may follow the old map', () => {
    kept.drop = null;
    expect(html()).toBe('');
  });

  it('says the interrupted mow still follows the old map, or may', () => {
    kept.drop = 'left';
    expect(html()).toContain('still follows the old map');
    kept.drop = 'doubt';
    expect(html()).toMatch(/data-job-doubt.*may still follow the old map/);
  });
});
