import { describe, expect, it } from 'vitest';
import { repairTruncatedJson } from '../llamaRuntime.js';

describe('repairTruncatedJson', () => {
  it('keeps the finished entries of an answer cut off mid-way', () => {
    const cut = '{"experiences":[{"line":1,"title":"Engineer","company":"A"},{"line":5,"title":"Lead","company":"B, \\"Q\\" Inc"},{"line":9,"tit';
    expect(repairTruncatedJson(cut)).toEqual({
      experiences: [
        { line: 1, title: 'Engineer', company: 'A' },
        { line: 5, title: 'Lead', company: 'B, "Q" Inc' },
      ],
    });
  });

  it('gives nothing when no entry was finished', () => {
    expect(repairTruncatedJson('{"experiences":[{"title":"Eng')).toBeUndefined();
    expect(repairTruncatedJson('{"exp')).toBeUndefined();
  });
});
