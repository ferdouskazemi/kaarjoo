/**
 * Deterministic simulated "job web" for the discovery eval.
 *
 * Every posting is synthetic. Company names are used only as fixture labels so the
 * adapters see realistic board slugs; no real job data is reproduced.
 */

export type FixtureAts =
  | 'greenhouse'
  | 'lever'
  | 'ashby'
  | 'workable'
  | 'smartrecruiters'
  | 'weworkremotely'
  | 'reliefweb'
  | 'unjobs'
  | 'acbar'
  | 'jobsaf'
  | 'himalayas'
  | 'remoteok'
  | 'workingnomads';

export type FixtureFamily =
  | 'frontend'
  | 'backend'
  | 'ml'
  | 'data'
  | 'devops'
  | 'design'
  | 'product'
  | 'finance'
  | 'health'
  | 'ngo'
  | 'me'
  | 'admin'
  | 'sales';

export type WwrCategory =
  | 'programming'
  | 'full-stack-programming'
  | 'front-end-programming'
  | 'back-end-programming'
  | 'devops-sysadmin'
  | 'design'
  | 'product'
  | 'sales-and-marketing'
  | 'management-and-finance'
  | 'customer-support';

export interface FixturePosting {
  /** Stable numeric-ish id unique across the whole web. */
  id: string;
  numericId: number;
  ats: FixtureAts;
  /** Board slug for company ATS boards; aggregator name otherwise. */
  boardSlug: string;
  company: string;
  title: string;
  family: FixtureFamily;
  city: string;
  country: string;
  remote: boolean;
  wwrCategory?: WwrCategory;
  /** Himalayas only: countries the remote role is restricted to (empty = worldwide). */
  locationRestrictions?: string[];
  descriptionHtml: string;
  /** Marks deliberately misleading postings that specific profiles must never receive. */
  trap?: 'go-chicago-google' | 'ngo-data-scientist' | 'off-family-noise';
}

interface FamilyTemplate {
  titles: string[];
  skills: string[];
  duties: string[];
  wwr: WwrCategory;
}

