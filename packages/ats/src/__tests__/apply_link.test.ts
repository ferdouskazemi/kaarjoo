import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { FormField, JobPosting, UserProfile } from '@kaarjoo/shared';
import { ApplicationEngine } from '../engine.js';
import {
  APPLY_LINK_MESSAGES,
  isApplyLabel,
  looksLikeApplicationForm,
  looksLikeAuthUrl,
  pickApplyTarget,
  type RawApplyCandidate,
} from '../applyLink.js';

describe('Apply link classification (pure)', () => {
  it('recognises Apply labels in English and Persian, and rejects upsells', () => {
    for (const label of ['Apply', 'Apply now', 'Apply Now →', 'Apply for this position', 'Apply on company website', 'ارسال درخواست']) {
      expect(isApplyLabel(label), label).toBe(true);
    }
    for (const label of ['Auto apply with Job Copilot', 'Apply for promotion', 'Save job', 'Easy Apply', 'Share', 'Subscribe', '']) {
      expect(isApplyLabel(label), label).toBe(false);
    }
  });

  it('flags sign-in and sign-up URLs but not ATS application pages', () => {
    expect(looksLikeAuthUrl('https://weworkremotely.com/job-seekers/account/register?alert=x')).toBe(true);
    expect(looksLikeAuthUrl('https://www.linkedin.com/login')).toBe(true);
    expect(looksLikeAuthUrl('https://accounts.example.com/start')).toBe(true);
    expect(looksLikeAuthUrl('https://boards.greenhouse.io/acme/jobs/123')).toBe(false);
    expect(looksLikeAuthUrl('https://jobs.lever.co/acme/abc/apply')).toBe(false);
    expect(looksLikeAuthUrl('not a url')).toBe(false);
  });

  it('treats repeated links to the same target as one, and different targets as ambiguous', () => {
    const same: RawApplyCandidate[] = [
      { index: 0, tag: 'a', label: 'Apply now', href: 'https://board.test/l/1' },
      { index: 1, tag: 'a', label: 'Apply', href: 'https://board.test/l/1#apply' },
      { index: 2, tag: 'a', label: 'Auto apply with Job Copilot', href: 'https://board.test/copilot' },
      { index: 3, tag: 'button', label: 'Apply now' },
    ];
    expect(pickApplyTarget(same)).toEqual({ kind: 'link', href: 'https://board.test/l/1', label: 'Apply now' });

    const different: RawApplyCandidate[] = [
      { index: 0, tag: 'a', label: 'Apply', href: 'https://board.test/l/1' },
      { index: 1, tag: 'a', label: 'Apply on company site', href: 'https://employer.test/careers/1' },
    ];
    expect(pickApplyTarget(different)).toEqual({ kind: 'ambiguous', labels: ['Apply', 'Apply on company site'] });

    expect(pickApplyTarget([{ index: 4, tag: 'button', label: 'Apply Now' }])).toEqual({
      kind: 'button',
      index: 4,
      label: 'Apply Now',
    });
    expect(pickApplyTarget([{ index: 0, tag: 'a', label: 'Browse jobs', href: 'https://board.test/jobs' }])).toEqual({
      kind: 'none',
    });
  });

  it('separates application forms from listing search and newsletter boxes', () => {
    const field = (canonicalField: string | undefined, type: FormField['type'] = 'text'): FormField => ({
      id: canonicalField ?? 'q',
      name: canonicalField ?? 'q',
      label: canonicalField ?? 'Search',
      type,
      selector: `#${canonicalField ?? 'q'}`,
      required: false,
      canonicalField: canonicalField as FormField['canonicalField'],
    });
    expect(looksLikeApplicationForm([field(undefined), field('email', 'email')])).toBe(false);
    expect(looksLikeApplicationForm([field('first_name'), field('email', 'email')])).toBe(true);
    expect(looksLikeApplicationForm([field('resume', 'file')])).toBe(true);
    expect(looksLikeApplicationForm([])).toBe(false);
  });
});

describe('Apply link stop messages', () => {
  // apps/desktop/src/utils/errorMessages.ts matches these phrases to show a translated hint.
  it('keep the phrases the desktop UI translates', () => {
    expect(APPLY_LINK_MESSAGES.noApplyLink).toContain('job listing, not an application form');
    expect(APPLY_LINK_MESSAGES.ambiguous(['Apply', 'Apply on company site'])).toContain('several different Apply buttons');
    expect(APPLY_LINK_MESSAGES.followedNoForm).toContain("opened the listing's Apply link");
    expect(APPLY_LINK_MESSAGES.authTarget('weworkremotely.com')).toContain('Apply button leads to a sign-in or sign-up page');
  });
});

