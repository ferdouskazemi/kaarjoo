import { describe, it, expect, afterAll } from 'vitest';
import path from 'node:path';
import type { ApplicationRecord, JobPosting, UserProfile } from '@kaarjoo/shared';
import { ApplicationEngine } from '../engine.js';

describe('Acceptance B: Browser Window Lifetime, Single-Window Queue & Session Reuse', () => {
  const fixturesDir = path.resolve(__dirname, '../../fixtures');
  const ghUrl = `file://${path.join(fixturesDir, 'greenhouse_mock.html').replace(/\\/g, '/')}`;

  const closedEvents: ApplicationRecord[] = [];
  let promotedPromise: Promise<ApplicationRecord> | null = null;

  const engine = new ApplicationEngine({
    // Default maxConcurrentContexts = 1 in review mode; headless only if explicitly set in env for headless runners, otherwise headed/xvfb compatible
    headless: process.env.DISPLAY ? false : true,
    onSessionClosed: (record) => {
      closedEvents.push({ ...record });
      // Mimic Rust supervisor auto-promoting next ready_to_fill item on sessionClosed
      const nextReady = engine.getAllApplications().find((a) => a.status === 'ready_to_fill');
      if (nextReady) {
        promotedPromise = engine.executeApplication(nextReady.id, {
          profile: mockProfile,
          tailoredResumePath: path.join(fixturesDir, 'test_resume.pdf'),
          coverLetterText: 'Auto-promoted application.',
          answers: { work_auth: 'Yes' },
        });
      }
    },
  });

  const mockProfile: UserProfile = {
    id: 'usr_lifecycle_test',
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    contact: {
      fullName: 'Farid Ahmadi',
      email: 'farid.ahmadi@example.org',
      phone: '+93 70 111 2233',
      location: 'Kabul, Afghanistan',
      linkedinUrl: 'https://linkedin.com/in/faridahmadi',
    },
    experiences: [
      {
        id: 'exp_acc',
        title: 'Senior Accountant',
        company: 'Relief Finance Org',
        startDate: '2021-01',
        isCurrent: true,
        achievements: ['Managed IFRS and QuickBooks ledgers'],
        skillsUsed: ['IFRS', 'QuickBooks'],
      },
    ],
    education: [],
    skills: [{ id: 'sk_1', name: 'IFRS' }, { id: 'sk_2', name: 'QuickBooks' }],
    languages: [],
    certifications: [],
    targetTitles: ['Senior Accountant'],
    workAuthorization: ['AF'],
  };

  const makeJob = (id: string, company: string): JobPosting => ({
    id,
    sourceId: 'acbar',
    sourceName: company,
    canonicalUrl: ghUrl,
    applyUrl: ghUrl,
    title: 'Senior Grants Accountant',
    company,
    location: 'Kabul, Afghanistan',
    remoteType: 'on-site',
    descriptionMarkdown: 'Manage IFRS reporting and QuickBooks grants ledger.',
    requirements: ['IFRS', 'QuickBooks'],
    atsType: 'greenhouse',
    contentHash: `hash_${id}`,
  });

  afterAll(async () => {
    await engine.closeAllSessions();
  });

  it('queues second review window, reuses live session on retry, handles window close -> auto-promotes queued app, and clears via closeAll', async () => {
    const app1 = engine.queueApplication({
      id: 'app_b_1',
      job: makeJob('job_b_1', 'CARE Afghanistan'),
      profile: mockProfile,
      tailoredResumePath: path.join(fixturesDir, 'test_resume.pdf'),
      coverLetterText: 'Cover 1',
      mode: 'review',
      answers: { work_auth: 'Yes' },
    });
    const app2 = engine.queueApplication({
      id: 'app_b_2',
      job: makeJob('job_b_2', 'NRC'),
      profile: mockProfile,
      tailoredResumePath: path.join(fixturesDir, 'test_resume.pdf'),
      coverLetterText: 'Cover 2',
      mode: 'review',
      answers: { work_auth: 'Yes' },
    });

    const ctxParams = {
      profile: mockProfile,
      tailoredResumePath: path.join(fixturesDir, 'test_resume.pdf'),
      coverLetterText: 'Cover',
      answers: { work_auth: 'Yes' },
    };

    // Step 1: Fill 1 opens 1 window
    const res1 = await engine.executeApplication(app1.id, ctxParams);
    expect(res1.status).toBe('needs_review');
    expect(engine.getOpenSessionCount()).toBe(1);

    // Step 2: Fill 2 is queued as 'ready_to_fill' (never failed with max concurrent contexts error)
    const res2 = await engine.executeApplication(app2.id, ctxParams);
    expect(res2.status).toBe('ready_to_fill');
    expect(res2.stopMessage).toBeUndefined();
    expect(engine.getOpenSessionCount()).toBe(1);

    // Step 3: Retry fill on open app1 reuses the same session (window count stays 1, still needs_review)
    const retryRes = await engine.executeApplication(app1.id, ctxParams);
    expect(retryRes.status).toBe('needs_review');
    expect(retryRes.stopMessage).toBeUndefined();
    expect(engine.getOpenSessionCount()).toBe(1);

    // Step 4: Simulate user closing window 1 directly
    const internalCtx = (engine as any).contexts.get(app1.id);
    expect(internalCtx).toBeDefined();
    await internalCtx.page.close();

    // Wait briefly for close listener + promoted fill 2
    await new Promise((r) => setTimeout(r, 300));
    expect(closedEvents.length).toBeGreaterThanOrEqual(1);
    expect(closedEvents[0].id).toBe(app1.id);
    expect(closedEvents[0].status).toBe('needs_user');
    expect(closedEvents[0].stopReason).toBe('review_window_closed');
    expect(closedEvents[0].stopMessage).toContain('Click Reopen to continue');

    expect(promotedPromise).not.toBeNull();
    const res2Opened = await promotedPromise!;
    expect(res2Opened.id).toBe(app2.id);
    expect(res2Opened.status).toBe('needs_review');
    expect(engine.getOpenSessionCount()).toBe(1);

    // Step 5: closeAllSessions closes remaining window cleanly with 0 open contexts and no failed error rows
    const closedCount = await engine.closeAllSessions();
    expect(closedCount).toBe(1);
    expect(engine.getOpenSessionCount()).toBe(0);
    expect(engine.getAllApplications().some((a) => a.status === 'failed')).toBe(false);
  }, 60000);
});
