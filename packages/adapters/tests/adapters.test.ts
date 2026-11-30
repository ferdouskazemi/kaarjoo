import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AshbyAdapter } from '../src/adapters/ashby.js';
import { GreenhouseAdapter } from '../src/adapters/greenhouse.js';
import { LeverAdapter } from '../src/adapters/lever.js';
import { WeWorkRemotelyAdapter } from '../src/adapters/weworkremotely.js';
import { WorkableAdapter } from '../src/adapters/workable.js';
import type { PoliteHttpClient } from '../src/network/client.js';
import type { AdapterContext } from '../src/types.js';

describe('Job Source Adapters (US & EU)', () => {
  // Helper to create mock PoliteHttpClient returning fixture text
  function createMockClient(fixtureContent: string): PoliteHttpClient {
    return {
      fetch: async () => ({
        status: 200,
        text: async () => fixtureContent,
        json: async <T>() => JSON.parse(fixtureContent) as T,
        headers: new Headers(),
        fromCache: false,
      }),
      clearCache: () => {},
    } as unknown as PoliteHttpClient;
  }

  describe('Greenhouse Adapter', () => {
    it('searches and yields Greenhouse jobs with remote detection', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/greenhouse.json'), 'utf-8');
      const adapter = new GreenhouseAdapter();
      const ctx: AdapterContext = {
        httpClient: createMockClient(json),
        companySlug: 'stripe',
      };

      const stubs = [];
      for await (const stub of adapter.search({ limit: 10 }, ctx)) {
        stubs.push(stub);
      }

      expect(stubs).toHaveLength(2);
      expect(stubs[0].title).toBe('Staff Software Engineer - Global Payments');
      expect(stubs[0].remoteType).toBe('remote');
      expect(stubs[1].remoteType).toBe('on-site');

      // Test detail fetching
      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.descriptionMarkdown).toContain('Stripe builds economic infrastructure');
      expect(detail.simHash).toBeDefined();
    });

    it("opens Greenhouse's own form page when the employer embeds the board on its site", async () => {
      const json = JSON.stringify({
        jobs: [
          { id: 5131427008, title: 'Frontend Engineer', absolute_url: 'https://www.example.com/careers/?gh_jid=5131427008', location: { name: 'New York, NY' } },
          { id: 42, title: 'Frontend Engineer II', absolute_url: 'https://job-boards.greenhouse.io/acme/jobs/42', location: { name: 'Remote' } },
        ],
      });
      const adapter = new GreenhouseAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json), companySlug: 'acme' };
      const stubs = [];
      for await (const stub of adapter.search({ limit: 10 }, ctx)) stubs.push(stub);

      expect(stubs[0].url).toBe('https://job-boards.greenhouse.io/embed/job_app?for=acme&token=5131427008');
      expect(stubs[0].extra?.sourceUrl).toBe('https://www.example.com/careers/?gh_jid=5131427008');
      expect(stubs[1].url).toBe('https://job-boards.greenhouse.io/acme/jobs/42'); // already a Greenhouse page

      const detail = await adapter.fetchDetail({ ...stubs[0], extra: { ...stubs[0].extra, cachedContent: '<p>Build UIs</p>' } }, ctx);
      expect(detail.applyUrl).toBe('https://job-boards.greenhouse.io/embed/job_app?for=acme&token=5131427008');
      expect(detail.canonicalUrl).toBe('https://www.example.com/careers/?gh_jid=5131427008');
    });
  });

  describe('Lever Adapter', () => {
    it('searches and yields Lever jobs with compensation', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/lever.json'), 'utf-8');
      const adapter = new LeverAdapter();
      const ctx: AdapterContext = {
        httpClient: createMockClient(json),
        companySlug: 'figma',
      };

      const stubs = [];
      for await (const stub of adapter.search({ limit: 10 }, ctx)) {
        stubs.push(stub);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Principal Product Designer - Editor');
      expect(stubs[0].remoteType).toBe('remote');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.salary?.min).toBe(210000);
      expect(detail.salary?.max).toBe(275000);
      expect(detail.descriptionMarkdown).toContain('Figma is looking for a Principal Product Designer');
    });
  });

  describe('Ashby Adapter', () => {
    it('searches and yields Ashby jobs', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/ashby.json'), 'utf-8');
      const adapter = new AshbyAdapter();
      const ctx: AdapterContext = {
        httpClient: createMockClient(json),
        companySlug: 'openai',
      };

      const stubs = [];
      for await (const stub of adapter.search({ limit: 10 }, ctx)) {
        stubs.push(stub);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Research Engineer - Alignment');
      expect(stubs[0].remoteType).toBe('remote');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.descriptionMarkdown).toContain('Advance the frontier of safe AI alignment');
    });
  });

  describe('Workable Adapter', () => {
    it('searches and yields Workable jobs', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/workable.json'), 'utf-8');
      const adapter = new WorkableAdapter();
      const ctx: AdapterContext = {
        httpClient: createMockClient(json),
        companySlug: 'klarna',
      };

      const stubs = [];
      for await (const stub of adapter.search({ limit: 10 }, ctx)) {
        stubs.push(stub);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Senior Cloud Infrastructure Architect');
      expect(stubs[0].remoteType).toBe('remote');
    });
  });

  describe('WeWorkRemotely RSS Adapter', () => {
    it('parses RSS feed items into job stubs', async () => {
      const rss = readFileSync(resolve(__dirname, 'fixtures/weworkremotely.rss'), 'utf-8');
      const adapter = new WeWorkRemotelyAdapter();
      const ctx: AdapterContext = {
        httpClient: createMockClient(rss),
      };

      const stubs = [];
      for await (const stub of adapter.search({ limit: 10 }, ctx)) {
        stubs.push(stub);
      }

      expect(stubs.length).toBeGreaterThan(0);
      expect(stubs[0].company).toBe('GitLab');
      expect(stubs[0].title).toBe('Staff Backend Engineer, Secure');
      expect(stubs[0].remoteType).toBe('remote');
    });
  });

  describe('A1 Role-Family & Whole-Word Adapter Filtering', () => {
    it('does not filter by skills and rejects substring false positives like "go" in "Chicago"', async () => {
      const fixturePayload = JSON.stringify({
        jobs: [
          {
            id: 101,
            title: 'Senior Frontend Engineer',
            location: { name: 'San Francisco, CA' },
            absolute_url: 'https://boards.greenhouse.io/acme/jobs/101',
            updated_at: '2026-11-28T00:00:00Z',
            content: '<p>Build React and TypeScript interfaces.</p>',
          },
          {
            id: 102,
            title: 'Chicago Sales Representative',
            location: { name: 'Chicago, IL' },
            absolute_url: 'https://boards.greenhouse.io/acme/jobs/102',
            updated_at: '2026-11-28T00:00:00Z',
            content: '<p>Enterprise B2B sales role in Chicago.</p>',
          },
          {
            id: 103,
            title: 'Staff Go Backend Developer',
            location: { name: 'Chicago, IL' },
            absolute_url: 'https://boards.greenhouse.io/acme/jobs/103',
            updated_at: '2026-11-28T00:00:00Z',
            content: '<p>Go microservices.</p>',
          },
        ],
      });
      const adapter = new GreenhouseAdapter();
      const ctx: AdapterContext = {
        httpClient: createMockClient(fixturePayload),
        companySlug: 'acme',
      };

      // Frontend query matches Senior Frontend Engineer even though title doesn't contain "React" or "TypeScript"
      const feStubs = [];
      for await (const s of adapter.search(
        { titles: ['Frontend Developer'], skills: ['React', 'TypeScript'], limit: 10 },
        ctx
      )) {
        feStubs.push(s);
      }
      expect(feStubs.map((s) => s.title)).toContain('Senior Frontend Engineer');
      expect(feStubs.map((s) => s.title)).not.toContain('Chicago Sales Representative');

      // "Go" search must match "Staff Go Backend Developer" and must NOT match "Chicago Sales Representative"
      const goStubs = [];
      for await (const s of adapter.search({ titles: ['Go Developer'], limit: 10 }, ctx)) {
        goStubs.push(s);
      }
      expect(goStubs.map((s) => s.title)).toContain('Staff Go Backend Developer');
      expect(goStubs.map((s) => s.title)).not.toContain('Chicago Sales Representative');
    });
  });
});
