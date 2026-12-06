import { describe, expect, it } from 'vitest';
import type { JobPosting, UserProfile } from '@kaarjoo/shared';
import { evaluateSkillCoverage, jobSkillWeights, skillRarity } from '../skillCoverage.js';
import { freshnessAdjustment } from '../rerank.js';

const job = (descriptionMarkdown: string, title = 'Frontend Engineer', requirements: string[] = []): JobPosting =>
  ({
    id: 'j',
    sourceId: 'greenhouse',
    sourceName: 'Greenhouse',
    canonicalUrl: 'https://example.com/j',
    applyUrl: 'https://example.com/j',
    title,
    company: 'Acme',
    remoteType: 'remote',
    descriptionMarkdown,
    requirements,
    atsType: 'greenhouse',
    contentHash: 'h',
  }) as JobPosting;

const profile = (skills: string[], achievements: string[] = []): UserProfile =>
  ({
    id: 'p',
    skills: skills.map((name, i) => ({ id: `s${i}`, name })),
    experiences: [{ id: 'e', title: 'Developer', company: 'X', achievements, skillsUsed: [] }],
  }) as unknown as UserProfile;

const LONG = ' We build tools for teams around the world and care about quality, accessibility and performance.'.repeat(8);

const AD = `## About the role${LONG}

## Requirements
- 3+ years with React and TypeScript

## Nice to have
- GraphQL experience`;

describe('weighted skill coverage', () => {
  it('weighs requirements over nice-to-haves', () => {
    const w = jobSkillWeights(job(AD));
    const byName = Object.fromEntries(Array.from(w.values()).map((v) => [v.skill.canonicalName, v.weight]));
    expect(byName.React).toBe(3);
    expect(byName.TypeScript).toBe(3);
    expect(byName.GraphQL).toBe(1);
  });

  it('misses a nice-to-have far less than a requirement, and lists required gaps first', () => {
    const lacksBonus = evaluateSkillCoverage(profile(['React', 'TypeScript']), job(AD));
    const lacksRequired = evaluateSkillCoverage(profile(['React', 'GraphQL']), job(AD));
    expect(lacksBonus.score).toBeGreaterThan(lacksRequired.score + 20);
    expect(lacksBonus.missingSkills).toEqual(['GraphQL']);
  });

  it('gives full credit to a skill shown in work and less to one only listed', () => {
    const shown = evaluateSkillCoverage(profile(['React', 'TypeScript', 'GraphQL'], ['Built a React and TypeScript dashboard with GraphQL']), job(AD));
    const listed = evaluateSkillCoverage(profile(['React', 'TypeScript', 'GraphQL']), job(AD));
    expect(shown.score).toBe(100);
    expect(listed.score).toBe(80);
  });

  it('counts a skill nearly every job asks for less than a distinctive one', () => {
    const jobs = [
      ...Array.from({ length: 24 }, (_, i) => job(`Requirements:\n- Git and React ${i}${LONG}`)),
      job(`Requirements:\n- Git and Rust${LONG}`),
    ];
    const rarity = skillRarity(jobs);
    const git = Array.from(jobSkillWeights(jobs[24]).values()).find((v) => v.skill.canonicalName === 'Git')!.skill.escoId;
    const rust = Array.from(jobSkillWeights(jobs[24]).values()).find((v) => v.skill.canonicalName === 'Rust')?.skill.escoId;
    expect(rarity.get(git)!).toBeLessThan(0.6);
    if (rust) expect(rarity.get(rust)!).toBeGreaterThan(0.85);
  });

  it('pulls a title-only ad towards neutral and says so', () => {
    const thin = evaluateSkillCoverage(profile(['React']), job('React', 'React Developer'));
    expect(thin.lowConfidence).toBe(true);
    expect(thin.score).toBeLessThan(80);
    expect(evaluateSkillCoverage(profile(['React']), job('', 'Office Manager')).score).toBe(55);
  });
});

describe('freshness', () => {
  const now = Date.parse('2026-12-02T12:00:00Z');
  const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString();
  it('nudges new postings up and old ones down, never undated ones', () => {
    expect(freshnessAdjustment(daysAgo(1), now)).toBe(3);
    expect(freshnessAdjustment(daysAgo(6), now)).toBe(2);
    expect(freshnessAdjustment(daysAgo(14), now)).toBe(0);
    expect(freshnessAdjustment(daysAgo(35), now)).toBe(-2);
    expect(freshnessAdjustment(daysAgo(200), now)).toBe(-8);
    expect(freshnessAdjustment(undefined, now)).toBe(0);
  });
});
