import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SmartRecruitersAdapter,
  RecruiteeAdapter,
  PersonioAdapter,
  TeamtailorAdapter,
  BambooHRAdapter,
  BreezyAdapter,
  JazzHRAdapter,
  PinpointAdapter,
  RipplingAdapter,
  JoinAdapter,
  WorkdayAdapter,
  RemotiveAdapter,
  RemoteOKAdapter,
  WorkingNomadsAdapter,
  HimalayasAdapter,
  ReliefWebAdapter,
  UNjobsAdapter,
  AcbarAdapter,
  acbarEmploymentType,
  parseAcbarJobDetail,
  JobsAfAdapter,
  defaultAdapterRegistry,
  clearRemotiveCache,
  remoteSearchTerms,
  preferEmployerApplyUrl,
  isOnBoard,
} from '../src/adapters/index.js';
import type { PoliteHttpClient } from '../src/network/client.js';
import type { AdapterContext } from '../src/types.js';

function createMockClient(contentMap: Record<string, string> | string): PoliteHttpClient {
  return {
    fetch: async (url: string) => {
      let content = typeof contentMap === 'string' ? contentMap : '';
      if (typeof contentMap === 'object') {
        const matchingKey = Object.keys(contentMap).find(k => url.includes(k));
        content = matchingKey ? contentMap[matchingKey] : Object.values(contentMap)[0] || '';
      }
      return {
        status: 200,
        text: async () => content,
        json: async <T>() => JSON.parse(content) as T,
        headers: new Headers(),
        fromCache: false,
      };
    },
    clearCache: () => {},
  } as unknown as PoliteHttpClient;
}

