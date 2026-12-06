/**
 * One-time pass over the US colleges in the app's list (owner, 2026-12-05: "start the pass"): for
 * each college, the address of its own job page and the hiring system behind it (Workday, Oracle,
 * PeopleAdmin, …). The app reads the systems that allow it (Workday, Oracle) and links the person
 * to every other college's job page to open themselves.
 *
 * Polite by design: robots.txt is read for every host and its rules are kept (also on each
 * redirect), one request at a time per college, a dozen colleges at once, 12 s timeouts, a plain
 * user agent with no personal details. Only public pages; nothing is submitted.
 *
 *   npx tsx scripts/build-college-careers.mts <progress.json>   (re-run to resume)
 * writes packages/shared/src/academic/collegeCareerData.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadCollegeDirectory } from '../packages/shared/src/academic/collegeDirectory.js';

const UA = 'Kaarjoo/1.0 (desktop job search tool; one-time college job-page list)';
const CONCURRENCY = 12;
const TIMEOUT_MS = 12_000;
const progressFile = process.argv[2] ?? 'college-careers-progress.json';
const outFile = path.resolve('packages/shared/src/academic/collegeCareerData.ts');

export interface CareerRecord {
  id: string;
  /** The job page to open: the hiring system's page when one was found, else the college's own. */
  url?: string;
  system?: string;
  workday?: { host: string; tenant: string; site: string };
  oracle?: { host: string; site: string };
}

