import type { InstitutionType } from './interviewCoach.js';
import { commuteMinutes, distanceKm } from './income.js';

/**
 * The US college directory (ADR 0002, Phase 5B): every active degree-granting college and
 * university in the 50 states, DC and the US territories (4,059 from IPEDS, public domain), with
 * community college district offices and web domains from the Hipo list (MIT), bundled and loaded
 * on first use. It finds the institution behind a posting (by name, short name such as "CSU Chico"
 * or "UC Davis", alias, district or the posting's web address), its kind (community college,
 * teaching college or university, research university), its coordinates for distance from home,
 * and colleges by name for browsing their own job pages.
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
  /** The community college district the college belongs to, when IPEDS names one. */
  district?: string;
  /** The row is a district office ("Los Rios Community College District Office"). */
  districtOffice?: boolean;
}

const KIND: Record<string, InstitutionType> = { c: 'community_college', t: 'teaching_college', r: 'research_university' };
const CONTROL: Record<string, College['control']> = { '1': 'public', '2': 'private_nonprofit', '3': 'for_profit' };

/** "University of California, Los Angeles" and "University of California-Los Angeles" read the same. */
export function normCollegeName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[.,:;'’()/\\–—-]+/g, ' ')
    .replace(/^\s*the\s+/, '')
    .replace(/\bccd\b/g, 'community college district')
    .replace(/\bcc\b(?=\s*$)/, 'community college')
    .replace(/\s+(?:main campus|campus|district office|office)$/, (m) => (/district/.test(m) ? ' district' : ''))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Other ways the same institution is written: "CSU Chico" = "California State University-Chico". */
export function nameVariants(name: string): string[] {
  const base = name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const out = new Set([name, base]);
  const csu = /^(?:CSU|Cal State|CSU,)\s+(.+)$/i.exec(base);
  if (csu) {
    const x = csu[1].trim();
    for (const v of [`California State University ${x}`, `${x} State University`, `California State Polytechnic University ${x}`, `Cal Poly ${x}`, `Cal State ${x}`]) out.add(v);
  }
  // "CSU Cal Poly - San Luis Obispo Campus", "Cal Poly Pomona": the two polytechnics' official names.
  const poly = /^(?:CSU\s+)?Cal\s*Poly\b[\s,–—-]*(.*?)(?:\s+campus)?$/i.exec(base);
  if (poly && poly[1]) for (const v of [`California Polytechnic State University ${poly[1]}`, `California State Polytechnic University ${poly[1]}`]) out.add(v);
  const uc = /^UC\s+(.+)$/i.exec(base);
  if (uc) out.add(`University of California ${uc[1].trim()}`);
  const suny = /^SUNY\s+(.+)$/i.exec(base);
  if (suny) for (const v of [`SUNY at ${suny[1]}`, `State University of New York at ${suny[1]}`, `SUNY ${suny[1]}`]) out.add(v);
  // "Austin Community College" is listed as "Austin Community College District", and the reverse.
  if (/\bcommunity college$/i.test(base)) out.add(`${base} District`);
  const district = /^(.+?\bcollege)\s+district$/i.exec(base);
  if (district) out.add(district[1]);
  return [...out];
}

const STATE_NAMES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC',
  florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME',
  maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV',
  'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK',
  oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT',
  virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY', 'puerto rico': 'PR', guam: 'GU', 'virgin islands': 'VI',
  'u.s. virgin islands': 'VI', 'american samoa': 'AS', 'northern mariana islands': 'MP',
};
const STATE_CODES = new Set([...Object.values(STATE_NAMES), 'FM', 'MH', 'PW']);

/** The US state a location names ("Pasadena, CA", "Austin, Texas, United States" -> code). */
export function usStateOf(location?: string | null): string | null {
  if (!location) return null;
  for (const part of location.split(/[,|]/).map((p) => p.trim())) {
    const upper = part.replace(/\s+\d{5}(?:-\d{4})?$/, '').toUpperCase();
    if (STATE_CODES.has(upper)) return upper;
    const code = STATE_NAMES[part.replace(/\s*\(us\)\s*$/i, '').toLowerCase()];
    if (code) return code;
  }
  const m = /\b([A-Z]{2})\s+\d{5}\b/.exec(location);
  return m && STATE_CODES.has(m[1]) ? m[1] : null;
}

/** The city of a location ("El Cajon, California" -> "el cajon"), lower case. */
function cityOf(location?: string | null): string | null {
  const first = location?.split(',')[0]?.trim();
  if (!first || STATE_CODES.has(first.toUpperCase()) || STATE_NAMES[first.toLowerCase()] || /\b(?:remote|online|united states|usa)\b/i.test(first)) return null;
  return first.toLowerCase();
}

export interface HomePlace {
  lat: number;
  lon: number;
  /** What the place was found from ("ZIP 91106" or "near ZIP 917xx"). */
  label: string;
  exact: boolean;
}

/** The visible kind of an employer: what the job list's tag says. */
export type InstitutionTag = 'community_college' | 'college' | 'university' | 'research_university' | 'institute';

