/**
 * Serves the simulated job web (postings.ts) through globalThis.fetch, using the same
 * URL patterns and JSON/RSS/HTML response shapes the real public endpoints return.
 * Unknown hosts get an empty but valid response so directory boards resolve quickly.
 */
import { JOB_WEB, postingsFor, type FixturePosting, type WwrCategory } from './postings.js';

const PUBLISHED_ISO = '2026-11-27T09:00:00Z';
const PUBLISHED_RFC = 'Fri, 27 Nov 2026 09:00:00 GMT';

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function xml(body: string): Response {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'application/rss+xml' } });
}

function html(body: string): Response {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

function notFound(): Response {
  return new Response('Not found', { status: 404 });
}

/** Greenhouse returns HTML entity-encoded content when ?content=true. */
function entityEncode(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function plain(s: string): string {
  return s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function locLabel(p: FixturePosting): string {
  if (p.remote) return 'Remote';
  return [p.city, p.country].filter(Boolean).join(', ');
}

function byNumericId(id: string | number): FixturePosting | undefined {
  const n = Number(id);
  return JOB_WEB.find((p) => p.numericId === n);
}

function greenhouse(url: URL): Response | null {
  const m = url.pathname.match(/^\/v1\/boards\/([^/]+)\/jobs(?:\/(\d+))?$/);
  if (url.hostname !== 'boards-api.greenhouse.io' || !m) return null;
  const toJob = (p: FixturePosting) => ({
    id: p.numericId,
    internal_job_id: p.numericId + 1,
    title: p.title,
    updated_at: PUBLISHED_ISO,
    location: { name: locLabel(p) },
    absolute_url: `https://boards.greenhouse.io/${p.boardSlug}/jobs/${p.numericId}`,
    content: entityEncode(p.descriptionHtml),
    departments: [{ name: p.family }],
  });
  if (m[2]) {
    const p = byNumericId(m[2]);
    return p && p.ats === 'greenhouse' ? json(toJob(p)) : notFound();
  }
  const jobs = postingsFor('greenhouse', m[1]).map(toJob);
  return json({ jobs, meta: { total: jobs.length } });
}

function lever(url: URL): Response | null {
  const m = url.pathname.match(/^\/v0\/postings\/([^/]+)(?:\/([^/]+))?$/);
  if (url.hostname !== 'api.lever.co' || !m) return null;
  const toPosting = (p: FixturePosting) => ({
    id: String(p.numericId),
    text: p.title,
    categories: { location: locLabel(p), team: p.family, commitment: 'Full-time' },
    workplaceType: p.remote ? 'remote' : 'onsite',
    createdAt: Date.parse(PUBLISHED_ISO),
    hostedUrl: `https://jobs.lever.co/${p.boardSlug}/${p.numericId}`,
    applyUrl: `https://jobs.lever.co/${p.boardSlug}/${p.numericId}/apply`,
    description: p.descriptionHtml,
    descriptionPlain: plain(p.descriptionHtml),
    lists: [],
  });
  if (m[2]) {
    const p = byNumericId(m[2]);
    return p && p.ats === 'lever' ? json(toPosting(p)) : notFound();
  }
  return json(postingsFor('lever', m[1]).map(toPosting));
}

function ashby(url: URL): Response | null {
  const m = url.pathname.match(/^\/posting-api\/job-board\/([^/]+)(?:\/job\/([^/]+))?$/);
  if (url.hostname !== 'api.ashbyhq.com' || !m) return null;
  const toJob = (p: FixturePosting) => ({
    id: String(p.numericId),
    title: p.title,
    location: locLabel(p),
    isRemote: p.remote,
    department: p.family,
    publishedAt: PUBLISHED_ISO,
    jobUrl: `https://jobs.ashbyhq.com/${p.boardSlug}/${p.numericId}`,
    applyUrl: `https://jobs.ashbyhq.com/${p.boardSlug}/${p.numericId}/application`,
    descriptionHtml: p.descriptionHtml,
  });
  if (m[2]) {
    const p = byNumericId(m[2]);
    return p && p.ats === 'ashby' ? json(toJob(p)) : notFound();
  }
  return json({ jobs: postingsFor('ashby', m[1]).map(toJob) });
}

function workable(url: URL): Response | null {
  const m = url.pathname.match(/^\/api\/v1\/widget\/accounts\/([^/]+)(?:\/jobs\/([^/]+))?$/);
  if (url.hostname !== 'apply.workable.com' || !m) return null;
  if (m[2]) {
    const p = JOB_WEB.find((x) => x.ats === 'workable' && `W${x.numericId}` === m[2]);
    if (!p) return notFound();
    // Real Workable splits the ad into description / requirements / benefits.
    const [desc, ...rest] = p.descriptionHtml.split('<h3>What we are looking for</h3>');
    return json({
      title: p.title,
      description: desc,
      requirements: rest.join(''),
      benefits: '<p>Health insurance and learning budget.</p>',
      employment_type: 'Full-time',
      telecommuting: p.remote,
      city: p.city,
      country: p.country,
    });
  }
  // The list call carries no description, so the engine must hydrate details.
  return json({
    total: postingsFor('workable', m[1]).length,
    results: postingsFor('workable', m[1]).map((p) => ({
      id: p.numericId,
      title: p.title,
      shortcode: `W${p.numericId}`,
      department: p.family,
      city: p.remote ? '' : p.city,
      country: p.remote ? '' : p.country,
      telecommuting: p.remote,
      published: PUBLISHED_ISO,
    })),
  });
}

function smartrecruiters(url: URL): Response | null {
  const m = url.pathname.match(/^\/v1\/companies\/([^/]+)\/postings(?:\/([^/]+))?$/);
  if (url.hostname !== 'api.smartrecruiters.com' || !m) return null;
  if (m[2]) {
    const p = byNumericId(m[2]);
    if (!p || p.ats !== 'smartrecruiters') return notFound();
    const [desc, ...rest] = p.descriptionHtml.split('<h3>What we are looking for</h3>');
    return json({
      id: String(p.numericId),
      name: p.title,
      jobAd: {
        sections: {
          companyDescription: { text: `<p>${p.company} is an equal opportunity employer.</p>` },
          jobDescription: { text: desc },
          qualifications: { text: rest.join('') || '<ul><li>Relevant experience.</li></ul>' },
          additionalInformation: { text: '<p>Apply with your CV.</p>' },
        },
      },
      typeOfEmployment: { label: 'Full-time' },
    });
  }
  const content = postingsFor('smartrecruiters', m[1]).map((p) => ({
    id: String(p.numericId),
    name: p.title,
    releasedDate: PUBLISHED_ISO,
    location: { city: p.remote ? '' : p.city, region: '', country: p.remote ? '' : p.country, remote: p.remote },
    department: { label: p.family },
    typeOfEmployment: { label: 'Full-time' },
  }));
  return json({ offset: 0, limit: content.length, totalFound: content.length, content });
}

function weworkremotely(url: URL): Response | null {
  if (url.hostname !== 'weworkremotely.com') return null;
  const m = url.pathname.match(/^\/categories\/remote-([a-z-]+)-jobs\.rss$/);
  if (!m) return xml('<?xml version="1.0"?><rss version="2.0"><channel></channel></rss>');
  const cat = m[1] as WwrCategory;
  const items = postingsFor('weworkremotely')
    .filter((p) => p.wwrCategory === cat || (cat === 'programming' && /programming$/.test(p.wwrCategory ?? '')))
    .map(
      (p) =>
        `<item><title><![CDATA[${p.company}: ${p.title}]]></title><region><![CDATA[Anywhere in the World]]></region><link>https://weworkremotely.com/remote-jobs/${p.numericId}</link><guid>https://weworkremotely.com/remote-jobs/${p.numericId}</guid><pubDate>${PUBLISHED_RFC}</pubDate><description><![CDATA[${p.descriptionHtml}]]></description></item>`
    )
    .join('');
  return xml(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>WWR</title>${items}</channel></rss>`);
}

function reliefweb(url: URL): Response | null {
  if (url.hostname !== 'api.reliefweb.int') return null;
  return json({
    totalCount: postingsFor('reliefweb').length,
    data: postingsFor('reliefweb').map((p) => ({
      id: String(p.numericId),
      fields: {
        title: p.title,
        url: `https://reliefweb.int/job/${p.numericId}`,
        source: [{ name: p.company, shortname: p.company }],
        country: [{ name: p.country || 'Afghanistan' }],
        city: p.city ? [{ name: p.city }] : [],
        body: plain(p.descriptionHtml),
        'body-html': p.descriptionHtml,
        date: { created: PUBLISHED_ISO, closing: '2026-12-31T00:00:00Z' },
      },
    })),
  });
}

