/**
 * Each US college's own job page and the hiring system behind it, from the one-time pass over
 * the colleges' websites (scripts/build-college-careers.mts, owner-approved 2026-12-05; robots.txt
 * kept). The app reads the systems that allow it (Workday, Oracle) and links the person to every
 * other college's job page, to open it themselves.
 */

export interface CollegeCareerPage {
  collegeId: string;
  /** The job page to open. */
  url: string;
  /** workday, oracle, peopleadmin, neogov, icims, …, or "own" (the college's own pages). */
  system: string;
  workday?: { host: string; tenant: string; site: string };
  oracle?: { host: string; site: string };
}

/** Hiring systems the app reads itself; the person opens the others. */
export const READABLE_CAREER_SYSTEMS = new Set(['workday', 'oracle']);

export class CollegeCareers {
  readonly pages: CollegeCareerPage[];
  private readonly byCollege = new Map<string, CollegeCareerPage>();

  constructor(pages: CollegeCareerPage[]) {
    this.pages = pages;
    for (const p of pages) this.byCollege.set(p.collegeId, p);
  }

  static fromTsv(tsv: string): CollegeCareers {
    const pages: CollegeCareerPage[] = [];
    for (const line of tsv.split('\n')) {
      const [collegeId, system, url, extra] = line.split('\t');
      if (!collegeId || !url || !/^https?:\/\//.test(url)) continue;
      const page: CollegeCareerPage = { collegeId, system: system || 'own', url };
      const parts = (extra ?? '').split('|');
      if (system === 'workday' && parts.length === 3) page.workday = { host: parts[0], tenant: parts[1], site: parts[2] };
      if (system === 'oracle' && parts.length === 2) page.oracle = { host: parts[0], site: parts[1] };
      pages.push(page);
    }
    return new CollegeCareers(pages);
  }

  forCollege(id: string): CollegeCareerPage | undefined {
    return this.byCollege.get(id);
  }

  /** Workday career sites, one per tenant and site (several colleges can share one). */
  workdaySites(): Array<CollegeCareerPage & { workday: NonNullable<CollegeCareerPage['workday']> }> {
    const seen = new Set<string>();
    return this.pages.filter((p): p is CollegeCareerPage & { workday: NonNullable<CollegeCareerPage['workday']> } => {
      if (!p.workday) return false;
      const key = `${p.workday.tenant}/${p.workday.site}`.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /** Oracle Recruiting career sites, one per host and site. */
  oracleSites(): Array<CollegeCareerPage & { oracle: NonNullable<CollegeCareerPage['oracle']> }> {
    const seen = new Set<string>();
    return this.pages.filter((p): p is CollegeCareerPage & { oracle: NonNullable<CollegeCareerPage['oracle']> } => {
      if (!p.oracle) return false;
      const key = `${p.oracle.host}/${p.oracle.site}`.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
}

let loading: Promise<CollegeCareers> | null = null;

/** The job pages from the pass, read once on first use. */
export function loadCollegeCareers(): Promise<CollegeCareers> {
  loading ??= import('./collegeCareerData.js').then((m) => CollegeCareers.fromTsv(m.COLLEGE_CAREERS_TSV));
  return loading;
}

/** For tests: use these job pages instead of the pass's (null: back to the pass's). */
export function setCollegeCareersForTests(careers: CollegeCareers | null): void {
  loading = careers ? Promise.resolve(careers) : null;
}