describe('ApplicationEngine: aggregator listing pages', () => {
  const fixturesDir = path.resolve(__dirname, '../../fixtures');
  const resumePath = path.join(fixturesDir, 'test_resume.pdf');
  let server: http.Server;
  let baseUrl = '';

  const engine = new ApplicationEngine({ headless: true });

  const profile: UserProfile = {
    id: 'usr_apply_link_test',
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    contact: {
      fullName: 'Nader Moradi',
      email: 'nader.moradi@example.com',
      phone: '+1 555-0188',
      location: 'Berlin, Germany',
      linkedinUrl: 'https://linkedin.com/in/nadermoradi',
    },
    experiences: [
      {
        id: 'exp_1',
        title: 'Front-end Developer',
        company: 'Klarna',
        startDate: '2020-05',
        isCurrent: true,
        achievements: [],
        skillsUsed: ['React', 'TypeScript'],
      },
    ],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
    targetTitles: ['Front-end Developer'],
    workAuthorization: ['EU'],
  };

  const jobFor = (fixture: string): JobPosting => ({
    id: `job_${fixture}`,
    sourceId: 'himalayas',
    sourceName: 'Himalayas Remote Jobs',
    canonicalUrl: `${baseUrl}/${fixture}`,
    applyUrl: `${baseUrl}/${fixture}`,
    title: 'Front-end Developer',
    company: 'Example Fund',
    location: 'Worldwide Remote',
    remoteType: 'remote',
    descriptionMarkdown: 'Build accessible React interfaces.',
    requirements: [],
    atsType: 'himalayas',
    contentHash: `hash_${fixture}`,
  });

  const run = async (fixture: string) => {
    const queued = engine.queueApplication({
      job: jobFor(fixture),
      profile,
      tailoredResumePath: resumePath,
      coverLetterText: 'I would love to build your grants platform.',
      mode: 'review',
    });
    const record = await engine.executeApplication(queued.id, {
      profile,
      tailoredResumePath: resumePath,
      coverLetterText: 'I would love to build your grants platform.',
    });
    const session = (engine as any).contexts.get(queued.id);
    return { record, session };
  };

  /** URLs of real tabs (Chrome's persistent profile always starts with one about:blank tab). */
  const openTabs = (session: any): string[] =>
    session.context
      .pages()
      .map((p: any) => p.url())
      .filter((u: string) => u !== 'about:blank');

  beforeAll(async () => {
    // Served over http (not file://) so relative links and URL checks behave like a real board.
    server = http.createServer((req, res) => {
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
      const file = path.join(fixturesDir, path.basename(pathname));
      if (pathname.endsWith('.html') && fs.existsSync(file)) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(file));
        return;
      }
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html><body><h1>Not found</h1></body></html>');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  // Closing Chrome and deleting its profile can take >10 s when the whole suite runs in parallel.
  afterEach(async () => {
    await engine.closeAllSessions();
  }, 30000);

  afterAll(async () => {
    await engine.closeAllSessions();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }, 30000);

  it('follows the single Apply link to a Greenhouse form in the same tab and stops for review', async () => {
    const { record, session } = await run('listing_with_apply_mock.html');

    expect(record.status).toBe('needs_review');
    expect(record.stopReason).toBe('none');
    expect(record.atsType).toBe('greenhouse');
    expect(record.filledFields.length).toBeGreaterThanOrEqual(5);
    const filledIds = record.filledFields.map((f) => f.fieldId);
    expect(filledIds).toEqual(expect.arrayContaining(['first_name', 'email', 'resume']));
    expect(record.timeline.some((e) => /Followed the listing's "Apply now" button/.test(e.title))).toBe(true);

    // Same tab of the same visible window: no extra tab or window was opened.
    expect(session).toBeDefined();
    expect(session.page.url()).toContain('/greenhouse_mock.html');
    expect(openTabs(session)).toEqual([session.page.url()]);
    expect(await session.page.inputValue('#first_name')).toBe('Nader');
    // Review mode: the form is filled but never submitted.
    expect(await session.page.isVisible('#application_form')).toBe(true);
  }, 60000);

  it('clicks a lone Apply button that opens a new tab, and loads the form in the review tab instead', async () => {
    const { record, session } = await run('listing_apply_button_mock.html');

    expect(record.status).toBe('needs_review');
    expect(record.atsType).toBe('greenhouse');
    expect(session.page.url()).toContain('/greenhouse_mock.html');
    expect(openTabs(session)).toEqual([session.page.url()]);
  }, 60000);

  it('stops with needs_user and a helpful message when the listing has no Apply link', async () => {
    const { record, session } = await run('listing_no_apply_mock.html');

    expect(record.status).toBe('needs_user');
    expect(record.stopReason).toBe('unrecognized_page');
    expect(record.stopMessage).toContain('job listing, not an application form');
    expect(record.stopMessage).toContain('no clear Apply button');
    expect(record.filledFields).toHaveLength(0);
    // The window stays open on the listing so the user can continue by hand.
    expect(session.page.url()).toContain('/listing_no_apply_mock.html');
  }, 60000);

  it('does not follow an Apply link that leads to sign-up, and reports a login wall', async () => {
    const { record, session } = await run('listing_login_apply_mock.html');

    expect(record.status).toBe('needs_user');
    expect(record.stopReason).toBe('login_wall');
    expect(record.stopMessage).toContain('sign-in or sign-up page');
    expect(record.stopMessage).toContain('never signs in for you');
    expect(session.page.url()).toContain('/listing_login_apply_mock.html');
  }, 60000);

  it('reports a Cloudflare security check as a CAPTCHA and never follows links behind it', async () => {
    const { record, session } = await run('cloudflare_challenge_mock.html');

    expect(record.status).toBe('needs_user');
    expect(record.stopReason).toBe('captcha_detected');
    expect(session.page.url()).toContain('/cloudflare_challenge_mock.html');
  }, 60000);
});