const FAMILIES: Record<FixtureFamily, FamilyTemplate> = {
  frontend: {
    titles: [
      'Senior Frontend Engineer',
      'Frontend Engineer',
      'Frontend Developer (React)',
      'Staff Frontend Engineer, Design Systems',
      'Frontend Engineer, Angular',
      'Vue.js Frontend Developer',
      'UI Engineer',
    ],
    skills: ['React', 'TypeScript', 'JavaScript', 'CSS', 'Next.js', 'Angular', 'Vue.js', 'RxJS', 'Redux', 'Jest', 'Playwright', 'Web accessibility'],
    duties: [
      'build fast, accessible interfaces used by millions of customers',
      'own our component library and front-end performance budget',
      'ship product features end to end with designers and backend engineers',
    ],
    wwr: 'front-end-programming',
  },
  backend: {
    titles: [
      'Senior Backend Engineer',
      'Backend Engineer (Go)',
      'Backend Developer, Node.js',
      'Staff Backend Engineer, Payments',
      'API Engineer',
      'Distributed Systems Engineer',
    ],
    skills: ['Go', 'Node.js', 'PostgreSQL', 'Kafka', 'Redis', 'gRPC', 'REST APIs', 'Microservices', 'TypeScript', 'Kubernetes'],
    duties: [
      'design reliable services that process millions of requests per day',
      'own the data model and APIs behind our core product',
      'improve latency, observability and resilience of our platform',
    ],
    wwr: 'back-end-programming',
  },
  ml: {
    titles: [
      'Machine Learning Engineer',
      'Senior ML Engineer, NLP',
      'Applied Machine Learning Engineer',
      'AI Engineer, LLM Platform',
    ],
    skills: ['Python', 'PyTorch', 'Hugging Face', 'NLP', 'Transformers', 'RAG', 'MLOps', 'SQL', 'Vector databases'],
    duties: [
      'train, evaluate and ship models into production',
      'build retrieval and ranking systems on top of large language models',
      'own the training and evaluation pipelines for our ML features',
    ],
    wwr: 'programming',
  },
  data: {
    titles: ['Data Scientist', 'Senior Data Analyst', 'Data Engineer'],
    skills: ['Python', 'SQL', 'Statistics', 'dbt', 'Airflow', 'Tableau', 'Pandas'],
    duties: [
      'turn messy data into decisions for leadership',
      'build the pipelines and dashboards our teams rely on',
      'design experiments and measure their impact',
    ],
    wwr: 'programming',
  },
  devops: {
    titles: ['DevOps Engineer', 'Site Reliability Engineer', 'Platform Engineer', 'Cloud Infrastructure Engineer'],
    skills: ['Kubernetes', 'Terraform', 'AWS', 'Docker', 'Linux', 'CI/CD', 'Prometheus', 'Helm'],
    duties: [
      'run our multi-region Kubernetes infrastructure',
      'automate deployments and keep our CI/CD fast and safe',
      'own on-call tooling, alerting and incident response',
    ],
    wwr: 'devops-sysadmin',
  },
  design: {
    titles: ['Product Designer', 'Senior Product Designer', 'UX Designer', 'UI/UX Designer'],
    skills: ['Figma', 'User research', 'Prototyping', 'Design systems', 'Wireframing', 'Usability testing'],
    duties: [
      'design end-to-end product experiences from research to polish',
      'evolve our design system with engineering',
      'run usability studies and turn insights into flows',
    ],
    wwr: 'design',
  },
  product: {
    titles: ['Product Manager', 'Senior Product Manager', 'Product Manager, Payments', 'Technical Product Manager', 'Product Owner'],
    skills: ['Product roadmap', 'User research', 'A/B testing', 'Agile', 'Scrum', 'Jira', 'Stakeholder management', 'Product analytics'],
    duties: [
      'own the roadmap for one of our core product areas',
      'work with design and engineering to discover and deliver what customers need',
      'define success metrics and run experiments',
    ],
    wwr: 'product',
  },
  finance: {
    titles: ['Senior Accountant', 'Accountant', 'Finance Officer', 'Grants Accountant', 'Finance Manager', 'Financial Analyst', 'Payroll Specialist'],
    skills: ['IFRS', 'QuickBooks', 'Microsoft Excel', 'Budgeting', 'Financial reporting', 'Bank reconciliation', 'Audit', 'Accounts payable'],
    duties: [
      'prepare monthly closing, reconciliations and financial statements',
      'manage budgets and donor financial reports',
      'support internal and external audits',
    ],
    wwr: 'management-and-finance',
  },
  health: {
    titles: ['Registered Nurse', 'Senior Nurse, Emergency Department', 'ICU Nurse', 'Community Health Nurse', 'Midwife', 'Medical Doctor', 'Clinical Nurse Supervisor'],
    skills: ['Patient care', 'Triage', 'Vital signs monitoring', 'Medication administration', 'Infection control', 'Wound care', 'BLS', 'EMR'],
    duties: [
      'provide safe, compassionate patient care in a busy ward',
      'triage emergency cases and coordinate with doctors',
      'train junior staff on infection prevention and control',
    ],
    wwr: 'customer-support',
  },
  ngo: {
    titles: ['Programme Officer', 'Senior Programme Officer, Livelihoods', 'Program Coordinator', 'Programme Manager', 'Protection Officer', 'Field Coordinator'],
    skills: ['Project management', 'Donor reporting', 'Proposal writing', 'Grant management', 'Community engagement', 'Needs assessment', 'Logframe', 'KoboToolbox'],
    duties: [
      'manage programme activities with partners and communities',
      'prepare donor reports and new proposals',
      'coordinate field teams and needs assessments',
    ],
    wwr: 'management-and-finance',
  },
  me: {
    titles: ['Monitoring and Evaluation Officer', 'M&E Specialist', 'MEAL Coordinator'],
    skills: ['Monitoring and evaluation', 'KoboToolbox', 'Data collection', 'Logframe', 'SPSS', 'DHIS2', 'MEAL'],
    duties: [
      'design indicators and monitoring plans for programmes',
      'lead data collection and quality checks in the field',
      'write evaluation and learning reports for donors',
    ],
    wwr: 'management-and-finance',
  },
  admin: {
    titles: ['Administrative Assistant', 'Office Manager', 'Executive Assistant', 'Administration Officer'],
    skills: ['Microsoft Office', 'Scheduling', 'Record keeping', 'Procurement', 'Travel coordination'],
    duties: [
      'keep the office running smoothly',
      'coordinate calendars, travel and logistics',
      'maintain records and support procurement',
    ],
    wwr: 'customer-support',
  },
  sales: {
    titles: ['Account Executive', 'Sales Manager', 'Business Development Manager', 'Sales Development Representative'],
    skills: ['CRM', 'Salesforce', 'Pipeline management', 'Negotiation', 'Lead generation'],
    duties: [
      'grow revenue with new customers in your region',
      'run the full sales cycle from prospecting to close',
      'partner with marketing on go-to-market campaigns',
    ],
    wwr: 'sales-and-marketing',
  },
};

