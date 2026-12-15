import {describe, expect, it} from 'vitest';
import {timeToCommit} from './TimeInput';

describe('timeToCommit', () => {
  it('takes what was typed once, leaves an untouched or unchanged field', () => {
    expect(timeToCommit(null, '10:00', false)).toBeNull();
    expect(timeToCommit('10:00', '10:00', false)).toBeNull();
    expect(timeToCommit('11:30', '10:00', false)).toBe('11:30');
  });

  it('takes an empty field only where it means something', () => {
    expect(timeToCommit('', '10:00', false)).toBeNull();
    expect(timeToCommit('', '10:00', true)).toBe('');
    expect(timeToCommit('', '', true)).toBeNull();
  });
});
