import { describe, expect, it } from 'vitest';
import { classifyApplyMethod, JobPostingSchema } from '@kaarjoo/shared';
import { jobFromPastedText } from '../importText.js';

// A job added by pasting its text (2026-12-06): for postings the app may not read, such as
// LinkedIn's. Nothing is fetched. Made-up postings.
const description =
  'About the job\nNorthwind Labs is hiring a Senior Frontend Engineer to build our customer portal in React and TypeScript. This is a part-time, hybrid role in San Diego.';

describe('jobFromPastedText', () => {
  it('makes a valid job without a link, which the app never opens and applies to by hand', () => {
    const job = jobFromPastedText({ text: description, title: ' Senior Frontend Engineer ', company: 'Northwind Labs', location: 'San Diego, CA' });
    expect(JobPostingSchema.safeParse(job).success).toBe(true);
    expect(job.canonicalUrl).toMatch(/^kaarjoo:\/\/pasted\/[0-9a-f]{16}$/);
    expect(job.title).toBe('Senior Frontend Engineer');
    expect(job.sourceId).toBe('pasted');
    expect(job.remoteType).toBe('hybrid');
    expect(job.employmentType).toBe('part-time');
    expect(job.descriptionMarkdown).toContain('customer portal');
    expect(classifyApplyMethod(job)).toBe('manual');
  });

  it("keeps a LinkedIn link as the job's own page, without tracking, and never as something to fill", () => {
    const job = jobFromPastedText({
      text: description,
      title: 'Senior Frontend Engineer',
      company: 'Northwind Labs',
      url: 'https://www.linkedin.com/jobs/view/senior-frontend-engineer-at-northwind-4012345678/?trk=public_jobs&refId=abc',
    });
    expect(job.canonicalUrl).toBe('https://www.linkedin.com/jobs/view/4012345678/');
    expect(job.sourceId).toBe('linkedin');
    expect(classifyApplyMethod(job)).toBe('manual');
    // The same posting pasted twice is one job.
    expect(jobFromPastedText({ text: `${description} More.`, title: 'Other', company: 'X', url: 'https://www.linkedin.com/jobs/search/?currentJobId=4012345678' }).id).toBe(job.id);
  });

  it('refuses too little text, a missing title or company, and a link that is not a web address', () => {
    expect(() => jobFromPastedText({ text: 'Frontend role', title: 'Engineer', company: 'Acme' })).toThrow(/IMPORT_NOT_A_JOB|too short/);
    expect(() => jobFromPastedText({ text: description, title: ' ', company: 'Acme' })).toThrow(/title and a company/);
    expect(() => jobFromPastedText({ text: description, title: 'Engineer', company: 'Acme', url: 'not a link' })).toThrow(/web address/);
  });
});
