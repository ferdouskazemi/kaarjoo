import { describe, expect, it } from 'vitest';
import { documentsReadyFor, draftKey, parseDrafts, placeholdersOf } from '../AcademicDocumentsDialog.js';

const job = { id: 'job1', title: 'Biology Instructor', company: 'Example College' };

describe('academic document drafts', () => {
  it('keeps posting letters per job and general documents once', () => {
    expect(draftKey('cover_letter', job)).toBe('cover_letter:job1');
    expect(draftKey('academic_cv', job)).toBe('academic_cv');
    expect(draftKey('cover_letter', null)).toBe('cover_letter');
  });

  it('counts a document as ready only when saved with no prompt left', () => {
    const drafts = parseDrafts(
      JSON.stringify({
        academic_cv: { markdown: '# Name\n## Education', updatedAt: 'x' },
        'cover_letter:job1': { markdown: 'Dear committee, [Write why this college.]', updatedAt: 'x' },
        teaching_philosophy: { markdown: 'My belief is that students learn by doing.', updatedAt: 'x' },
      })
    );
    expect(documentsReadyFor(drafts, job).sort()).toEqual(['cv', 'teaching_philosophy']);
    expect(placeholdersOf('A [Write a line here.] B')).toEqual(['[Write a line here.]']);
    expect(parseDrafts('not json')).toEqual({});
  });
});