interface FixtureBoard {
  ats: FixtureAts;
  slug: string;
  name: string;
  families: FixtureFamily[];
  /** Cycled per posting: [city, country, remote]. */
  locations: Array<[string, string, boolean]>;
  industry: string;
  remotePolicy: 'remote-first' | 'hybrid' | 'on-site';
}

const REMOTE: [string, string, boolean] = ['Remote', '', true];

/** 16 company ATS boards with 20 postings each (320 postings). */
export const FIXTURE_BOARDS: FixtureBoard[] = [
  { ats: 'greenhouse', slug: 'stripe', name: 'Stripe', industry: 'Fintech software', remotePolicy: 'remote-first', families: ['frontend', 'backend', 'ml', 'data', 'devops', 'design', 'product', 'finance', 'sales', 'admin'], locations: [REMOTE, ['San Francisco', 'United States', false], REMOTE, ['Dublin', 'Ireland', false]] },
  { ats: 'greenhouse', slug: 'gitlab', name: 'GitLab', industry: 'Developer software', remotePolicy: 'remote-first', families: ['frontend', 'backend', 'devops', 'design', 'product', 'data', 'sales', 'finance'], locations: [REMOTE] },
  { ats: 'greenhouse', slug: 'datadog', name: 'Datadog', industry: 'Cloud monitoring software', remotePolicy: 'remote-first', families: ['frontend', 'backend', 'devops', 'ml', 'data', 'product', 'sales', 'design'], locations: [REMOTE, ['New York', 'United States', false]] },
  { ats: 'greenhouse', slug: 'automattic', name: 'Automattic', industry: 'Web software', remotePolicy: 'remote-first', families: ['frontend', 'backend', 'design', 'product', 'devops', 'admin', 'finance'], locations: [REMOTE] },
  { ats: 'lever', slug: 'figma', name: 'Figma', industry: 'Design software', remotePolicy: 'remote-first', families: ['frontend', 'backend', 'design', 'product', 'ml', 'sales', 'finance'], locations: [REMOTE, ['San Francisco', 'United States', false]] },
  { ats: 'lever', slug: 'plaid', name: 'Plaid', industry: 'Fintech software', remotePolicy: 'hybrid', families: ['backend', 'frontend', 'data', 'product', 'finance', 'sales', 'devops'], locations: [['San Francisco', 'United States', false], REMOTE, ['New York', 'United States', false]] },
  { ats: 'ashby', slug: 'vercel', name: 'Vercel', industry: 'Developer platform', remotePolicy: 'remote-first', families: ['frontend', 'backend', 'devops', 'design', 'product', 'sales'], locations: [REMOTE] },
  { ats: 'ashby', slug: 'notion', name: 'Notion', industry: 'Productivity software', remotePolicy: 'remote-first', families: ['frontend', 'backend', 'ml', 'design', 'product', 'data', 'finance'], locations: [REMOTE, ['San Francisco', 'United States', false]] },
  { ats: 'ashby', slug: 'openai', name: 'OpenAI', industry: 'AI research software', remotePolicy: 'remote-first', families: ['ml', 'backend', 'frontend', 'data', 'devops', 'product', 'design'], locations: [REMOTE, ['San Francisco', 'United States', false]] },
  { ats: 'ashby', slug: 'linear', name: 'Linear', industry: 'Project management software', remotePolicy: 'remote-first', families: ['frontend', 'backend', 'design', 'product', 'devops', 'sales'], locations: [REMOTE] },
  { ats: 'workable', slug: 'silkroad-software', name: 'SilkRoad Software', industry: 'Software outsourcing, Afghanistan', remotePolicy: 'remote-first', families: ['frontend', 'backend', 'devops', 'design', 'product', 'data', 'admin', 'finance'], locations: [REMOTE, ['Kabul', 'Afghanistan', false]] },
  { ats: 'workable', slug: 'pamir-health', name: 'Pamir Health Clinics', industry: 'Healthcare, medical clinics Afghanistan', remotePolicy: 'on-site', families: ['health', 'admin', 'finance', 'health'], locations: [['Kabul', 'Afghanistan', false], ['Herat', 'Afghanistan', false]] },
  { ats: 'smartrecruiters', slug: 'meridian-bank', name: 'Meridian Bank', industry: 'Banking and finance', remotePolicy: 'hybrid', families: ['finance', 'sales', 'data', 'admin', 'backend', 'product'], locations: [['Chicago', 'United States', false], REMOTE, ['London', 'United Kingdom', false]] },
  { ats: 'smartrecruiters', slug: 'avicenna-medical', name: 'Avicenna Medical Group', industry: 'Hospital and medical care', remotePolicy: 'on-site', families: ['health', 'health', 'admin', 'finance'], locations: [['Kabul', 'Afghanistan', false], ['Dubai', 'United Arab Emirates', false]] },
  { ats: 'smartrecruiters', slug: 'northwind-retail', name: 'Northwind Retail', industry: 'Retail', remotePolicy: 'hybrid', families: ['sales', 'admin', 'finance', 'data', 'frontend'], locations: [['Chicago', 'United States', false], ['Berlin', 'Germany', false], REMOTE] },
  { ats: 'greenhouse', slug: 'helios-energy', name: 'Helios Energy', industry: 'Energy', remotePolicy: 'on-site', families: ['finance', 'admin', 'sales', 'data', 'devops'], locations: [['Houston', 'United States', false], ['Berlin', 'Germany', false]] },
];

