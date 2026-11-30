import { describe, it, expect, afterAll } from 'vitest';
import path from 'node:path';
import { ApplicationEngine } from '../engine.js';
import { JobPosting, UserProfile } from '@kaarjoo/shared';

describe('ApplicationEngine Core', () => {
  const fixturesDir = path.resolve(__dirname, '../../fixtures');
  const engine = new ApplicationEngine({ headless: true });

  const mockProfile: UserProfile = {
    id: 'usr_engine_test',
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    contact: {
      fullName: 'Nader Moradi',
      email: 'nader.moradi@example.com',
      phone: '+1 555-0188',
      location: 'Berlin, Germany',
      linkedinUrl: 'https://linkedin.com/in/nadermoradi',
      githubUrl: 'https://github.com/nadermoradi',
    },
    experiences: [
      {
        id: 'exp_1',
        title: 'Senior Backend Engineer',
        company: 'Klarna',
        startDate: '2020-05',
        isCurrent: true,
        achievements: [],
        skillsUsed: ['Go', 'Kubernetes'],
      },
    ],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
    targetTitles: ['Senior Backend Engineer'],
    workAuthorization: ['EU'],
  };

  const ghUrl = `file://${path.join(fixturesDir, 'greenhouse_mock.html').replace(/\\/g, '/')}`;

  const mockJob: JobPosting = {
    id: 'job_test_gh_1',
    sourceId: 'src_gh',
    sourceName: 'Greenhouse',
    canonicalUrl: ghUrl,
    applyUrl: ghUrl,
    title: 'Senior Software Engineer',
    company: 'Stripe',
    location: 'Remote, US',
    remoteType: 'remote',
    descriptionMarkdown: 'Job description for senior engineer...',
    requirements: ['Go', 'Kubernetes'],
    atsType: 'greenhouse',
    contentHash: 'hash_123',
  };

  it('queues an application in review mode', () => {
    const record = engine.queueApplication({
      job: mockJob,
      profile: mockProfile,
      tailoredResumePath: path.join(fixturesDir, 'test_resume.pdf'),
      coverLetterText: 'Please accept my application.',
      mode: 'review',
    });

    expect(record.id).toBeDefined();
    expect(record.status).toBe('queued');
    expect(record.atsType).toBe('greenhouse');
    expect(engine.getApplication(record.id)).toBeDefined();
  });

  it('executes queued application in Review Mode and halts on final step with screenshot and checklist', async () => {
    const record = engine.queueApplication({
      job: mockJob,
      profile: mockProfile,
      tailoredResumePath: path.join(fixturesDir, 'test_resume.pdf'),
      coverLetterText: 'Please accept my application.',
      mode: 'review',
      answers: {
        work_auth: 'Yes',
      },
    });

    const executed = await engine.executeApplication(record.id, {
      profile: mockProfile,
      tailoredResumePath: path.join(fixturesDir, 'test_resume.pdf'),
      coverLetterText: 'Please accept my application.',
      answers: {
        work_auth: 'Yes',
      },
    });

    expect(executed.status).toBe('needs_review');
    expect(executed.screenshotBeforeSubmit).toBeDefined();
    expect(executed.reviewChecklist.length).toBeGreaterThanOrEqual(8);
    expect(executed.filledFields.length).toBeGreaterThanOrEqual(8);

    // User approves in UI -> triggers final submit
    const submitted = await engine.submitReviewedApplication(record.id);
    expect(submitted.status).toBe('submitted');
    expect(submitted.submittedAt).toBeDefined();
  }, 40000);

  it('fills an open question with the answer given in the app, then allows submit', async () => {
    const ashbyUrl = `file://${path.join(fixturesDir, 'ashby_modern_mock.html').replace(/\\/g, '/')}`;
    const record = engine.queueApplication({
      job: { ...mockJob, id: 'job_test_ashby_answers', applyUrl: ashbyUrl, canonicalUrl: ashbyUrl, atsType: 'ashby', company: 'Acme' },
      profile: mockProfile,
      tailoredResumePath: path.join(fixturesDir, 'test_resume.pdf'),
      mode: 'review',
    });
    const executed = await engine.executeApplication(record.id, {
      profile: mockProfile,
      tailoredResumePath: path.join(fixturesDir, 'test_resume.pdf'),
      answers: { work_authorization: 'Yes', visa_sponsorship: 'No' },
    });
    expect(executed.status).toBe('needs_review');
    const open = executed.reviewChecklist.filter((i) => i.status === 'empty_required');
    expect(open.map((i) => i.label)).toEqual([
      'This role is based in our New York office. Are you able to work from the office 3 days per week?',
    ]);

    // An answer that is not one of the choices is refused, nothing is ticked.
    const refused = await engine.answerFields(record.id, [{ fieldId: open[0].id, value: 'Maybe later' }]);
    expect(refused.results[0].ok).toBe(false);
    expect(refused.missingRequiredFields).toHaveLength(1);

    const answered = await engine.answerFields(record.id, [{ fieldId: open[0].id, value: 'No, I’m only able to work remotely' }]);
    expect(answered.results[0]).toEqual({ fieldId: open[0].id, ok: true });
    expect(answered.missingRequiredFields).toEqual([]);
    expect(answered.reviewChecklist.find((i) => i.id === open[0].id)?.value).toBe('No, I’m only able to work remotely');
    await engine.cancelApplication(record.id);
  }, 40000);

  it('allows cancelling an application', async () => {
    const record = engine.queueApplication({
      job: mockJob,
      profile: mockProfile,
    });

    const cancelled = await engine.cancelApplication(record.id);
    expect(cancelled.status).toBe('cancelled');
  });
});
