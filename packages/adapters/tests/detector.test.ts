import { describe, expect, it } from 'vitest';
import { CompanyBoardSchema } from '@kaarjoo/shared';
import { detectAtsFromUrl, SEEDED_COMPANY_BOARDS, loadBundledDirectory, loadBundledManifest } from '../src/companies/index.js';

describe('Company Directory & ATS Detector', () => {
  describe('Bundled Directory & Integrity', () => {
    // Built by scripts/directory/build-directory.ts from boards that answered their ATS's public API.
    const ACCOUNT_FREE_ATS = new Set(['greenhouse', 'lever', 'ashby', 'workable']);
    const BOARD_HOST: Record<string, string> = {
      greenhouse: 'boards.greenhouse.io',
      lever: 'jobs.lever.co',
      ashby: 'jobs.ashbyhq.com',
      workable: 'apply.workable.com',
    };

    it('matches its manifest (count and SHA-256) and every entry is a valid board', () => {
      const manifest = loadBundledManifest();
      const companies = loadBundledDirectory();
      expect(companies.length).toBe(manifest.companyCount);
      expect(companies.length).toBeGreaterThanOrEqual(500);
      for (const c of companies) expect(CompanyBoardSchema.safeParse(c).success).toBe(true);
      expect(new Set(companies.map((c) => `${c.atsType}:${c.boardSlug}`)).size).toBe(companies.length);
    });

    it('only lists verified, account-free boards with real openings', () => {
      for (const c of loadBundledDirectory()) {
        expect(ACCOUNT_FREE_ATS.has(c.atsType)).toBe(true);
        // Lever boards hosted in the EU live on jobs.eu.lever.co.
        const host = new URL(c.boardUrl).host;
        expect(host === BOARD_HOST[c.atsType] || (c.atsType === 'lever' && host === 'jobs.eu.lever.co')).toBe(true);
        expect(c.tags).toContain('verified-board');
        expect(c.verifiedAt).toBeTruthy();
        expect(c.jobCount).toBeGreaterThanOrEqual(5);
        expect(c.roleFamilies && Object.keys(c.roleFamilies).length).toBeGreaterThan(0);
      }
    });

    it('is mostly US employers or employers hiring remotely', () => {
      // Remote-friendly boards anywhere are kept for remote seekers outside the US (2026-12-02);
      // on-site boards outside the US stay a small share.
      const companies = loadBundledDirectory();
      const usOrRemote = companies.filter((c) => c.country === 'US' || (c.remoteShare ?? 0) >= 0.15).length;
      expect(usOrRemote / companies.length).toBeGreaterThanOrEqual(0.88);
    });

    it('contains none of the word-list slugs the old generator invented', () => {
      // e.g. "sync-chain-23", "cyber-io-4": prefix-suffix-number names that never existed.
      const invented =
        /^(hyper|meta|omni|cyber|data|cloud|next|flow|apex|core|pulse|prime|deep|nova|vector|scale|sync|quant|zen|aura|stride|beacon|atlas|prism|vivid|strata|synthet|orbit|flux|vertex|lumina|solaris|axiom|nexus|crest|drift|forge|kinetic|arc|helix)-[a-z]+-\d+$/;
      expect(loadBundledDirectory().filter((c) => invented.test(c.boardSlug))).toEqual([]);
    });
  });

  describe('Direct ATS URL Detection', () => {
    it('detects Greenhouse URLs and slugs', async () => {
      const res = await detectAtsFromUrl('https://boards.greenhouse.io/stripe/jobs/12345');
      expect(res).not.toBeNull();
      expect(res?.atsType).toBe('greenhouse');
      expect(res?.boardSlug).toBe('stripe');
      expect(res?.companyName).toBe('Stripe');
    });

    it('detects Lever URLs and slugs', async () => {
      const res = await detectAtsFromUrl('https://jobs.lever.co/figma');
      expect(res).not.toBeNull();
      expect(res?.atsType).toBe('lever');
      expect(res?.boardSlug).toBe('figma');
    });

    it('detects Ashby URLs and slugs', async () => {
      const res = await detectAtsFromUrl('https://jobs.ashbyhq.com/openai');
      expect(res).not.toBeNull();
      expect(res?.atsType).toBe('ashby');
      expect(res?.boardSlug).toBe('openai');
    });

    it('detects Workable URLs and slugs', async () => {
      const res = await detectAtsFromUrl('https://apply.workable.com/klarna');
      expect(res).not.toBeNull();
      expect(res?.atsType).toBe('workable');
      expect(res?.boardSlug).toBe('klarna');
    });
  });

  describe('Seeded Company Directory', () => {
    it('contains top US & European companies', () => {
      expect(SEEDED_COMPANY_BOARDS.length).toBeGreaterThanOrEqual(10);
      for (const c of SEEDED_COMPANY_BOARDS) expect(['greenhouse', 'lever', 'ashby', 'workable']).toContain(c.atsType);
      const usCompanies = SEEDED_COMPANY_BOARDS.filter((c) => c.country === 'US');
      const euCompanies = SEEDED_COMPANY_BOARDS.filter((c) => c.country !== 'US');

      expect(usCompanies.length).toBeGreaterThan(0);
      expect(euCompanies.length).toBeGreaterThan(0);

      // Verify specific notable companies
      expect(SEEDED_COMPANY_BOARDS.some((c) => c.name === 'Stripe')).toBe(true);
      expect(SEEDED_COMPANY_BOARDS.some((c) => c.name === 'Spotify')).toBe(true);
      expect(SEEDED_COMPANY_BOARDS.some((c) => c.name === 'OpenAI')).toBe(true);
      expect(SEEDED_COMPANY_BOARDS.some((c) => c.name === 'Figma')).toBe(true);
      expect(SEEDED_COMPANY_BOARDS.some((c) => c.name === 'DeepL')).toBe(true);
    });
  });
});
