import type { InstitutionType } from './interviewCoach.js';
import { commuteMinutes, distanceKm } from './income.js';

/**
 * The US college directory (ADR 0002, Phase 5B): 3,969 degree-granting colleges and
 * universities from IPEDS (public domain) with web domains from the Hipo list (MIT), bundled
 * and loaded on first use. It finds the institution behind a posting (by name, alias or the
 * posting's web address), its kind (community college, teaching college or university,
 * research university), its coordinates for distance from home, and colleges by name for
 * browsing their own job pages.
 */

export interface College {
  id: string;
  name: string;
  aliases: string[];
  city: string;
  state: string;
  zip: string;
  lat: number;
  lon: number;
  control: 'public' | 'private_nonprofit' | 'for_profit';
  kind: InstitutionType;
  domains: string[];
}

const KIND: Record<string, InstitutionType> = { c: 'community_college', t: 'teaching_college', r: 'research_university' };
const CONTROL: Record<string, College['control']> = { '1': 'public', '2': 'private_nonprofit', '3': 'for_profit' };

/** "University of California, Los Angeles" and "University of California-Los Angeles" read the same. */
export function normCollegeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[.,:;'’()/\\–—-]+/g, ' ')
    .replace(/^\s*the\s+/, '')
    .replace(/\s+(?:main campus|campus)$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const STATE_NAMES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC',
  florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME',
  maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV',
  'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK',
  oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT',
  virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
};
const STATE_CODES = new Set(Object.values(STATE_NAMES));

/** The US state a location names ("Pasadena, CA", "Austin, Texas, United States" -> code). */
export function usStateOf(location?: string | null): string | null {
  if (!location) return null;
  for (const part of location.split(/[,|]/).map((p) => p.trim())) {
    const upper = part.toUpperCase();
    if (STATE_CODES.has(upper)) return upper;
    const code = STATE_NAMES[part.toLowerCase()];
    if (code) return code;
  }
  const m = /\b([A-Z]{2})\s+\d{5}\b/.exec(location);
  return m && STATE_CODES.has(m[1]) ? m[1] : null;
}

export interface HomePlace {
  lat: number;
  lon: number;
  /** What the place was found from ("ZIP 91106" or "near ZIP 917xx"). */
  label: string;
  exact: boolean;
}

export class CollegeDirectory {
  readonly colleges: College[];
  private readonly byName = new Map<string, College[]>();
  private readonly byDomain = new Map<string, College>();
  private readonly byZip = new Map<string, College[]>();

  constructor(colleges: College[]) {
    this.colleges = colleges;
    const add = <K, V>(map: Map<K, V[]>, key: K, v: V) => map.set(key, [...(map.get(key) ?? []), v]);
    for (const c of colleges) {
      const names = new Set([normCollegeName(c.name), ...c.aliases.map(normCollegeName)].filter((n) => n.length >= 3));
      for (const n of names) add(this.byName, n, c);
      for (const d of c.domains) if (!this.byDomain.has(d)) this.byDomain.set(d, c);
      add(this.byZip, c.zip, c);
    }
  }

  static fromTsv(tsv: string): CollegeDirectory {
    const colleges: College[] = [];
    for (const line of tsv.split('\n')) {
      const f = line.split('\t');
      if (f.length < 11) continue;
      colleges.push({
        id: f[0],
        name: f[1],
        // "Jeff State | JSCC", "UA Fort Smith; UAFS", "LBW Community College, LBWCC", "Hawaii CC / HawCC"
        aliases: f[2] ? f[2].split(/\s*[|;]\s*|,\s+|\s+\/\s+/).map((a) => a.trim()).filter(Boolean) : [],
        city: f[3],
        state: f[4],
        zip: f[5],
        lat: Number(f[6]),
        lon: Number(f[7]),
        control: CONTROL[f[8]] ?? 'public',
        kind: KIND[f[9]] ?? 'teaching_college',
        domains: f[10] ? f[10].split(',').filter(Boolean) : [],
      });
    }
    return new CollegeDirectory(colleges);
  }

  /** The one institution a name (or alias) means, using the state when several share the name. */
  find(name: string, state?: string | null): College | undefined {
    const key = normCollegeName(name);
    let list = this.byName.get(key);
    // "Biology Department, Example College" or "Example College - Faculty Pool": the institution part.
    if (!list) {
      for (const part of name.split(/\s+[-–—|]\s+|,\s+/)) {
        const hit = this.byName.get(normCollegeName(part));
        if (hit) {
          list = hit;
          break;
        }
      }
    }
    if (!list?.length) return undefined;
    const unique = [...new Set(list)];
    if (unique.length === 1) return unique[0];
    if (state) {
      const inState = unique.filter((c) => c.state === state);
      if (inState.length === 1) return inState[0];
    }
    return undefined;
  }

  /** The institution whose web domain a host belongs to ("jobs.pasadena.edu" -> Pasadena City College). */
  fromHost(host: string): College | undefined {
    const labels = host.toLowerCase().replace(/^www\d?\./, '').split('.');
    for (let i = 0; i <= labels.length - 2; i++) {
      const hit = this.byDomain.get(labels.slice(i).join('.'));
      if (hit) return hit;
    }
    return undefined;
  }

  /** The institution behind a posting: its employer name, then its web addresses. */
  forJob(job: { company: string; location?: string | null; urls?: Array<string | null | undefined> }): College | undefined {
    const byName = this.find(job.company, usStateOf(job.location));
    if (byName) return byName;
    for (const url of job.urls ?? []) {
      if (!url) continue;
      try {
        const hit = this.fromHost(new URL(url).hostname);
        if (hit) return hit;
      } catch {
        // not a web address
      }
    }
    return undefined;
  }

  /** Where home is from a US ZIP code: colleges in that ZIP, or the colleges of its 3-digit area. */
  homeFromZip(zip: string): HomePlace | null {
    const z = zip.trim().slice(0, 5);
    if (!/^\d{5}$/.test(z)) return null;
    const average = (list: College[]) => ({ lat: list.reduce((s, c) => s + c.lat, 0) / list.length, lon: list.reduce((s, c) => s + c.lon, 0) / list.length });
    const exact = this.byZip.get(z);
    if (exact?.length) return { ...average(exact), label: `ZIP ${z}`, exact: true };
    const area = this.colleges.filter((c) => c.zip.startsWith(z.slice(0, 3)));
    if (area.length) return { ...average(area), label: `ZIP ${z.slice(0, 3)}xx`, exact: false };
    return null;
  }

  /** Colleges whose name, alias or city holds every word of the query (best first). */
  search(query: string, limit = 10): College[] {
    const words = normCollegeName(query).split(' ').filter(Boolean);
    if (!words.length) return [];
    const scored: Array<{ c: College; score: number }> = [];
    for (const c of this.colleges) {
      const hay = `${normCollegeName(c.name)} ${c.aliases.map(normCollegeName).join(' ')} ${c.city.toLowerCase()} ${c.state.toLowerCase()}`;
      if (!words.every((w) => hay.includes(w))) continue;
      const name = normCollegeName(c.name);
      scored.push({ c, score: (name.startsWith(words.join(' ')) ? 2 : 0) + (c.aliases.some((a) => normCollegeName(a) === words.join(' ')) ? 3 : 0) - name.length / 200 });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.c);
  }
}

let loading: Promise<CollegeDirectory> | null = null;

/** The bundled directory, read once (about 430 KB) on first use. */
export function loadCollegeDirectory(): Promise<CollegeDirectory> {
  loading ??= import('./collegeData.js').then((m) => CollegeDirectory.fromTsv(m.COLLEGE_TSV));
  return loading;
}

const KM_PER_MILE = 1.609344;

/** Straight-line miles from home and the drive in minutes at the user's usual speed (mph). */
export function distanceFromHome(home: { lat: number; lon: number }, college: { lat: number; lon: number }, speedMph = 35): { miles: number; minutes: number } {
  const km = distanceKm(home, college);
  return { miles: Math.round((km / KM_PER_MILE) * 10) / 10, minutes: commuteMinutes(km, speedMph * KM_PER_MILE) };
}
