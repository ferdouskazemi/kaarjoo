import { describe, expect, it } from 'vitest';
import { interleaveSourceResults } from '../handler.js';

const job = (id: string, company: string, title: string, postedAt?: string) => ({ id, url: `https://x.example/${id}`, company, title, postedAt });

describe('interleaveSourceResults', () => {
  it('lets every source contribute before the cap instead of the first sources filling it', () => {
    const remoteBoard = Array.from({ length: 50 }, (_, i) => job(`r${i}`, `Remote Co ${i}`, 'Frontend Engineer'));
    const boardA = [job('a1', 'Acme', 'Frontend Engineer'), job('a2', 'Acme', 'Web Developer')];
    const boardB = [job('b1', 'Beta', 'React Developer')];
    const out = interleaveSourceResults([remoteBoard, boardA, boardB], 6);
    expect(out.map((j) => j.id)).toEqual(['r0', 'a1', 'b1', 'r1', 'a2', 'r2']);
  });

  it("puts each source's newest postings first, undated last", () => {
    const out = interleaveSourceResults(
      [[job('old', 'A', 'X', '2026-01-01T00:00:00Z'), job('undated', 'A', 'Y'), job('new', 'A', 'Z', '2026-11-30T00:00:00Z')]],
      10
    );
    expect(out.map((j) => j.id)).toEqual(['new', 'old', 'undated']);
  });

  it('drops repeated URLs and keeps at most three cities of the same role', () => {
    const same = Array.from({ length: 6 }, (_, i) => job(`s${i}`, 'Bjak', 'Full Stack Engineer'));
    const out = interleaveSourceResults([same, [job('s0', 'Bjak', 'Full Stack Engineer'), job('other', 'Bjak', 'Designer')]], 50);
    expect(out.map((j) => j.id)).toEqual(['s0', 'other', 's1', 's2']);
  });
});