/**
 * The tag for an employer: from the directory when it knows the institution, else from its name
 * ("... Community College District" is a community college, "... Institute of Technology" an institute).
 */
export function institutionTag(company: string, college?: College | null): InstitutionTag {
  if (college?.kind === 'community_college') return 'community_college';
  const name = college?.name ?? company;
  if (/\b(?:community college|junior college|technical college|college district|city college|cc district)\b/i.test(name) || /\bccd\b/i.test(company)) return 'community_college';
  if (college?.kind === 'research_university') return 'research_university';
  if (/\binstitute\b/i.test(name)) return 'institute';
  if (/\buniversity\b|^(?:UC|CSU|SUNY|CUNY)\b/i.test(name)) return 'university';
  return 'college';
}

export class CollegeDirectory {
  readonly colleges: College[];
  private readonly byName = new Map<string, College[]>();
  private readonly byDomain = new Map<string, College>();
  private readonly byZip = new Map<string, College[]>();
  private readonly byDistrict = new Map<string, College[]>();
  private readonly byCity = new Map<string, College[]>();

  constructor(colleges: College[]) {
    this.colleges = colleges;
    const add = <K, V>(map: Map<K, V[]>, key: K, v: V) => map.set(key, [...(map.get(key) ?? []), v]);
    for (const c of colleges) {
      const names = new Set([normCollegeName(c.name), ...c.aliases.map(normCollegeName)].filter((n) => n.length >= 3));
      for (const n of names) add(this.byName, n, c);
      for (const d of c.domains) if (!this.byDomain.has(d)) this.byDomain.set(d, c);
      add(this.byZip, c.zip, c);
      add(this.byCity, `${c.city.toLowerCase()}|${c.state}`, c);
      if (c.district) add(this.byDistrict, normCollegeName(c.district), c);
      if (c.districtOffice) add(this.byDistrict, normCollegeName(c.name), c);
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
        district: f[11] || undefined,
        districtOffice: f[12] === 'd' || undefined,
      });
    }
    return new CollegeDirectory(colleges);
  }

  private lookup(name: string): College[] | undefined {
    for (const v of nameVariants(name)) {
      const hit = this.byName.get(normCollegeName(v));
      if (hit) return hit;
    }
    return undefined;
  }

  /** The one institution a name (or short name, alias) means, using the state when several share it. */
  find(name: string, state?: string | null): College | undefined {
    let list = this.lookup(name);
    // "Biology Department, Example College" or "Example College - Faculty Pool": the institution part.
    if (!list) {
      for (const part of name.split(/\s+[-–—|]\s+|,\s+/)) {
        const hit = this.lookup(part);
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

  /** The colleges of a community college district ("Los Angeles Community College District"). */
  districtColleges(name: string): College[] {
    for (const v of nameVariants(name)) {
      const hit = this.byDistrict.get(normCollegeName(v));
      if (hit) return hit;
    }
    return [];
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

  /**
   * The institution behind a posting: its employer name or short name, a district's college in
   * the posting's city (or the district office), then its web addresses.
   */
  forJob(job: { company: string; location?: string | null; urls?: Array<string | null | undefined> }): College | undefined {
    const state = usStateOf(job.location);
    const city = cityOf(job.location);
    // A district's posting is at its college in the posting's city when there is one.
    const members = this.districtColleges(job.company);
    const inCity = city ? members.find((c) => c.city.toLowerCase() === city && !c.districtOffice) : undefined;
    if (inCity) return inCity;
    // "Miami University" in Oxford is "Miami University-Oxford".
    const byName = this.find(job.company, state) ?? (city ? this.find(`${job.company} ${city}`, state) : undefined);
    if (byName) return byName;
    if (members.length) return members.find((c) => c.districtOffice) || members[0];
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

  /** Where a location is, from the colleges in its city ("El Cajon, CA"), when the institution is unknown. */
  placeOf(location?: string | null): { lat: number; lon: number } | null {
    const average = (list: College[]) => ({ lat: list.reduce((s, c) => s + c.lat, 0) / list.length, lon: list.reduce((s, c) => s + c.lon, 0) / list.length });
    const loc = (location ?? '').trim();
    // A posting placed by its ZIP code alone ("92020").
    const zip = /^(\d{5})(?:-\d{4})?$/.exec(loc);
    if (zip) {
      const home = this.homeFromZip(zip[1]);
      return home ? { lat: home.lat, lon: home.lon } : null;
    }
    const city = cityOf(loc);
    if (!city) return null;
    const state = usStateOf(loc);
    if (state) {
      const list = this.byCity.get(`${city}|${state}`);
      return list?.length ? average(list) : null;
    }
    // A city alone ("Bakersfield"): placed when its colleges are all in one state.
    const list = this.colleges.filter((c) => c.city.toLowerCase() === city);
    return list.length && list.every((c) => c.state === list[0].state) ? average(list) : null;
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

/** The bundled directory, read once (about 460 KB) on first use. */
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
