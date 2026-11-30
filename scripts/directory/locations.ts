/**
 * Location helpers for the directory builder: decide from a posting's location text (and the
 * country field some ATS APIs return) whether the job is in the United States.
 */

const US_COUNTRY_VALUES = new Set(['us', 'usa', 'united states', 'united states of america', 'u.s.', 'u.s.a.']);

const US_STATES = [
  'Alabama',
  'Alaska',
  'Arizona',
  'Arkansas',
  'California',
  'Colorado',
  'Connecticut',
  'Delaware',
  'Florida',
  'Georgia',
  'Hawaii',
  'Idaho',
  'Illinois',
  'Indiana',
  'Iowa',
  'Kansas',
  'Kentucky',
  'Louisiana',
  'Maine',
  'Maryland',
  'Massachusetts',
  'Michigan',
  'Minnesota',
  'Mississippi',
  'Missouri',
  'Montana',
  'Nebraska',
  'Nevada',
  'New Hampshire',
  'New Jersey',
  'New Mexico',
  'New York',
  'North Carolina',
  'North Dakota',
  'Ohio',
  'Oklahoma',
  'Oregon',
  'Pennsylvania',
  'Rhode Island',
  'South Carolina',
  'South Dakota',
  'Tennessee',
  'Texas',
  'Utah',
  'Vermont',
  'Virginia',
  'Washington',
  'West Virginia',
  'Wisconsin',
  'Wyoming',
  'District of Columbia',
];
const STATE_CODES =
  'AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC';
const US_CITIES = [
  'San Francisco',
  'SF Bay Area',
  'Bay Area',
  'New York City',
  'NYC',
  'Brooklyn',
  'Manhattan',
  'Seattle',
  'Austin',
  'Boston',
  'Chicago',
  'Los Angeles',
  'Denver',
  'Boulder',
  'Atlanta',
  'Miami',
  'Washington, D.C.',
  'Washington DC',
  'Palo Alto',
  'Mountain View',
  'Menlo Park',
  'San Jose',
  'Sunnyvale',
  'Santa Clara',
  'Redwood City',
  'San Mateo',
  'Oakland',
  'Berkeley',
  'Portland',
  'San Diego',
  'Irvine',
  'Santa Monica',
  'Philadelphia',
  'Pittsburgh',
  'Dallas',
  'Houston',
  'Salt Lake City',
  'Lehi',
  'Phoenix',
  'Scottsdale',
  'Minneapolis',
  'Detroit',
  'Raleigh',
  'Durham',
  'Nashville',
  'Columbus',
  'Kirkland',
  'Bellevue',
  'Redmond',
  'Arlington',
  'Reston',
  'McLean',
  'Baltimore',
  'St. Louis',
  'Kansas City',
  'Charlotte',
  'Tampa',
  'Orlando',
  'Las Vegas',
  'Sacramento',
  'Jersey City',
  'Hoboken',
];

const STATE_NAME_RX = new RegExp(`\\b(${US_STATES.join('|')})\\b`, 'i');
const STATE_CODE_RX = new RegExp(`(?:,|\\s-)\\s*(${STATE_CODES})\\b(?![a-z])`);
const CITY_RX = new RegExp(`\\b(${US_CITIES.map((c) => c.replace(/[.]/g, '\\.')).join('|')})\\b`, 'i');
const US_TEXT_RX = /\b(united states|usa|u\.s\.a?\.?|americas?\s*-\s*us)\b/i;
const US_TOKEN_RX = /(^|[\s(,/-])US([\s),/-]|$)/;
const CANADA_CITY_RX = /\b(toronto|vancouver|montr[eé]al|ottawa|calgary|edmonton|waterloo|winnipeg|qu[eé]bec)\b/i;

