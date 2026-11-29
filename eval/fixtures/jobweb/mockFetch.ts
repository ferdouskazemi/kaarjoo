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
  const detail = url.pathname.match(/^\/jobs?\/(\d+)/);
  if (detail) {
    const p = byNumericId(detail[1]);
    if (!p || p.ats !== 'acbar') return notFound();
    return html(
      `<html><body><h1>${p.title}</h1><div class="job-details">${p.descriptionHtml.replace(/<\/?div[^>]*>/g, '')}</div></body></html>`
    );
  }
  // The list page carries no description, so the engine must hydrate details.
  const rows = postingsFor('acbar')
    .map(
      (p) =>
        `<tr><td><a href="/jobs/${p.numericId}-${p.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}">${p.title}</a></td><td>${p.company}</td><td>${locLabel(p)}</td><td>2026-12-30</td></tr>`
    )
    .join('');
  return html(`<html><body><table class="jobs"><tr><th>Title</th><th>Organization</th><th>Location</th><th>Closing</th></tr>${rows}</table></body></html>`);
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

const HANDLERS = [greenhouse, lever, ashby, workable, smartrecruiters, weworkremotely, reliefweb, unjobs, acbar, jobsaf];

export interface MockFetchStats {
  requests: number;
  byHost: Map<string, number>;
}

export function installJobWebFetch(): MockFetchStats {
  const stats: MockFetchStats = { requests: 0, byHost: new Map() };
  globalThis.fetch = (async (input: string | URL | Request) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(raw);
    stats.requests++;
    stats.byHost.set(url.hostname, (stats.byHost.get(url.hostname) ?? 0) + 1);
    if (url.pathname === '/robots.txt') {
      return new Response('User-agent: *\nAllow: /\n', { status: 200, headers: { 'Content-Type': 'text/plain' } });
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