/**
 * ACBAR is the one Afghan and humanitarian aggregator the app still asks (2026-12-06: Jobs.af and
 * UN Jobs disallow robots, ReliefWeb's API needs an approved appname). Its live list held 191 jobs
 * from many NGOs and UN agencies, so the fixture gives it 60 postings from 23 organisations (a
 * prime count, so every role family is posted by several of them).
 */
const AF_ORGS = {
  acbar: [
    'Norwegian Refugee Council', 'UNICEF Afghanistan', 'UNDP Afghanistan', 'UNHCR Afghanistan', 'Doctors Without Borders', 'Mercy Corps', 'WHO Afghanistan',
    'World Food Programme', 'UNFPA', 'IOM Afghanistan', 'UN Women',
    'CARE Afghanistan', 'Save the Children', 'International Rescue Committee', 'Oxfam', 'Concern Worldwide', 'Emergency NGO', 'Afghan Red Crescent Society',
    'Aga Khan Foundation', 'ACTED', 'Roshan Telecom', 'Azizi Bank', 'Kabul Medical Centre',
  ],
};

const AGGREGATOR_FAMILIES: Record<'acbar', FixtureFamily[]> = {
  acbar: ['ngo', 'finance', 'health', 'me', 'ngo', 'admin', 'health'],
};

const AF_CITIES: Array<[string, string, boolean]> = [
  ['Kabul', 'Afghanistan', false],
  ['Kabul', 'Afghanistan', false],
  ['Herat', 'Afghanistan', false],
  ['Kabul', 'Afghanistan', false],
  ['Mazar-i-Sharif', 'Afghanistan', false],
];

const WWR_COMPANIES = ['Remote Ventures', 'Hatchery Labs', 'Brightwave', 'Cobalt Systems', 'Lumen Health', 'Openfield', 'Paperplane', 'Quietly'];
const WWR_FAMILIES: FixtureFamily[] = ['frontend', 'backend', 'devops', 'design', 'product', 'ml', 'finance', 'sales', 'admin', 'data'];