// Hiring systems, by the address of their pages.
const SYSTEMS: Array<[string, RegExp]> = [
  ['workday', /\.myworkdayjobs\.com\//i],
  ['oracle', /\.oraclecloud\.com\/hcmUI\/CandidateExperience/i],
  ['peopleadmin', /peopleadmin\.com|\/postings\/search\b/i],
  ['neogov', /governmentjobs\.com|schooljobs\.com/i],
  ['icims', /\.icims\.com/i],
  ['taleo', /\.taleo\.net/i],
  ['ultipro', /ultipro\.com|\.ukg\.net/i],
  ['pageup', /pageuppeople\.com/i],
  ['interfolio', /apply\.interfolio\.com/i],
  ['cornerstone', /\.csod\.com/i],
  ['jobvite', /jobvite\.com/i],
  ['successfactors', /successfactors\.(com|eu)|sapsf\.com/i],
  ['paycom', /paycomonline\.net|paylocity\.com|workforcenow\.adp\.com|myjobs\.adp\.com|recruiting\.adp\.com/i],
  ['applitrack', /applitrack\.com/i],
  ['silkroad', /silkroad\.com/i],
  ['hrmdirect', /hrmdirect\.com/i],
  ['applicantpro', /applicantpro\.com/i],
  ['careerplug', /careerplug\.com/i],
  ['higheredjobs', /higheredjobs\.com\/(?:institution|search)/i],
];
const WORKDAY = /https:\/\/([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/;
const ORACLE = /https:\/\/([a-z0-9-]+\.fa(?:\.[a-z0-9-]+)*\.oraclecloud\.com)\/hcmUI\/CandidateExperience\/[a-z]{2}(?:-[A-Z]{2})?\/sites\/([A-Za-z0-9_]+)/;
const JOBISH = /\b(jobs?|employment|careers?|positions?|openings?|opportunities|vacanc(?:y|ies)|hiring|work (?:at|for|with))\b/i;
const FOLLOW = /\b(faculty (?:positions|openings|jobs|employment)|academic (?:positions|jobs)|(?:current|job) (?:openings|postings|opportunities|vacancies)|view (?:all )?(?:jobs|openings|positions)|search (?:jobs|openings|positions)|employment opportunities|job opportunities)\b/i;
// Student applications and admissions are not job pages (trial: "Apply now" led to admissions).
const ADMISSIONS = /admission|apply-now|\/apply\/?$|prospect|enroll|\/application|financial-aid|tuition/i;
// Sign-in pages, employees' internal portals and applicants' accounts are not the public job page.
const PRIVATE = /login|signin|sign-in|\bsso\b|internal-|\/account|applications\/submitted|logout|myapplications/i;

// --- robots.txt, per host ---------------------------------------------------------------------
type Rule = { allow: boolean; path: string };
const robotsCache = new Map<string, Promise<Rule[]>>();
function parseRobots(text: string): Rule[] {
  const groups: Array<{ agents: string[]; rules: Rule[] }> = [];
  let cur: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = /^(user-agent|allow|disallow)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(m[2].trim().toLowerCase());
      lastWasAgent = true;
    } else if (cur) {
      lastWasAgent = false;
      if (m[2].trim() || key === 'allow') cur.rules.push({ allow: key === 'allow', path: m[2].trim() });
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a === 'kaarjoo'));
  const star = groups.filter((g) => g.agents.includes('*'));
  return (mine.length ? mine : star).flatMap((g) => g.rules).filter((r) => r.path !== '' || r.allow);
}
function allowedBy(rules: Rule[], pathAndQuery: string): boolean {
  let best: Rule | null = null;
  for (const r of rules) {
    const rx = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (rx.test(pathAndQuery) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return !best || best.allow;
}
async function robotsAllow(url: URL): Promise<boolean> {
  let p = robotsCache.get(url.host);
  if (!p) {
    p = fetch(`${url.protocol}//${url.host}/robots.txt`, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) })
      .then(async (r) => (r.status >= 400 ? [] : parseRobots((await r.text()).slice(0, 200_000))))
      // An unreachable robots.txt: the site itself is unreachable too, so nothing is lost.
      .catch(() => []);
    robotsCache.set(url.host, p);
  }
  return allowedBy(await p, url.pathname + url.search);
}

/** A page, following redirects by hand so robots.txt is kept on every host. */
async function getPage(start: string): Promise<{ url: string; html: string } | null> {
  let url = start;
  for (let hop = 0; hop < 5; hop++) {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!(await robotsAllow(u))) return null;
    let res: Response;
    try {
      res = await fetch(u, { headers: { 'user-agent': UA, accept: 'text/html' }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      return null;
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return null;
      url = new URL(loc, u).toString();
      continue;
    }
    if (res.status !== 200 || !/html/i.test(res.headers.get('content-type') ?? 'text/html')) return null;
    return { url: u.toString(), html: (await res.text()).slice(0, 600_000) };
  }
  return null;
}

const hrefs = (html: string, base: string) =>
  [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)].flatMap((m) => {
    try {
      return [{ href: new URL(m[1].replace(/&amp;/g, '&'), base).toString(), text: m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() }];
    } catch {
      return [];
    }
  });

/** What a page says about the hiring system: from its own address and the links on it. */
function systemOn(page: { url: string; html: string }): CareerRecord | null {
  const links = [page.url, ...hrefs(page.html, page.url).map((l) => l.href)].filter((l) => !PRIVATE.test(l));
  for (const l of links) {
    const wd = WORKDAY.exec(l);
    if (wd && !/^(wday|en-US|login)$/i.test(wd[3])) return { id: '', url: `https://${wd[1]}.${wd[2]}.myworkdayjobs.com/${wd[3]}`, system: 'workday', workday: { host: `${wd[1]}.${wd[2]}.myworkdayjobs.com`, tenant: wd[1], site: wd[3] } };
  }
  for (const l of links) {
    const or = ORACLE.exec(l);
    if (or) return { id: '', url: l.split('?')[0], system: 'oracle', oracle: { host: or[1], site: or[2] } };
  }
  for (const l of links) {
    const sys = SYSTEMS.find(([, rx]) => rx.test(l));
    if (sys) return { id: '', url: l.replace(/[?&]_sp=[^&]*/, ''), system: sys[0] };
  }
  return null;
}

async function discover(college: { id: string; domains: string[] }): Promise<CareerRecord> {
  const domain = college.domains[0].replace(/^www\./i, '').toLowerCase();
  const candidates = [`https://jobs.${domain}/`, `https://careers.${domain}/`, `https://employment.${domain}/`, `https://${domain}/jobs`, `https://${domain}/employment`, `https://${domain}/careers`, `https://hr.${domain}/`, `https://${domain}/human-resources`];
  for (const start of candidates) {
    const page = await getPage(start);
    if (!page) continue;
    const title = /<title[^>]*>([^<]*)/i.exec(page.html)?.[1] ?? '';
    if (!JOBISH.test(`${new URL(page.url).host} ${new URL(page.url).pathname} ${title}`) || ADMISSIONS.test(new URL(page.url).pathname)) continue;
    const found = systemOn(page);
    if (found && (found.system === 'workday' || found.system === 'oracle')) return { ...found, id: college.id };
    // One more step: the page's "faculty positions" / "current openings" link.
    const next = hrefs(page.html, page.url).find((l) => FOLLOW.test(l.text) || (FOLLOW.test(l.href) && JOBISH.test(l.href)));
    if (next && next.href !== page.url) {
      const nextPage = ADMISSIONS.test(next.href) || PRIVATE.test(next.href) ? null : await getPage(next.href);
      const deeper = nextPage ? systemOn(nextPage) : null;
      if (deeper) return { ...deeper, id: college.id };
      if (!found && nextPage) return { id: college.id, url: nextPage.url, system: 'own' };
    }
    return found ? { ...found, id: college.id } : { id: college.id, url: page.url, system: 'own' };
  }
  return { id: college.id };
}

const dir = await loadCollegeDirectory();
const done: Record<string, CareerRecord> = fs.existsSync(progressFile) ? JSON.parse(fs.readFileSync(progressFile, 'utf8')) : {};
// LIMIT=n: a short trial on the first n colleges still to do.
const todo = dir.colleges.filter((c) => c.domains.length && !done[c.id]).slice(0, Number(process.env.LIMIT) || undefined);
console.log(`colleges ${dir.colleges.length}, with a web address ${dir.colleges.filter((c) => c.domains.length).length}, already done ${Object.keys(done).length}, to do ${todo.length}`);
let next = 0;
let finished = 0;
const started = Date.now();
const save = () => fs.writeFileSync(progressFile, JSON.stringify(done));
async function worker() {
  while (next < todo.length) {
    const c = todo[next++];
    try {
      done[c.id] = await discover(c);
    } catch {
      done[c.id] = { id: c.id };
    }
    if (++finished % 100 === 0) {
      save();
      const rate = finished / ((Date.now() - started) / 60_000);
      console.log(`${finished}/${todo.length} (${rate.toFixed(0)} a minute, about ${Math.round((todo.length - finished) / rate)} minutes left)`);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
save();

// The data module: one line per college that has a job page ("id\tsystem\turl\textra").
const records = Object.values(done).filter((r) => r.url);
const line = (r: CareerRecord) => [r.id, r.system ?? 'own', r.url, r.workday ? `${r.workday.host}|${r.workday.tenant}|${r.workday.site}` : r.oracle ? `${r.oracle.host}|${r.oracle.site}` : ''].join('\t');
const tally: Record<string, number> = {};
for (const r of records) tally[r.system ?? 'own'] = (tally[r.system ?? 'own'] ?? 0) + 1;
fs.writeFileSync(
  outFile,
  `// Generated by scripts/build-college-careers.mts on ${new Date().toISOString().slice(0, 10)} (one-time pass, robots.txt kept).\n` +
    `// Each line: college id, hiring system, job page, and for Workday "host|tenant|site" or Oracle "host|site".\n` +
    `// ${records.length} of ${dir.colleges.length} colleges have a job page; by system: ${JSON.stringify(tally)}\n` +
    `export const COLLEGE_CAREERS_TSV = ${JSON.stringify(records.map(line).join('\n'))};\n`
);
console.log(`done: ${records.length} job pages; ${JSON.stringify(tally)}; written ${outFile}`);