const NON_US: [string, RegExp][] = [
  ['GB', /\b(united kingdom|uk|england|scotland|wales|london|manchester|edinburgh|bristol|cambridge, uk)\b/i],
  ['CA', /\b(canada|toronto|vancouver|montr[eé]al|ottawa|calgary|edmonton|waterloo)\b/i],
  ['IE', /\b(ireland|dublin|cork)\b/i],
  ['DE', /\b(germany|deutschland|berlin|munich|m[üu]nchen|hamburg|frankfurt|cologne)\b/i],
  ['FR', /\b(france|paris|lyon)\b/i],
  ['NL', /\b(netherlands|amsterdam|rotterdam|utrecht)\b/i],
  ['ES', /\b(spain|madrid|barcelona)\b/i],
  ['PT', /\b(portugal|lisbon|porto)\b/i],
  ['PL', /\b(poland|warsaw|krak[oó]w|wroc[lł]aw)\b/i],
  ['SE', /\b(sweden|stockholm)\b/i],
  ['CH', /\b(switzerland|zurich|z[üu]rich|geneva)\b/i],
  ['IL', /\b(israel|tel aviv|herzliya|jerusalem)\b/i],
  ['IN', /\b(india|bangalore|bengaluru|hyderabad|pune|mumbai|delhi|gurgaon|gurugram|chennai|noida)\b/i],
  ['SG', /\b(singapore)\b/i],
  ['AU', /\b(australia|sydney|melbourne|brisbane)\b/i],
  ['JP', /\b(japan|tokyo)\b/i],
  ['BR', /\b(brazil|brasil|s[aã]o paulo)\b/i],
  ['MX', /\b(mexico city|m[eé]xico|guadalajara)\b/i],
  ['AR', /\b(argentina|buenos aires)\b/i],
  ['CO', /\b(colombia|bogot[aá]|medell[ií]n)\b/i],
  ['PH', /\b(philippines|manila)\b/i],
  ['AE', /\b(united arab emirates|dubai|abu dhabi)\b/i],
  ['RO', /\b(romania|bucharest)\b/i],
  ['UA', /\b(ukraine|kyiv|kiev)\b/i],
  ['EE', /\b(estonia|tallinn)\b/i],
  ['DK', /\b(denmark|copenhagen)\b/i],
  ['NO', /\b(norway|oslo)\b/i],
  ['FI', /\b(finland|helsinki)\b/i],
  ['IT', /\b(italy|milan|rome)\b/i],
  ['KR', /\b(south korea|korea|seoul)\b/i],
  ['CN', /\b(china|shanghai|beijing|shenzhen)\b/i],
  ['HK', /\b(hong kong)\b/i],
  ['TW', /\b(taiwan|taipei)\b/i],
];

export function isUsLocation(text: string, country?: string): boolean {
  if (country) {
    const c = country.trim().toLowerCase();
    if (US_COUNTRY_VALUES.has(c)) return true;
    if (c.length > 0 && !US_COUNTRY_VALUES.has(c) && !/,|;/.test(c)) {
      // An explicit non-US country field wins unless the text names a US place too.
      if (!US_TEXT_RX.test(text) && !CITY_RX.test(text)) return false;
    }
  }
  if (!text) return false;
  // "New York, NY; London, UK": any one US place makes it a US posting.
  const parts = text.split(/\s*(?:;|\||\s\/\s|\bor\b)\s*/).filter(Boolean);
  if (parts.length > 1) return parts.some((part) => isUsPlace(part));
  return isUsPlace(text);
}

function isUsPlace(text: string): boolean {
  if (US_TEXT_RX.test(text) || US_TOKEN_RX.test(text) || CITY_RX.test(text)) return true;
  if (STATE_NAME_RX.test(text) && !/\bnew south wales\b|\bwestern australia\b/i.test(text)) {
    // "Washington" and "Georgia" also name a city and a country; require no other country marker.
    return !NON_US.some(([, rx]) => rx.test(text));
  }
  if (STATE_CODE_RX.test(text)) return !CANADA_CITY_RX.test(text);
  return false;
}

export function nonUsCountry(text: string, country?: string): string | null {
  if (country && country.trim().length === 2 && country.trim().toUpperCase() !== 'US') return country.trim().toUpperCase();
  for (const [code, rx] of NON_US) if (rx.test(text) || (country && rx.test(country))) return code;
  return null;
}

export function isRemoteLocation(text: string): boolean {
  return /\b(remote|anywhere|distributed|work from home|wfh)\b/i.test(text);
}
