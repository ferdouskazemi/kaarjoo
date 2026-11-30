import { describe, expect, it } from 'vitest';
import { classifyApplyMethod, isBatchApplicable } from '../applyMethod.js';

describe('classifyApplyMethod', () => {
  it.each([
    [{ atsType: 'greenhouse', applyUrl: 'https://boards.greenhouse.io/stripe/jobs/1' }, 'auto'],
    [{ atsType: 'lever', applyUrl: 'https://jobs.lever.co/figma/abc/apply' }, 'auto'],
    [{ atsType: 'ashby', applyUrl: 'https://jobs.ashbyhq.com/notion/1/application' }, 'auto'],
    [{ atsType: 'workable', applyUrl: 'https://apply.workable.com/acme/j/W1' }, 'auto'],
    [{ atsType: 'smartrecruiters', applyUrl: 'https://jobs.smartrecruiters.com/acme/1' }, 'best_effort'],
    [{ atsType: 'himalayas', sourceId: 'himalayas', applyUrl: 'https://himalayas.app/companies/x/jobs/y' }, 'manual'],
    [{ atsType: 'remoteok', sourceId: 'remoteok', applyUrl: 'https://remoteok.com/remote-jobs/1' }, 'manual'],
    [{ atsType: 'generic', sourceId: 'weworkremotely', applyUrl: 'https://weworkremotely.com/remote-jobs/x' }, 'manual'],
    [{ atsType: 'acbar', applyUrl: 'https://www.acbar.org/jobs/123' }, 'company_site'],
    [{ atsType: 'workday', applyUrl: 'https://acme.wd5.myworkdayjobs.com/en-US/careers/job/1' }, 'manual'],
    [{ atsType: 'generic', applyUrl: 'https://www.linkedin.com/jobs/view/1' }, 'manual'],
    [{ atsType: 'generic', applyUrl: 'mailto:jobs@example.org' }, 'manual'],
    [{ atsType: 'generic', applyUrl: '' }, 'manual'],
  ] as const)('%o -> %s', (job, expected) => {
    expect(classifyApplyMethod(job)).toBe(expected);
  });

  it('prefers the real form host over an aggregator source once the Apply link is resolved', () => {
    expect(
      classifyApplyMethod({ sourceId: 'himalayas', atsType: 'himalayas', applyUrl: 'https://boards.greenhouse.io/acme/jobs/9' })
    ).toBe('auto');
  });

  it('batches everything except manual-only jobs', () => {
    expect(isBatchApplicable('auto')).toBe(true);
    expect(isBatchApplicable('company_site')).toBe(true);
    expect(isBatchApplicable('manual')).toBe(false);
  });
});
