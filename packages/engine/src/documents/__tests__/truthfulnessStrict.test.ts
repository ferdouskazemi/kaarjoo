import { describe, expect, it } from 'vitest';
import type { TailoredResume, UserProfile } from '@kaarjoo/shared';
import { TruthfulnessGuard } from '../truthfulness.js';
import { factualSummary } from '../tailor.js';

const profile = {
  id: 'p',
  contact: { fullName: 'Sample Person' },
  summary: '',
  skills: [{ id: 's1', name: 'React' }, { id: 's2', name: 'TypeScript' }],
  experiences: [
    {
      id: 'e1',
      title: 'Frontend Developer',
      company: 'Northwind',
      startDate: '2022-01',
      isCurrent: true,
      achievements: ['Helped migrate the dashboard to React', 'Cut page load time by 40%'],
      skillsUsed: ['React'],
    },
    {
      id: 'e2',
      title: 'Web Developer',
      company: 'Contoso',
      startDate: '2020-01',
      endDate: '2021-12',
      achievements: ['Built 12 landing pages', 'Basic SEO audits for client sites'],
      skillsUsed: [],
    },
  ],
  education: [],
  targetTitles: ['Frontend Developer'],
} as unknown as UserProfile;

const tailored = (northwind: string[], contoso: string[]): TailoredResume =>
  ({
    id: 't',
    profileId: 'p',
    jobId: 'j',
    templateId: 'ats-clean',
    language: 'en',
    contact: profile.contact,
    summary: 'Frontend Developer with 3+ years of experience.',
    experiences: [
      { id: 'e1', title: 'Frontend Developer', company: 'Northwind', startDate: '2022-01', isCurrent: true, originalAchievements: [], tailoredAchievements: northwind, emphasizedSkills: [] },
      { id: 'e2', title: 'Web Developer', company: 'Contoso', startDate: '2020-01', isCurrent: false, originalAchievements: [], tailoredAchievements: contoso, emphasizedSkills: [] },
    ],
    skillCategories: [],
    education: [],
    certifications: [],
    tailoringNotes: [],
    truthfulnessScore: 100,
    verifiedFactsCount: 0,
    unsupportedClaimsCount: 0,
    createdAt: '2026-12-02T00:00:00Z',
  }) as TailoredResume;

const reasons = (t: TailoredResume) => TruthfulnessGuard.verifyTailoredResume(profile, t).unsupportedClaims.map((c) => c.reason.split(':')[0]);

describe('stricter truthfulness checks', () => {
  it('accepts a faithful rewrite', () => {
    const check = TruthfulnessGuard.verifyTailoredResume(
      profile,
      tailored(['Helped migrate the customer dashboard to React', 'Cut page load time by 40%'], ['Built 12 landing pages', 'Basic SEO audits for client sites'])
    );
    expect(check.unsupportedClaims).toEqual([]);
    expect(check.isTruthful).toBe(true);
  });

  it('catches a metric moved from another job', () => {
    expect(reasons(tailored(['Cut page load time by 40%'], ['Improved conversion by 40%']))).toContain('Metric moved between jobs');
  });

  it('catches "helped" upgraded to "led"', () => {
    expect(reasons(tailored(['Led the migration of the dashboard to React'], []))).toContain('Ownership upgraded');
  });

  it('warns when a qualifier is dropped, without calling the résumé untruthful', () => {
    const check = TruthfulnessGuard.verifyTailoredResume(profile, tailored([], ['SEO audits for client sites']));
    expect(check.unsupportedClaims.map((c) => [c.severity, c.reason.split(':')[0]])).toEqual([['low', 'Qualifier removed']]);
    expect(check.isTruthful).toBe(true);
  });

  it('catches a tool the résumé never shows slipped into a bullet', () => {
    expect(reasons(tailored(['Helped migrate the dashboard to React and Kubernetes'], []))).toContain('Unverified tool in a bullet');
  });
});

describe('factual summary', () => {
  it('uses only the title, real years and matched skills, for any profession', () => {
    expect(factualSummary('en', 'Registered Nurse', 4, ['Patient Care'])).toBe('Registered Nurse with 4+ years of experience. Key skills: Patient Care.');
    expect(factualSummary('en', 'Frontend Developer', 0, [])).toBe('Frontend Developer.');
    expect(factualSummary('fa', 'حسابدار', 3, [])).toBe('حسابدار با 3 سال سابقهٔ کاری.');
  });
});