/**
 * Remote job boards. Mixes reflect what the live feeds looked like on 2026-11-29: Himalayas is
 * developer-heavy and searchable, while the Remote OK and Working Nomads feeds list the latest
 * postings across all roles (Remote OK mostly sales and "non tech").
 */
const HIMALAYAS_COMPANIES = ['Northstar Apps', 'Kitebird', 'Orbital Health', 'Tidewave', 'Fernhill Labs', 'Mosaic Pay', 'Quillstack', 'Bluepine', 'Arcadia Learning', 'Sundial Data', 'Lattice Works', 'Copperleaf'];
const HIMALAYAS_FAMILIES: FixtureFamily[] = ['frontend', 'backend', 'frontend', 'design', 'frontend', 'backend', 'devops', 'frontend', 'product', 'design', 'frontend', 'backend', 'ml', 'frontend', 'data', 'design', 'backend', 'product', 'devops', 'sales'];
const HIMALAYAS_RESTRICTIONS: string[][] = [[], [], ['United States'], [], ['Europe'], [], ['United States', 'Canada']];
const REMOTEOK_COMPANIES = ['Convertly', 'Bright Harbor', 'Salesloop', 'Northwind Media', 'Pixelcraft', 'Remote Ventures', 'Atlas Care', 'Greenline'];
const REMOTEOK_FAMILIES: FixtureFamily[] = ['sales', 'admin', 'sales', 'backend', 'finance', 'sales', 'frontend', 'admin', 'devops', 'sales', 'design', 'backend', 'sales', 'admin', 'product', 'frontend', 'finance', 'sales', 'data', 'ml', 'backend', 'devops', 'admin', 'sales', 'product'];
const WN_COMPANIES = ['Lemonade Talent', 'Nomad Systems', 'Driftwood', 'Harbor Analytics', 'Skyline Remote', 'Opencircuit'];
const WN_FAMILIES: FixtureFamily[] = ['backend', 'frontend', 'data', 'admin', 'backend', 'devops', 'frontend', 'design', 'admin', 'backend', 'data', 'sales'];

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function pick<T>(arr: T[], i: number): T {
  return arr[((i % arr.length) + arr.length) % arr.length];
}

function rotate<T>(arr: T[], start: number, n: number): T[] {
  return Array.from({ length: Math.min(n, arr.length) }, (_, k) => pick(arr, start + k));
}

function buildDescription(company: string, title: string, family: FixtureFamily, idx: number, locationLabel: string): string {
  const tpl = FAMILIES[family];
  const skills = rotate(tpl.skills, idx, 5);
  const years = 2 + (idx % 5);
  return [
    `<h2>About ${escapeHtml(company)}</h2>`,
    `<p>${escapeHtml(company)} is growing and we are looking for a ${escapeHtml(title)} to ${pick(tpl.duties, idx)}.</p>`,
    `<h3>What you will do</h3>`,
    `<ul>${tpl.duties.map((d) => `<li>${escapeHtml(d.charAt(0).toUpperCase() + d.slice(1))}.</li>`).join('')}</ul>`,
    `<h3>What we are looking for</h3>`,
    `<ul>`,
    `<li>${years}+ years of experience as a ${escapeHtml(title.replace(/^(Senior|Staff|Lead)\s+/i, ''))} or similar role.</li>`,
    `<li>Hands-on experience with ${skills.slice(0, 3).map(escapeHtml).join(', ')}.</li>`,
    `<li>Familiarity with ${skills.slice(3).map(escapeHtml).join(' and ')} is a plus.</li>`,
    `<li>Clear written and spoken English.</li>`,
    `</ul>`,
    `<h3>Location</h3><p>${escapeHtml(locationLabel)}</p>`,
  ].join('');
}

function locationLabel(city: string, country: string, remote: boolean): string {
  if (remote) return 'Remote';
  return [city, country].filter(Boolean).join(', ');
}

let nextNumericId = 410000;

function makePosting(p: Omit<FixturePosting, 'id' | 'numericId' | 'descriptionHtml'> & { descriptionHtml?: string }, idx: number): FixturePosting {
  const numericId = nextNumericId++;
  return {
    ...p,
    id: `${p.ats}-${p.boardSlug}-${numericId}`,
    numericId,
    descriptionHtml: p.descriptionHtml ?? buildDescription(p.company, p.title, p.family, idx, locationLabel(p.city, p.country, p.remote)),
  };
}

