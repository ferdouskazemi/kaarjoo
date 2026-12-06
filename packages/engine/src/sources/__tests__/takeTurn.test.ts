import { describe, expect, it } from 'vitest';
import { takeTurn } from '../handler.js';

describe('university sites asked in turn', () => {
  it('asks every site over a few searches when there are more than one search asks', () => {
    const sites = Array.from({ length: 10 }, (_, i) => `site${i}`);
    const asked = new Set<string>();
    const first = takeTurn(sites, 'test-a', 4);
    expect(first).toHaveLength(4);
    for (let search = 0; search < 3; search++) for (const s of search === 0 ? first : takeTurn(sites, 'test-a', 4)) asked.add(s);
    expect(asked.size).toBe(10); // 3 searches x 4 cover all 10
  });

  it('asks all of a short list every time', () => {
    expect(takeTurn(['a', 'b'], 'test-b', 4)).toEqual(['a', 'b']);
  });
});
