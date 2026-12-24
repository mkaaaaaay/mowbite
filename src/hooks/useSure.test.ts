import {afterEach, describe, expect, it, vi} from 'vitest';
import {newPage, rendered} from '@/test/hooks';
import {useSure} from './useSure';

vi.mock('react', async () => (await import('@/test/hooks')).react);
const render = () => rendered(useSure);

afterEach(() => {
  vi.useRealTimers();
  newPage();
});

describe('two taps to be sure', () => {
  it('keeps a question asked again right after a yes for its whole time', () => {
    vi.useFakeTimers();
    const go = vi.fn();
    render().confirm('delete', go);
    vi.advanceTimersByTime(1000);
    render().confirm('delete', go);
    expect(go).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    render().confirm('delete', go);
    expect(render().sure).toBe('delete');
    // past the first question's 4 s, within the new one's
    vi.advanceTimersByTime(3000);
    expect(render().sure).toBe('delete');
    vi.advanceTimersByTime(1000);
    expect(render().sure).toBeNull();
  });
});