function buildWeb(): FixturePosting[] {
  const out: FixturePosting[] = [];

  // Company ATS boards: 20 postings each
  FIXTURE_BOARDS.forEach((board, b) => {
    for (let i = 0; i < 20; i++) {
      const family = pick(board.families, i);
      const tpl = FAMILIES[family];
      const [city, country, remote] = pick(board.locations, i + b);
      out.push(
        makePosting(
          { ats: board.ats, boardSlug: board.slug, company: board.name, title: pick(tpl.titles, i + b), family, city, country, remote },
          i + b
        )
      );
    }
  });

  // Afghan + humanitarian aggregators
  for (const agg of ['acbar'] as const) {
    const orgs = AF_ORGS[agg];
    const families = AGGREGATOR_FAMILIES[agg];
    const count = 60;
    for (let i = 0; i < count; i++) {
      const family = pick(families, i);
      const tpl = FAMILIES[family];
      const [city, country, remote] = pick(AF_CITIES, i);
      out.push(
        makePosting(
          { ats: agg, boardSlug: agg, company: pick(orgs, i), title: pick(tpl.titles, i + orgs.length), family, city, country, remote },
          i
        )
      );
    }
  }

  // WeWorkRemotely category feeds
  for (let i = 0; i < 40; i++) {
    const family = pick(WWR_FAMILIES, i);
    const tpl = FAMILIES[family];
    out.push(
      makePosting(
        {
          ats: 'weworkremotely',
          boardSlug: 'weworkremotely',
          company: pick(WWR_COMPANIES, i),
          title: pick(tpl.titles, i + 3),
          family,
          city: '',
          country: '',
          remote: true,
          wwrCategory: tpl.wwr,
        },
        i
      )
    );
  }

  // Remote job boards
  const remoteBoards: Array<{ ats: FixtureAts; count: number; companies: string[]; families: FixtureFamily[] }> = [
    { ats: 'himalayas', count: 120, companies: HIMALAYAS_COMPANIES, families: HIMALAYAS_FAMILIES },
    { ats: 'remoteok', count: 100, companies: REMOTEOK_COMPANIES, families: REMOTEOK_FAMILIES },
    { ats: 'workingnomads', count: 36, companies: WN_COMPANIES, families: WN_FAMILIES },
  ];
  for (const board of remoteBoards) {
    for (let i = 0; i < board.count; i++) {
      const family = pick(board.families, i);
      const tpl = FAMILIES[family];
      out.push(
        makePosting(
          {
            ats: board.ats,
            boardSlug: board.ats,
            company: pick(board.companies, i * 7 + Math.floor(i / board.companies.length)),
            title: pick(tpl.titles, Math.floor(i / board.families.length) + i),
            family,
            city: '',
            country: '',
            remote: true,
            locationRestrictions: board.ats === 'himalayas' ? pick(HIMALAYAS_RESTRICTIONS, i) : undefined,
          },
          i
        )
      );
    }
  }

  // Trap 1: "Go" must not match "Google"/"Go-to-market"/"Chicago" for a Go backend profile.
  out.push(
    makePosting(
      {
        ats: 'smartrecruiters',
        boardSlug: 'meridian-bank',
        company: 'Meridian Bank',
        title: 'Sales Manager, Google Cloud Partnerships',
        family: 'sales',
        city: 'Chicago',
        country: 'United States',
        remote: false,
        trap: 'go-chicago-google',
        descriptionHtml:
          '<h2>About the role</h2><p>Lead our go-to-market partnership with Google Cloud from our Chicago office. Go after new enterprise logos and grow revenue.</p><ul><li>5+ years in enterprise sales.</li><li>Experience selling Google Workspace and cloud products.</li><li>Based in Chicago, IL.</li></ul>',
      },
      0
    )
  );
  out.push(
    makePosting(
      {
        ats: 'greenhouse',
        boardSlug: 'helios-energy',
        company: 'Helios Energy',
        title: 'Business Development Manager, Go-To-Market',
        family: 'sales',
        city: 'Chicago',
        country: 'United States',
        remote: false,
        trap: 'go-chicago-google',
        descriptionHtml:
          '<p>Own go-to-market for our Chicago region. You will go to customer sites, work with Google Ads, and report to the VP of Sales.</p>',
      },
      0
    )
  );

  // Trap 2: a Data Scientist role at a humanitarian org in Kabul must not leak into an NGO programme profile.
  out.push(
    makePosting(
      {
        ats: 'reliefweb',
        boardSlug: 'reliefweb',
        company: 'UNICEF Afghanistan',
        title: 'Data Scientist',
        family: 'data',
        city: 'Kabul',
        country: 'Afghanistan',
        remote: false,
        trap: 'ngo-data-scientist',
        descriptionHtml:
          '<p>UNICEF Afghanistan seeks a Data Scientist to support programme teams in Kabul with Python, SQL and statistical modelling of humanitarian needs assessment and monitoring data. Experience with KoboToolbox and donor reporting dashboards is an asset.</p>',
      },
      0
    )
  );

  // Real-world noise seen on live boards (2026-11-29 run with a front-end CV): customer-facing,
  // management or unrelated titles whose descriptions still mention common tech skills.
  const NOISE: Array<{ ats: FixtureAts; slug: string; company: string; title: string; body: string }> = [
    { ats: 'greenhouse', slug: 'gitlab', company: 'GitLab', title: 'Customer Success Architect', body: 'Guide enterprise customers adopting GitLab. Familiarity with Git, CI/CD, JavaScript and React based web apps helps you run workshops.' },
    { ats: 'greenhouse', slug: 'gitlab', company: 'GitLab', title: 'Solutions Architect, Pre-Sales', body: 'Run technical demos of CI/CD pipelines and Kubernetes for prospects. Experience with Git, TypeScript and REST APIs is a plus.' },
    { ats: 'ashby', slug: 'linear', company: 'Linear', title: 'Field Engineer', body: 'Travel to customer sites to deploy Linear integrations. Comfortable reading JavaScript, TypeScript and Node.js code.' },
    { ats: 'ashby', slug: 'linear', company: 'Linear', title: 'Integrated Campaigns, APJ', body: 'Plan integrated marketing campaigns across APJ. Work with HubSpot, Figma assets and our React marketing site team.' },
    { ats: 'ashby', slug: 'notion', company: 'Notion', title: 'Engineering Manager, Mobile AI', body: 'Lead a team of mobile and ML engineers. Background in React Native, TypeScript, Python and PyTorch preferred.' },
    { ats: 'ashby', slug: 'notion', company: 'Notion', title: 'Technical Education Specialist', body: 'Create tutorials about Notion APIs, JavaScript SDKs, Git workflows and integrations.' },
    { ats: 'lever', slug: 'plaid', company: 'Plaid', title: 'Associate Director, Music Policy', body: 'Shape licensing policy. Comfortable with data from SQL dashboards and Excel; works closely with our web and React teams.' },
    { ats: 'weworkremotely', slug: 'weworkremotely', company: 'Crazy Studio', title: 'Screenwriter (Contractor)', body: 'Write short drama scripts. Bonus if you can use Figma storyboards and WordPress to publish drafts.' },
  ];
  for (const n of NOISE) {
    out.push(
      makePosting(
        {
          ats: n.ats,
          boardSlug: n.slug,
          company: n.company,
          title: n.title,
          family: 'sales',
          city: '',
          country: '',
          remote: true,
          wwrCategory: n.ats === 'weworkremotely' ? 'front-end-programming' : undefined,
          trap: 'off-family-noise',
          descriptionHtml: `<p>${escapeHtml(n.body)}</p><ul><li>Remote, worldwide.</li><li>Clear written English.</li></ul>`,
        },
        0
      )
    );
  }

  return out;
}

export const JOB_WEB: FixturePosting[] = buildWeb();

export function postingsFor(ats: FixtureAts, boardSlug?: string): FixturePosting[] {
  return JOB_WEB.filter((p) => p.ats === ats && (boardSlug === undefined || p.boardSlug === boardSlug));
}