function unjobs(url: URL): Response | null {
  if (url.hostname !== 'unjobs.org') return null;
  const items = postingsFor('unjobs')
    .map(
      (p) =>
        `<item><title><![CDATA[${p.title} - ${p.company}, ${locLabel(p)}]]></title><link>https://unjobs.org/vacancies/${p.numericId}</link><pubDate>${PUBLISHED_RFC}</pubDate><description><![CDATA[${p.descriptionHtml}]]></description></item>`
    )
    .join('');
  return xml(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>UNjobs</title>${items}</channel></rss>`);
}

function acbar(url: URL): Response | null {
  if (url.hostname !== 'www.acbar.org') return null;
  // ACBAR's layout since late 2026 (live 2026-12-06): /en/jobs lists job cards, 20 a page; each
  // job page has titled sections. The old /jobs table answers with the home page.
  const detail = url.pathname.match(/^\/en\/jobs\/details\/(\d+)/);
  if (detail) {
    const p = byNumericId(detail[1]);
    if (!p || p.ats !== 'acbar') return notFound();
    return html(
      `<html><body><h1>${p.title}</h1><article class="acbar-jd__card"><div class="acbar-jd__card-head"><h2 class="acbar-jd__card-title">Job Summary</h2></div><div class="acbar-jd__rich acbar-rich-content">${p.descriptionHtml.replace(/<\/?div[^>]*>/g, '')}</div></article></body></html>`
    );
  }
  if (url.pathname !== '/en/jobs') return html('<html><body><h1>ACBAR</h1></body></html>');
  const page = Number(url.searchParams.get('page') ?? '1');
  // The list page carries no description, so the engine must hydrate details.
  const cards = postingsFor('acbar')
    .slice((page - 1) * 20, page * 20)
    .map(
      (p) =>
        `<div class="job-card"><div class="job-card__main"><a href="https://www.acbar.org/en/jobs/details/${p.numericId}/${slugify(p.title)}" class="job-card__title">${p.title}</a><div class="job-card__company " >${p.company} <span class="job-dot">•</span> <span class="job-pill">Full Time </span></div></div><div class="job-card__meta"><span class="job-pill"><i class="fa fa-map-marker" aria-hidden="true"></i> ${locLabel(p).replace(/,\s*Afghanistan$/i, '')}</span><span class="job-pill"><i class="fa fa-calendar" aria-hidden="true"></i> 2026-12-30 </span></div></div>`
    )
    .join('');
  return html(`<html><body><div class="jobs-toolbar__count">${postingsFor('acbar').length} jobs found</div>${cards}</body></html>`);
}

function jobsaf(url: URL): Response | null {
  if (!url.hostname.endsWith('jobs.af')) return null;
  const items = postingsFor('jobsaf')
    .map(
      (p) =>
        `<item><title><![CDATA[${p.title}]]></title><link>https://www.jobs.af/jobs/${p.numericId}</link><author><![CDATA[${p.company}]]></author><location><![CDATA[${locLabel(p)}]]></location><pubDate>${PUBLISHED_RFC}</pubDate><description><![CDATA[${p.descriptionHtml}]]></description></item>`
    )
    .join('');
  return xml(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Jobs.af</title>${items}</channel></rss>`);
}

const PUBLISHED_EPOCH = Math.floor(Date.parse(PUBLISHED_ISO) / 1000);

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Himalayas category labels per fixture family, in the live API's "Title-Case-Dashed" style. */
const HIMALAYAS_CATEGORIES: Record<string, string[]> = {
  frontend: ['Frontend-Developer', 'Web-Developer', 'Software-Engineer'],
  backend: ['Backend-Developer', 'Software-Engineer'],
  devops: ['DevOps-Engineer', 'Cloud-Engineer'],
  design: ['Product-Designer', 'UX-Designer'],
  product: ['Product-Manager'],
  ml: ['Machine-Learning-Engineer', 'AI-Engineer'],
  data: ['Data-Scientist', 'Data-Analyst'],
  sales: ['Account-Executive', 'Sales'],
};

/** Words that appear in most titles and so barely move Himalayas' relevance ranking. */
const WEAK_QUERY_WORDS = new Set(['senior', 'junior', 'lead', 'staff', 'engineer', 'developer', 'manager', 'specialist']);

function himalayas(url: URL): Response | null {
  if (url.hostname !== 'himalayas.app' || !url.pathname.startsWith('/jobs/api')) return null;
  const all = postingsFor('himalayas');
  const toJob = (p: FixturePosting) => {
    const guid = `https://himalayas.app/companies/${slugify(p.company)}/jobs/${slugify(p.title)}-${p.numericId}`;
    return {
      title: p.title,
      excerpt: plain(p.descriptionHtml).slice(0, 160),
      companyName: p.company,
      companySlug: slugify(p.company),
      companyLogo: '',
      employmentType: 'Full Time',
      minSalary: null,
      maxSalary: null,
      seniority: [/^senior|^staff/i.test(p.title) ? 'Senior' : 'Mid-level'],
      currency: 'USD',
      locationRestrictions: p.locationRestrictions ?? [],
      timezoneRestrictions: [],
      categories: HIMALAYAS_CATEGORIES[p.family] ?? ['Other'],
      parentCategories: ['Developer'],
      description: p.descriptionHtml,
      pubDate: PUBLISHED_EPOCH,
      expiryDate: PUBLISHED_EPOCH + 60 * 86400,
      applicationLink: `${guid}?utm_source=api`,
      guid,
    };
  };
  const page = (jobs: FixturePosting[], total: number) =>
    json({ comments: 'Search results come 20 to a page.', updatedAt: PUBLISHED_EPOCH, offset: 0, limit: 20, totalCount: total, jobs: jobs.map(toJob) });

  if (url.pathname === '/jobs/api/search') {
    // Relevance search over title + categories, 20 per page (page 1 only: robots.txt disallows "&page=").
    const words = (url.searchParams.get('q') || '').toLowerCase().split(/[^a-z0-9.+#]+/).filter(Boolean);
    const scored = all
      .map((p, idx) => {
        const title = p.title.toLowerCase();
        const cats = (HIMALAYAS_CATEGORIES[p.family] ?? []).join(' ').toLowerCase();
        let score = 0;
        for (const w of words) {
          const weight = WEAK_QUERY_WORDS.has(w) ? 0.25 : 1;
          if (title.includes(w)) score += 2 * weight;
          else if (cats.includes(w)) score += weight;
        }
        return { p, idx, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.idx - b.idx);
    return page(scored.slice(0, 20).map((x) => x.p), scored.length);
  }
  if (url.pathname === '/jobs/api') return page(all.slice(0, 20), all.length);
  return notFound();
}

function remoteok(url: URL): Response | null {
  if (url.hostname !== 'remoteok.com' || url.pathname !== '/api') return null;
  const legal = { last_updated: PUBLISHED_EPOCH, legal: 'API Terms of Service: Please link back to the URL on Remote OK and mention Remote OK as a source.' };
  const jobs = postingsFor('remoteok').map((p) => {
    const slug = `remote-${slugify(p.title)}-${slugify(p.company)}-${p.numericId}`;
    return {
      slug,
      id: String(p.numericId),
      epoch: PUBLISHED_EPOCH,
      date: PUBLISHED_ISO,
      company: p.company,
      company_logo: '',
      position: p.title,
      tags: [p.family, 'full time'],
      description: p.descriptionHtml,
      location: '',
      apply_url: `https://remoteOK.com/remote-jobs/${slug}`,
      salary_min: 0,
      salary_max: 0,
      url: `https://remoteOK.com/remote-jobs/${slug}`,
    };
  });
  return json([legal, ...jobs]);
}

function workingnomads(url: URL): Response | null {
  if (url.hostname !== 'www.workingnomads.com') return null;
  // The internal Elasticsearch endpoint refuses automated clients, as it does live.
  if (url.pathname.startsWith('/jobsapi/')) return new Response('Forbidden', { status: 403 });
  if (url.pathname !== '/api/exposed_jobs/') return notFound();
  return json(
    postingsFor('workingnomads').map((p) => ({
      url: `https://www.workingnomads.com/job/go/${p.numericId}/`,
      title: p.title,
      company_name: p.company,
      category_name: p.family === 'design' ? 'Design' : p.family === 'admin' ? 'Administration' : p.family === 'sales' ? 'Sales' : 'Development',
      tags: `${p.family},remote`,
      location: 'Anywhere',
      pub_date: '2026-11-27T04:00:00-05:00',
      description: p.descriptionHtml,
    }))
  );
}

/** robots.txt as served live (2026-11-29), trimmed to the rules that touch the endpoints Kaarjoo calls. */
const ROBOTS: Record<string, string> = {
  'remotive.com': ['User-agent: *', 'Disallow: /*search=', 'Disallow: /jobs/*', 'Disallow: /api/*', 'Disallow: /*category='].join('\n'),
  'himalayas.app': ['User-Agent: *', 'Allow: /', 'Disallow: /apply', 'Disallow: /jobs?page=', 'Disallow: /jobs*&page=', 'Disallow: /jobs/*?page='].join('\n'),
  // Live 2026-12-06: both sources are no longer asked (RETIRED_SOURCES in the engine).
  'unjobs.org': ['User-agent: *', 'Disallow: /'].join('\n'),
  'www.jobs.af': ['User-Agent: *', 'Allow: /', 'Disallow: /jobs'].join('\n'),
};

const HANDLERS = [greenhouse, lever, ashby, workable, smartrecruiters, weworkremotely, reliefweb, unjobs, acbar, jobsaf, himalayas, remoteok, workingnomads];

export interface MockFetchStats {
  requests: number;
  byHost: Map<string, number>;
  /** Every URL requested, in order (robots.txt included). */
  urls: string[];
}

export function installJobWebFetch(): MockFetchStats {
  const stats: MockFetchStats = { requests: 0, byHost: new Map(), urls: [] };
  globalThis.fetch = (async (input: string | URL | Request) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(raw);
    stats.requests++;
    stats.urls.push(raw);
    stats.byHost.set(url.hostname, (stats.byHost.get(url.hostname) ?? 0) + 1);
    if (url.pathname === '/robots.txt') {
      const body = ROBOTS[url.hostname] ?? 'User-agent: *\nAllow: /\n';
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }
    for (const handler of HANDLERS) {
      const res = handler(url);
      if (res) return res;
    }
    // Directory boards outside the fixture web: valid but empty board.
    if (url.hostname.includes('lever.co')) return json([]);
    if (url.hostname.includes('rss') || raw.endsWith('.rss') || raw.endsWith('.xml')) {
      return xml('<?xml version="1.0"?><rss version="2.0"><channel></channel></rss>');
    }
    return json({ jobs: [], results: [], content: [], data: [] });
  }) as typeof fetch;
  return stats;
}