describe('Expanded ATS & Regional Job Adapters', () => {
  it('registers all 25 adapters in defaultAdapterRegistry and runs health checks', async () => {
    const list = defaultAdapterRegistry.list();
    expect(list.length).toBeGreaterThanOrEqual(25);
    expect(defaultAdapterRegistry.get('smartrecruiters')).toBeDefined();
    expect(defaultAdapterRegistry.get('recruitee')).toBeDefined();
    expect(defaultAdapterRegistry.get('personio')).toBeDefined();
    expect(defaultAdapterRegistry.get('teamtailor')).toBeDefined();
    expect(defaultAdapterRegistry.get('bamboohr')).toBeDefined();
    expect(defaultAdapterRegistry.get('breezy')).toBeDefined();
    expect(defaultAdapterRegistry.get('jazzhr')).toBeDefined();
    expect(defaultAdapterRegistry.get('pinpoint')).toBeDefined();
    expect(defaultAdapterRegistry.get('rippling')).toBeDefined();
    expect(defaultAdapterRegistry.get('join')).toBeDefined();
    expect(defaultAdapterRegistry.get('workday')).toBeDefined();
    expect(defaultAdapterRegistry.get('remotive')).toBeDefined();
    expect(defaultAdapterRegistry.get('remoteok')).toBeDefined();
    expect(defaultAdapterRegistry.get('workingnomads')).toBeDefined();
    expect(defaultAdapterRegistry.get('himalayas')).toBeDefined();
    expect(defaultAdapterRegistry.get('reliefweb')).toBeDefined();
    expect(defaultAdapterRegistry.get('unjobs')).toBeDefined();
    expect(defaultAdapterRegistry.get('acbar')).toBeDefined();
    expect(defaultAdapterRegistry.get('jobsaf')).toBeDefined();

    const mockClient = createMockClient('<html><body>OK</body></html>');
    const health = await defaultAdapterRegistry.checkHealth(mockClient);
    expect(health.length).toBeGreaterThanOrEqual(25);
    expect(health.every(h => h.status === 'healthy')).toBe(true);
  });

  describe('SmartRecruiters Adapter', () => {
    it('parses postings and fetches detail with compensation and requirements', async () => {
      const listJson = readFileSync(resolve(__dirname, 'fixtures/smartrecruiters.json'), 'utf-8');
      const detailJson = readFileSync(resolve(__dirname, 'fixtures/smartrecruiters_detail.json'), 'utf-8');
      const client = createMockClient({
        'postings?': listJson,
        'postings/': detailJson,
      });

      const adapter = new SmartRecruitersAdapter();
      const ctx: AdapterContext = { httpClient: client, companySlug: 'acme' };

      const stubs = [];
      for await (const s of adapter.search({ limit: 10 }, ctx)) {
        stubs.push(s);
      }

      expect(stubs).toHaveLength(2);
      expect(stubs[0].title).toBe('Senior Distributed Systems Engineer');
      expect(stubs[0].remoteType).toBe('remote');
      expect(stubs[1].remoteType).toBe('on-site');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.salary?.min).toBe(130000);
      expect(detail.descriptionMarkdown).toContain('mission-critical enterprise');
      expect(detail.requirements.length).toBeGreaterThan(0);
      expect(detail.simHash).toBeDefined();
    });
  });

  describe('Recruitee Adapter', () => {
    it('parses published offers and extracts markdown description', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/recruitee.json'), 'utf-8');
      const adapter = new RecruiteeAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json), companySlug: 'techcorp' };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) {
        stubs.push(s);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Senior Frontend Architect');
      expect(stubs[0].remoteType).toBe('remote');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.descriptionMarkdown).toContain('React and TypeScript');
      expect(detail.employmentType).toBe('full-time');
    });
  });

  describe('Personio Adapter', () => {
    it('parses XML feed with CDATA job descriptions and schedules', async () => {
      const xml = readFileSync(resolve(__dirname, 'fixtures/personio.xml'), 'utf-8');
      const adapter = new PersonioAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(xml), companySlug: 'fintech-de' };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) {
        stubs.push(s);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Lead Backend Engineer (m/f/d)');
      expect(stubs[0].remoteType).toBe('remote');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.descriptionMarkdown).toContain('Architect robust microservices');
      expect(detail.employmentType).toBe('full-time');
    });
  });

  describe('Teamtailor Adapter', () => {
    it('parses jobs array with remote status', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/teamtailor.json'), 'utf-8');
      const adapter = new TeamtailorAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json), companySlug: 'nordic-tech' };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) {
        stubs.push(s);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Staff Cloud Security Engineer');
      expect(stubs[0].remoteType).toBe('remote');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.descriptionMarkdown).toContain('zero-trust architecture');
    });
  });

  describe('BambooHR Adapter', () => {
    it('parses result opening list and location parts', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/bamboohr.json'), 'utf-8');
      const adapter = new BambooHRAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json), companySlug: 'saasinc' };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) {
        stubs.push(s);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Data Platform Engineer');
      expect(stubs[0].remoteType).toBe('remote');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.descriptionMarkdown).toContain('dbt, Snowflake, and Apache Airflow');
    });
  });

  describe('Breezy HR Adapter', () => {
    it('parses friendly ids and employment types', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/breezy.json'), 'utf-8');
      const adapter = new BreezyAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json), companySlug: 'startup' };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) {
        stubs.push(s);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Full Stack Engineer (TypeScript / Next.js)');
      expect(stubs[0].remoteType).toBe('remote');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.descriptionMarkdown).toContain('Next.js, Node, and PostgreSQL');
    });
  });

  describe('JazzHR Adapter', () => {
    it('parses RSS feed items and links', async () => {
      const rss = readFileSync(resolve(__dirname, 'fixtures/jazzhr.rss'), 'utf-8');
      const adapter = new JazzHRAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(rss), companySlug: 'cloudcorp' };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) {
        stubs.push(s);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Site Reliability Engineer');
      expect(stubs[0].remoteType).toBe('remote');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.descriptionMarkdown).toContain('high availability');
    });
  });

  describe('Pinpoint Adapter', () => {
    it('parses postings and nested location data', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/pinpoint.json'), 'utf-8');
      const adapter = new PinpointAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json), companySlug: 'scaleup' };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) {
        stubs.push(s);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Principal Machine Learning Engineer');
      expect(stubs[0].remoteType).toBe('remote');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.descriptionMarkdown).toContain('NLP and generative AI');
    });
  });

  describe('Rippling Adapter', () => {
    it('parses workplaceType and department info', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/rippling.json'), 'utf-8');
      const adapter = new RipplingAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json), companySlug: 'fintech' };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) {
        stubs.push(s);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Senior Product Manager - Developer Tools');
      expect(stubs[0].remoteType).toBe('remote');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.descriptionMarkdown).toContain('Drive roadmap and feature definition');
    });
  });

  describe('Join.com Adapter', () => {
    it('parses company jobs and salary structures', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/join.json'), 'utf-8');
      const adapter = new JoinAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json), companySlug: 'berlin-dev' };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) {
        stubs.push(s);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('DevOps Engineer (Kubernetes / Terraform)');
      expect(stubs[0].remoteType).toBe('remote');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.salary?.min).toBe(85000);
      expect(detail.salary?.max).toBe(105000);
    });
  });

  describe('Workday Adapter (Beta)', () => {
    it('queries CXS service and fetches detail', async () => {
      const listJson = readFileSync(resolve(__dirname, 'fixtures/workday.json'), 'utf-8');
      const detailJson = readFileSync(resolve(__dirname, 'fixtures/workday_detail.json'), 'utf-8');
      const client = createMockClient({
        '/jobs': listJson,
        '/job/': detailJson,
      });

      const adapter = new WorkdayAdapter();
      const ctx: AdapterContext = { httpClient: client, companySlug: 'nvidia' };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) {
        stubs.push(s);
      }

      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Principal Systems Architect');
      expect(stubs[0].remoteType).toBe('remote');

      const detail = await adapter.fetchDetail(stubs[0], ctx);
      expect(detail.descriptionMarkdown).toContain('Lead technical architecture');
      expect(detail.employmentType).toBe('full-time');
    });
  });

  describe('Remote Feeds (Remotive, RemoteOK, Working Nomads, Himalayas)', () => {
    it('parses Remotive jobs feed', async () => {
      clearRemotiveCache();
      const json = readFileSync(resolve(__dirname, 'fixtures/remotive.json'), 'utf-8');
      const adapter = new RemotiveAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json) };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) stubs.push(s);
      expect(stubs).toHaveLength(1);
      expect(stubs[0].company).toBe('Distributed Labs');
      expect(stubs[0].remoteType).toBe('remote');
    });

    it('parses RemoteOK jobs feed', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/remoteok.json'), 'utf-8');
      const adapter = new RemoteOKAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json) };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) stubs.push(s);
      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Lead Go Developer');
      expect(stubs[0].remoteType).toBe('remote');
    });

    it('parses the Working Nomads exposed_jobs feed', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/workingnomads.json'), 'utf-8');
      const adapter = new WorkingNomadsAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json) };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) stubs.push(s);
      expect(stubs).toHaveLength(1);
      expect(stubs[0].company).toBe('SecurePath');
    });

    it('parses Himalayas remote jobs API', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/himalayas.json'), 'utf-8');
      const adapter = new HimalayasAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json) };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) stubs.push(s);
      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toBe('Senior React Native Mobile Engineer');
      expect(stubs[0].remoteType).toBe('remote');
      // The live API has no `id`; the stable id comes from the guid path.
      expect(stubs[0].id).toBe('hml_mobilefirst_senior-react-native-mobile-engineer');
      expect(stubs[0].location).toBe('Remote (United States, Canada)');
      expect(stubs[0].postedAt).toBe(new Date(1774084500 * 1000).toISOString());
      expect(stubs[0].url).toContain('utm_source=api');
    });

    it('keeps the Remote OK listing as both apply target and posting when apply_url stays on Remote OK', async () => {
      // Live feed shape (2026-11-30): apply_url === url === the Remote OK listing.
      const json = readFileSync(resolve(__dirname, 'fixtures/remoteok.json'), 'utf-8');
      const adapter = new RemoteOKAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json) };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) stubs.push(s);
      const posting = await adapter.fetchDetail(stubs[0], ctx);
      expect(posting.applyUrl).toBe('https://remoteOK.com/remote-jobs/remote-lead-go-developer-cloudnative-corp-7788');
      expect(posting.canonicalUrl).toBe('https://remoteok.com/remote-jobs/remote-lead-go-developer-cloudnative-corp-7788');
    });

    it("prefers the employer's form when Remote OK's apply_url leaves the board, keeping the listing for View posting", async () => {
      const feed = [
        { legal: 'Remote OK API Terms' },
        {
          id: '9911',
          position: 'Frontend Engineer',
          company: 'Acme',
          location: 'Worldwide',
          tags: ['react'],
          url: 'https://remoteOK.com/remote-jobs/remote-frontend-engineer-acme-9911',
          apply_url: 'https://boards.greenhouse.io/acme/jobs/9911?gh_src=remoteok',
          date: '2026-11-29T04:40:42+00:00',
          description: '<p>React</p>',
        },
      ];
      const adapter = new RemoteOKAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(JSON.stringify(feed)) };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) stubs.push(s);
      expect(stubs[0].url).toBe('https://boards.greenhouse.io/acme/jobs/9911?gh_src=remoteok');
      const posting = await adapter.fetchDetail(stubs[0], ctx);
      expect(posting.applyUrl).toBe('https://boards.greenhouse.io/acme/jobs/9911?gh_src=remoteok');
      expect(posting.canonicalUrl).toBe('https://remoteok.com/remote-jobs/remote-frontend-engineer-acme-9911');
    });

    it('applies through Himalayas applicationLink unchanged and stores the clean guid listing for View posting', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/himalayas.json'), 'utf-8');
      const adapter = new HimalayasAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json) };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) stubs.push(s);
      const posting = await adapter.fetchDetail(stubs[0], ctx);
      expect(posting.applyUrl).toBe(
        'https://himalayas.app/companies/mobilefirst/jobs/senior-react-native-mobile-engineer?utm_source=api'
      );
      expect(posting.canonicalUrl).toBe('https://himalayas.app/companies/mobilefirst/jobs/senior-react-native-mobile-engineer');
    });
  });

  describe('preferEmployerApplyUrl', () => {
    it('returns the first off-board candidate unchanged, else the listing', () => {
      const listing = 'https://remoteok.com/remote-jobs/x-1';
      expect(preferEmployerApplyUrl('remoteok.com', ['https://remoteOK.com/remote-jobs/x-1'], listing)).toBe(listing);
      expect(preferEmployerApplyUrl('remoteok.com', ['https://www.remoteok.com/l/1'], listing)).toBe(listing);
      expect(preferEmployerApplyUrl('remoteok.com', [undefined, 'not a url', 'https://jobs.lever.co/acme/1?lever-source=x'], listing)).toBe(
        'https://jobs.lever.co/acme/1?lever-source=x'
      );
      expect(isOnBoard('https://cdn.himalayas.app/a', 'himalayas.app')).toBe(true);
      expect(isOnBoard('https://himalayas.app.evil.test/a', 'himalayas.app')).toBe(false);
    });
  });

  describe('Role-filtered remote searches', () => {
    function recordingClient(body: (url: string) => unknown): { client: PoliteHttpClient; urls: string[] } {
      const urls: string[] = [];
      const client = {
        fetch: async (url: string) => {
          urls.push(url);
          const text = JSON.stringify(body(url));
          return { status: 200, text: async () => text, json: async <T>() => JSON.parse(text) as T, headers: new Headers(), fromCache: false };
        },
      } as unknown as PoliteHttpClient;
      return { client, urls };
    }

    const himalayasJob = (slug: string, title: string) => ({
      title,
      companyName: 'Acme',
      companySlug: 'acme',
      locationRestrictions: [],
      description: `<p>${title} working with React and TypeScript on our product.</p>`,
      pubDate: 1774084500,
      applicationLink: `https://himalayas.app/companies/acme/jobs/${slug}?utm_source=api`,
      guid: `https://himalayas.app/companies/acme/jobs/${slug}`,
    });

    it('builds search terms from titles plus English family phrases, skipping non-Latin titles', () => {
      expect(remoteSearchTerms({ titles: ['Senior Frontend Engineer'], limit: 50 }, 3)).toEqual([
        'Senior Frontend Engineer',
        'frontend developer',
        'frontend engineer',
      ]);
      // Persian product-manager titles still get English, role-specific searches.
      expect(remoteSearchTerms({ titles: ['مدیر محصول'], limit: 50 }, 3)).toEqual(['product manager', 'product owner']);
      expect(remoteSearchTerms({ limit: 50 }, 3)).toEqual([]);
    });

    it('Himalayas queries the documented search endpoint per term, page 1 only, and de-duplicates', async () => {
      const { client, urls } = recordingClient(() => ({
        jobs: [himalayasJob('frontend-engineer', 'Frontend Engineer'), himalayasJob('backend-engineer', 'Backend Engineer')],
      }));
      const stubs = [];
      for await (const s of new HimalayasAdapter().search({ titles: ['Senior Frontend Engineer'], remoteOnly: true, limit: 50 }, { httpClient: client })) {
        stubs.push(s);
      }
      expect(urls).toEqual([
        'https://himalayas.app/jobs/api/search?q=Senior%20Frontend%20Engineer',
        'https://himalayas.app/jobs/api/search?q=frontend%20developer',
        'https://himalayas.app/jobs/api/search?q=frontend%20engineer',
      ]);
      expect(urls.some((u) => u.includes('page='))).toBe(false);
      // Same job in all three responses is yielded once; the backend role is filtered out locally.
      expect(stubs.map((s) => s.title)).toEqual(['Frontend Engineer']);
    });

    it('Himalayas falls back to the browse feed without title terms', () => {
      expect(new HimalayasAdapter().buildSearchUrls({ limit: 50 })).toEqual(['https://himalayas.app/jobs/api?limit=20']);
    });

    it('Remotive asks for the role category, or searches a single title', () => {
      const adapter = new RemotiveAdapter();
      expect(adapter.buildSearchUrl({ titles: ['Senior Frontend Engineer'], limit: 50 })).toBe(
        'https://remotive.com/api/remote-jobs?category=software-development'
      );
      expect(adapter.buildSearchUrl({ titles: ['Product Designer'], limit: 50 })).toBe('https://remotive.com/api/remote-jobs?category=design');
      expect(adapter.buildSearchUrl({ titles: ['Wildlife Photographer'], limit: 50 })).toBe(
        'https://remotive.com/api/remote-jobs?search=Wildlife%20Photographer&limit=100'
      );
      expect(adapter.rateLimit.requestsPerMinute).toBeLessThanOrEqual(2);
    });

    it('Remotive reuses a response instead of re-fetching within its cache window', async () => {
      clearRemotiveCache();
      const { client, urls } = recordingClient(() => ({
        jobs: [{ id: 1, url: 'https://remotive.com/remote-jobs/software-dev/frontend-1', title: 'Frontend Developer', company_name: 'Acme', candidate_required_location: 'Worldwide' }],
      }));
      const query = { titles: ['Frontend Developer'], remoteOnly: true, limit: 50 };
      for (let i = 0; i < 2; i++) {
        const stubs = [];
        for await (const s of new RemotiveAdapter().search(query, { httpClient: client })) stubs.push(s);
        expect(stubs).toHaveLength(1);
      }
      expect(urls).toHaveLength(1);
      clearRemotiveCache();
    });

    it('Working Nomads reads the documented exposed_jobs feed and filters by title locally', async () => {
      const { client, urls } = recordingClient(() => [
        { url: 'https://www.workingnomads.com/job/go/101/', title: 'Senior Frontend Developer', company_name: 'Acme', category_name: 'Development', tags: 'react,typescript', location: 'Europe', description: '<p>React</p>' },
        { url: 'https://www.workingnomads.com/job/go/102/', title: 'Appointment Setter', company_name: 'Acme', category_name: 'Sales', tags: 'sales', location: '', description: '<p>Calls</p>' },
      ]);
      const stubs = [];
      for await (const s of new WorkingNomadsAdapter().search({ titles: ['Frontend Developer'], remoteOnly: true, limit: 50 }, { httpClient: client })) {
        stubs.push(s);
      }
      expect(urls).toEqual(['https://www.workingnomads.com/api/exposed_jobs/']);
      expect(stubs.map((s) => [s.id, s.title, s.location])).toEqual([['wn_101', 'Senior Frontend Developer', 'Remote (Europe)']]);
    });
  });

  describe('Regional & NGO Boards (ReliefWeb, UNjobs, ACBAR, Jobs.af)', () => {
    it('parses ReliefWeb humanitarian vacancies', async () => {
      const json = readFileSync(resolve(__dirname, 'fixtures/reliefweb.json'), 'utf-8');
      const adapter = new ReliefWebAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(json) };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) stubs.push(s);
      expect(stubs).toHaveLength(1);
      expect(stubs[0].company).toBe('UNICEF');
      expect(stubs[0].location).toContain('Afghanistan');
    });

    it('parses UNjobs RSS feed', async () => {
      const rss = readFileSync(resolve(__dirname, 'fixtures/unjobs.rss'), 'utf-8');
      const adapter = new UNjobsAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(rss) };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) stubs.push(s);
      expect(stubs).toHaveLength(1);
      expect(stubs[0].title).toContain('Project Coordinator');
      expect(stubs[0].company).toBe('UNDP');
    });

    it('parses the ACBAR job cards (the /en/jobs layout since late 2026)', async () => {
      const html = readFileSync(resolve(__dirname, 'fixtures/acbar.html'), 'utf-8');
      const adapter = new AcbarAdapter();
      const requested: string[] = [];
      const client = createMockClient(html);
      const ctx: AdapterContext = { httpClient: { ...client, fetch: (url: string, o?: never) => (requested.push(url), client.fetch(url, o)) } as PoliteHttpClient };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) stubs.push(s);
      expect(stubs).toHaveLength(2);
      expect(stubs[0].title).toBe('Senior Nutrition Specialist');
      expect(stubs[0].company).toBe('Action Against Hunger');
      expect(stubs[0].location).toBe('Herat, Afghanistan');
      expect(stubs[0].url).toBe('https://www.acbar.org/en/jobs/details/8822/senior-nutrition-specialist');
      expect(stubs[0].extra).toMatchObject({ closingDate: '2026-04-10', employment: 'Part Time' });
      expect(stubs[1].company).toBe('Kabul Health & Education Trust');
      expect(requested[0]).toBe('https://www.acbar.org/en/jobs');
      // A second page with the same jobs (a site that ignores ?page=) ends the list.
      expect(requested).toHaveLength(2);
    });

    it('reports an ACBAR page without job cards as an error, not as an empty answer', async () => {
      const errors: string[] = [];
      const ctx: AdapterContext = {
        httpClient: createMockClient('<html><body><h1>ACBAR</h1></body></html>'),
        logger: { info: () => {}, warn: () => {}, error: (m: string, ...a: unknown[]) => errors.push(`${m} ${a.map(String).join(' ')}`) },
      };
      const stubs = [];
      for await (const s of new AcbarAdapter().search({ limit: 5 }, ctx)) stubs.push(s);
      expect(stubs).toHaveLength(0);
      expect(errors.join(' ')).toMatch(/no job cards/);
    });

    it('reads an ACBAR job page by its sections', () => {
      const md = parseAcbarJobDetail(
        '<article class="acbar-jd__card"><div class="acbar-jd__card-head"><h2 class="acbar-jd__card-title">Job Summary</h2></div><div class="acbar-jd__rich acbar-rich-content"><p>Lead the nutrition team in Herat.</p></div></article>' +
          '<article class="acbar-jd__card"><div class="acbar-jd__card-head"><h2 class="acbar-jd__card-title">Job Requirements</h2></div><div class="acbar-jd__rich acbar-rich-content"><p>A degree in public health.</p></div></article>'
      );
      expect(md).toContain('## Job Summary');
      expect(md).toContain('Lead the nutrition team in Herat.');
      expect(md).toContain('## Job Requirements');
      expect(acbarEmploymentType('Part Time')).toBe('part-time');
      expect(acbarEmploymentType('Consultancy')).toBe('contract');
    });

    it('parses Jobs.af RSS vacancies', async () => {
      const rss = readFileSync(resolve(__dirname, 'fixtures/jobsaf.rss'), 'utf-8');
      const adapter = new JobsAfAdapter();
      const ctx: AdapterContext = { httpClient: createMockClient(rss) };

      const stubs = [];
      for await (const s of adapter.search({ limit: 5 }, ctx)) stubs.push(s);
      expect(stubs).toHaveLength(1);
      expect(stubs[0].company).toBe('Roshan Telecom');
    });
  });
});
