import { describe, expect, it } from 'vitest';
import type { JobPosting, UserProfile } from '@kaarjoo/shared';
import { rankJob } from '../rerank.js';
import { MatchingService } from '../handler.js';
import type { LocalLlamaRuntime } from '../../ai/llamaRuntime.js';
import { academicSearchQuery, ACADEMIC_SOURCE_IDS } from '../../sources/handler.js';

// A made-up applicant: a doctorate in microbiology whose job titles are industry titles.
const profile = {
  id: 'p',
  contact: {},
  targetTitles: ['Research Scientist'],
  skills: [{ id: 's1', name: 'PCR' }],
  experiences: [{ id: 'e', title: 'Research Scientist', company: 'Example Labs', achievements: ['Ran PCR assays'], skillsUsed: [] }],
  education: [
    { id: 'd1', degree: 'Ph.D.', fieldOfStudy: 'Microbiology', institution: 'Example University' },
    { id: 'd2', degree: 'B.Sc.', fieldOfStudy: 'Biology', institution: 'Example College' },
  ],
} as unknown as UserProfile;

const job = (title: string, company: string, descriptionMarkdown: string): JobPosting =>
  ({
    id: title,
    sourceId: 'insidehighered',
    sourceName: 'Inside Higher Ed Careers',
    canonicalUrl: 'https://example.org/j',
    applyUrl: 'https://example.org/j',
    title,
    company,
    remoteType: 'on-site',
    descriptionMarkdown,
    requirements: [],
    atsType: 'insidehighered',
    contentHash: 'h',
  }) as JobPosting;

const faculty = job(
  'Microbiology Instructor - Part-Time Faculty Pool',
  'Example Valley College',
  "Part-time faculty pool. Minimum qualifications: Master's in any biological science or the equivalent. Teach microbiology lecture and lab."
);
const history = job('Lecturer in History', 'Example Valley College', "Minimum qualifications: Master's in history.");

describe('academic jobs on the academic track', () => {
  it('ranks a faculty job by discipline and degree instead of the industry job titles', () => {
    const off = rankJob(profile, faculty);
    const on = rankJob(profile, faculty, undefined, undefined, { academicTrack: true });
    expect(off.overallScore).toBeLessThan(45); // judged by the industry titles: a weak match
    expect(on.overallScore).toBeGreaterThanOrEqual(70);
    expect(on.overallScore - off.overallScore).toBeGreaterThanOrEqual(30);
    expect(on.topReasons[0]).toMatch(/Microbiology meets the Biological Sciences minimum qualifications/);
  });

  it('keeps a faculty job in a subject the degrees do not cover low', () => {
    const on = rankJob(profile, history, undefined, undefined, { academicTrack: true });
    expect(on.overallScore).toBeLessThan(45);
  });
});

describe('academic jobs through the whole ranking (both passes)', () => {
  it('keeps academic scoring when the embedding pass refines the scores', async () => {
    // Regression for 2026-12-03: the refining pass dropped the academic track, so the installed
    // app ranked faculty jobs by the industry titles again (33-35 with an unrelated reason).
    const runtime = {
      isEmbeddingModelAvailable: () => true,
      isInstructModelAvailable: () => false,
      embedText: async () => ({ vector: Float32Array.from([1, 0, 0]), modelId: 'fake' }),
    } as unknown as LocalLlamaRuntime;
    const ranked = await new MatchingService().rankAllJobsAsync(profile, [faculty], undefined, { runtime, academicTrack: true });
    expect(ranked[0].match.overallScore).toBeGreaterThanOrEqual(70);
    expect(ranked[0].match.topReasons[0]).toMatch(/meets the Biological Sciences minimum qualifications/);
  });
});

describe('academic search plan in the engine', () => {
  it('asks the academic boards for the subjects of the degrees', () => {
    const q = academicSearchQuery({ titles: ['Research Scientist'], degrees: ['Ph.D. | Microbiology', 'B.Sc. | Biology'], limit: 40 });
    expect(q.titles).toEqual(expect.arrayContaining(['Biology Instructor', 'Microbiology Instructor']));
    expect(q.keywords).toEqual(expect.arrayContaining(['microbiology']));
    expect(ACADEMIC_SOURCE_IDS.has('insidehighered')).toBe(true);
  });

  it('falls back to the query when no degree is known', () => {
    const q = academicSearchQuery({ titles: ['Biology Lecturer'], limit: 40 });
    expect(q.titles).toEqual(['Biology Lecturer']);
  });
});
