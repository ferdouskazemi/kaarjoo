import { classifyAcademicRole, DISCIPLINES, disciplinesInText, hasTerm, loadCollegeDirectory, type CollegeDirectory, type SearchQuery } from '@kaarjoo/shared';

/**
 * Shared filters for the academic job boards (ADR 0002): a posting is kept when it is a college
 * or university teaching or research role and names one of the disciplines the search is for
 * (the academic search plan puts subjects such as "Microbiology Instructor" in the query titles).
 */

/** The discipline ids the query asks for (empty: any discipline). */
export function targetDisciplineIds(query: SearchQuery): Set<string> {
  const ids = new Set<string>();
  for (const t of [...(query.titles ?? []), ...(query.keywords ?? [])]) for (const hit of disciplinesInText(t)) ids.add(hit.discipline.id);
  return ids;
}

/**
 * The disciplines a text names, without those whose words sit inside a longer match
 * ("Art History" names Art, not History).
 */
function namedDisciplines(text: string): string[] {
  if (!text.trim()) return [];
  const present: Array<{ id: string; term: string }> = [];
  for (const d of DISCIPLINES) {
    for (const term of new Set([...d.terms, ...d.specialties.flatMap((s) => s.terms)])) if (hasTerm(text, term)) present.push({ id: d.id, term });
  }
  const kept = present.filter((p) => !present.some((o) => o.id !== p.id && o.term.length > p.term.length && hasTerm(o.term, p.term)));
  return [...new Set(kept.map((p) => p.id))];
}

/**
 * Whether a posting is an academic role in one of the target disciplines. The title decides when it
 * names a subject, then the board's own subject field, and the ad's text only when neither names
 * one (live test 2026-12-03: matching on the text alone let "Higher Education Administration"
 * and "Instructor of Mathematics" into a biology search).
 */
export function matchesAcademicTarget(targets: Set<string>, title: string, text: string, employer: string, extraSubjects = ''): boolean {
  if (!classifyAcademicRole(title, text, employer).isAcademic) return false;
  if (targets.size === 0) return true;
  for (const source of [title, extraSubjects, text.slice(0, 600)]) {
    const named = namedDisciplines(source);
    if (named.length > 0) return named.some((id) => targets.has(id));
  }
  return false;
}

/** A place outside the US ("Benguerir, Morocco (MA)", "Beijing, CN"). */
const OTHER_COUNTRIES =
  /\b(canada|mexico|united kingdom|england|scotland|ireland|germany|france|netherlands|belgium|switzerland|austria|italy|spain|portugal|sweden|norway|denmark|finland|poland|israel|turkey|egypt|morocco|south africa|nigeria|kenya|saudi arabia|united arab emirates|qatar|kuwait|bahrain|oman|india|pakistan|china|hong kong|taiwan|japan|korea|singapore|malaysia|indonesia|philippines|thailand|vietnam|australia|new zealand|brazil|argentina|chile|colombia|peru)\b/i;

export function isOutsideUs(place: string | undefined): boolean {
  if (!place) return false;
  if (/\(US\)|\bUSA?\b|United States/i.test(place)) return false;
  if (OTHER_COUNTRIES.test(place) && usStatesIn(place).length === 0) return true;
  return /\(([A-Z]{2})\)\s*$/.test(place) || /,\s*(?!US\b)[A-Z]{2}\s*$/.test(place) && usStatesIn(place).length === 0;
}

/** The full name of the first US state the search asks for ("CA" -> "California"). */
export function firstWantedStateName(query: SearchQuery): string | undefined {
  const abbr = (query.locations ?? []).flatMap(usStatesIn)[0];
  return abbr ? US_STATES.find(([a]) => a === abbr)?.[1] : undefined;
}

/** Subject words to search keyword boards with ("microbiology", "biology"), most specific first. */
export function academicSearchWords(query: SearchQuery, max = 3): string[] {
  const out: string[] = [];
  for (const k of query.keywords ?? []) if (k.trim() && !out.includes(k.trim().toLowerCase())) out.push(k.trim().toLowerCase());
  for (const t of query.titles ?? []) {
    const hit = disciplinesInText(t)[0];
    const word = hit?.term?.toLowerCase();
    if (word && !out.includes(word)) out.push(word);
  }
  return out.slice(0, max);
}

const US_STATES: Array<[string, string]> = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'],
  ['DE', 'Delaware'], ['DC', 'District of Columbia'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'],
  ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'], ['MD', 'Maryland'],
  ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'],
  ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'],
  ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'],
  ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'],
  ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
];

/** The US states a place names ("Los Angeles, CA" -> CA, "Florida (US)" -> FL). */
export function usStatesIn(place: string): string[] {
  const out = new Set<string>();
  for (const [abbr, name] of US_STATES) {
    if (new RegExp(`\\b${name}\\b`, 'i').test(place) || new RegExp(`(?:,|^)\\s*${abbr}\\b`).test(place)) out.add(abbr);
  }
  return [...out];
}

/**
 * Whether a posting's place fits the search: a search for places in the US keeps postings in the
 * same states (and online ones); a search with no US place keeps every posting, since academic
 * postings are filtered by subject, not by the applicant's current city.
 */
export function usLocationOk(query: SearchQuery, place: string | undefined, text = '', employer?: string, directory?: CollegeDirectory | null): boolean {
  const wanted = (query.locations ?? []).flatMap(usStatesIn);
  if (wanted.length === 0) return true;
  if (/\b(online|remote|distance education)\b/i.test(`${place ?? ''} ${text.slice(0, 400)}`)) return true;
  if (isOutsideUs(place)) return false;
  const have = usStatesIn(place ?? '');
  if (have.length > 0) return have.some((s) => wanted.includes(s));
  // A city alone ("Gainesville"): the college directory places the employer when it knows it
  // (ADR 0002, Phase 5B); otherwise it is kept, since the board was already asked for the state.
  // forJob also reads "Miami University" in Oxford as "Miami University-Oxford" and a district's colleges.
  const college = employer && directory ? directory.forJob({ company: employer, location: place }) : undefined;
  return college ? wanted.includes(college.state) : true;
}

/** The college directory when a search asks for US states (to place city-only postings), else null. */
export async function directoryForSearch(query: SearchQuery): Promise<CollegeDirectory | null> {
  if (!(query.locations ?? []).some((l) => usStatesIn(l).length > 0)) return null;
  return loadCollegeDirectory().catch(() => null);
}

/** A link without tracking parameters, for de-duplication. */
export function withoutTracking(url: string): string {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|trackid$|track_id$)/i.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return url;
  }
}

/** Results of a large daily feed kept for a few hours, so each search does not download it again. */
export class FeedCache<T> {
  private entries = new Map<string, { at: number; value: T }>();
  constructor(private readonly ttlMs: number) {}
  get(key: string): T | undefined {
    const e = this.entries.get(key);
    return e && Date.now() - e.at < this.ttlMs ? e.value : undefined;
  }
  set(key: string, value: T): void {
    this.entries.set(key, { at: Date.now(), value });
  }
}
