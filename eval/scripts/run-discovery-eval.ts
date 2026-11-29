import { performance } from 'node:perf_hooks';
import type { JobPosting, UserProfile } from '../../packages/shared/src/index.js';

interface SimJob {
  id: string;
  title: string;
  company: string;
  slug: string;
  ats: 'greenhouse' | 'lever' | 'ashby' | 'workable' | 'wwr' | 'acbar' | 'jobs_af' | 'reliefweb';
  wwrCat?: 'programming' | 'devops-sysadmin' | 'design' | 'management-and-finance';
  location: string;
  remote: boolean;
  descriptionHtml: string;
}

const SIM_WEB: SimJob[] = [
  // Frontend (5+ companies)
  { id: 'fe_1', title: 'Senior Frontend Engineer (React & TypeScript)', company: 'Stripe', slug: 'stripe', ats: 'greenhouse', location: 'Remote (US/EU)', remote: true, descriptionHtml: '<p>Build Stripe dashboard UIs using React, TypeScript, Angular migration tooling, CSS, accessibility, and automated Playwright tests.</p>' },
  { id: 'fe_2', title: 'Frontend Engineer, Plan', company: 'GitLab', slug: 'gitlab', ats: 'greenhouse', location: 'Remote (EMEA)', remote: true, descriptionHtml: '<p>Develop Vue.js, TypeScript, GraphQL, and CI/CD components for GitLab Plan.</p>' },
  { id: 'fe_3', title: 'Staff Frontend Developer - Design Systems', company: 'Datadog', slug: 'datadog', ats: 'greenhouse', location: 'New York / Remote', remote: true, descriptionHtml: '<p>Scale our UI component library with React, TypeScript, Angular interop, and high-throughput canvas visualizations.</p>' },
  { id: 'fe_4', title: 'Frontend Software Engineer (React / Vue)', company: 'Figma', slug: 'figma', ats: 'lever', location: 'San Francisco / Remote', remote: true, descriptionHtml: '<p>Build collaborative multiplayer web workflows in TypeScript, React, Vue.js, and WebGL.</p>' },
  { id: 'fe_5', title: 'Frontend UI Engineer', company: 'Vercel', slug: 'vercel', ats: 'ashby', location: 'Remote', remote: true, descriptionHtml: '<p>Work on Next.js, React, Tailwind CSS, and developer workflows.</p>' },
  { id: 'fe_6', title: 'Senior Frontend Developer', company: 'Automattic', slug: 'automattic', ats: 'greenhouse', location: 'Worldwide Remote', remote: true, descriptionHtml: '<p>WordPress.com modern JavaScript, React, Redux, and REST APIs.</p>' },

  // Backend (5+ companies)
  { id: 'be_1', title: 'Senior Backend Engineer - Payments Ledger', company: 'Stripe', slug: 'stripe', ats: 'greenhouse', location: 'Remote', remote: true, descriptionHtml: '<p>High-reliability Go, PostgreSQL, Apache Kafka, Redis, and Microservices payment rails.</p>' },
  { id: 'be_2', title: 'Staff Backend Engineer - Telemetry Core', company: 'Datadog', slug: 'datadog', ats: 'greenhouse', location: 'Remote', remote: true, descriptionHtml: '<p>Distributed ingestion systems using Go, Rust, Python, PostgreSQL, and Kubernetes.</p>' },
  { id: 'be_3', title: 'Backend Software Engineer', company: 'GitLab', slug: 'gitlab', ats: 'greenhouse', location: 'Remote', remote: true, descriptionHtml: '<p>Scale distributed APIs using Go, PostgreSQL, Redis, and GraphQL.</p>' },
  { id: 'be_4', title: 'Senior Backend Engineer (Node.js / Go)', company: 'Figma', slug: 'figma', ats: 'lever', location: 'Remote', remote: true, descriptionHtml: '<p>Build multiplayer API backends with Node.js, TypeScript, PostgreSQL, and AWS.</p>' },
  { id: 'be_5', title: 'Backend Systems Engineer', company: 'Notion', slug: 'notion', ats: 'ashby', location: 'San Francisco / Remote', remote: true, descriptionHtml: '<p>TypeScript, Node.js, PostgreSQL, Redis, and scalable data sync services.</p>' },

  // ML / AI (5+ companies)
  { id: 'ml_1', title: 'Machine Learning Engineer - Alignment', company: 'OpenAI', slug: 'openai', ats: 'ashby', location: 'San Francisco / Remote', remote: true, descriptionHtml: '<p>Train and evaluate large language models using PyTorch, Python, Hugging Face, RAG, and distributed GPU clusters.</p>' },
  { id: 'ml_2', title: 'Senior AI & Machine Learning Engineer', company: 'Notion', slug: 'notion', ats: 'ashby', location: 'Remote', remote: true, descriptionHtml: '<p>Productionize NLP, Transformers, RAG, LangChain, and semantic search in Python and PyTorch.</p>' },
  { id: 'ml_3', title: 'Applied Machine Learning Engineer', company: 'Stripe', slug: 'stripe', ats: 'greenhouse', location: 'Remote', remote: true, descriptionHtml: '<p>Real-time fraud detection models using Python, PyTorch, SQL, and Apache Kafka.</p>' },
  { id: 'ml_4', title: 'ML Engineer - Search & Ranking', company: 'Datadog', slug: 'datadog', ats: 'greenhouse', location: 'Remote', remote: true, descriptionHtml: '<p>Build embedding retrieval models with PyTorch, Python, and Hugging Face.</p>' },
  { id: 'ml_5', title: 'Research Scientist / ML Engineer', company: 'Figma', slug: 'figma', ats: 'lever', location: 'Remote', remote: true, descriptionHtml: '<p>Generative UI models built with Python, PyTorch, and NLP pipelines.</p>' },

  // DevOps / SRE (5+ companies)
  { id: 'do_1', title: 'Senior DevOps Engineer', company: 'GitLab', slug: 'gitlab', ats: 'greenhouse', location: 'Remote', remote: true, descriptionHtml: '<p>Own Kubernetes, Terraform, AWS, Linux, Docker, and CI/CD pipelines across multi-region clusters.</p>' },
  { id: 'do_2', title: 'Site Reliability Engineer (SRE)', company: 'Datadog', slug: 'datadog', ats: 'greenhouse', location: 'Remote', remote: true, descriptionHtml: '<p>Operate Kubernetes, Terraform, Go automation, AWS, and Linux observability infrastructure.</p>' },
  { id: 'do_3', title: 'Infrastructure / DevOps Engineer', company: 'Stripe', slug: 'stripe', ats: 'greenhouse', location: 'Remote', remote: true, descriptionHtml: '<p>Cloud infrastructure automation with Terraform, Docker, Kubernetes, and AWS.</p>' },
  { id: 'do_4', title: 'Cloud DevOps Platform Engineer', company: 'Vercel', slug: 'vercel', ats: 'ashby', location: 'Remote', remote: true, descriptionHtml: '<p>Edge compute infrastructure with Linux, Kubernetes, Terraform, and CI/CD.</p>' },
  { id: 'do_5', title: 'Remote DevOps Infrastructure Engineer', company: 'CloudOps Lab', slug: 'cloudops', ats: 'wwr', wwrCat: 'devops-sysadmin', location: 'Worldwide Remote', remote: true, descriptionHtml: '<p>Kubernetes, Terraform, AWS, Docker, Linux on-call reliability.</p>' },

  // Designer (5+ companies)
  { id: 'ds_1', title: 'Principal Product Designer', company: 'Figma', slug: 'figma', ats: 'lever', location: 'Remote', remote: true, descriptionHtml: '<p>Lead design systems, Figma prototyping, UI/UX design, and user research workflows.</p>' },
  { id: 'ds_2', title: 'Senior Product Designer - AI Workspace', company: 'Notion', slug: 'notion', ats: 'ashby', location: 'Remote', remote: true, descriptionHtml: '<p>Craft intuitive AI document UX using Figma, Wireframing, and UI/UX Design.</p>' },
  { id: 'ds_3', title: 'Staff UX Designer - Checkout', company: 'Stripe', slug: 'stripe', ats: 'greenhouse', location: 'Remote', remote: true, descriptionHtml: '<p>Design global checkout experiences in Figma, Adobe Creative Suite, and accessibility standards.</p>' },
  { id: 'ds_4', title: 'Senior UI/UX Designer', company: 'GitLab', slug: 'gitlab', ats: 'greenhouse', location: 'Remote', remote: true, descriptionHtml: '<p>Partner with product & engineering using Figma and Pajamas Design System.</p>' },
  { id: 'ds_5', title: 'Remote Product UI/UX Designer', company: 'DesignStudio Co', slug: 'designstudio', ats: 'wwr', wwrCat: 'design', location: 'Worldwide Remote', remote: true, descriptionHtml: '<p>Full lifecycle product design using Figma and Adobe Illustrator.</p>' },

  // Accountant - Kabul (5+ NGO/UN/relief orgs across acbar, jobs_af, reliefweb)
  { id: 'acc_1', title: 'Senior Grants Accountant', company: 'CARE Afghanistan', slug: 'care', ats: 'acbar', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Manage IFRS reporting, QuickBooks general ledger, Budgeting, and USAID donor compliance in Kabul.</p>' },
  { id: 'acc_2', title: 'Finance & Accounting Officer', company: 'Save the Children', slug: 'stc', ats: 'acbar', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Prepare monthly Financial Reporting, Bank Reconciliation, Payroll, and Microsoft Excel cashbooks.</p>' },
  { id: 'acc_3', title: 'Project Accountant', company: 'Norwegian Refugee Council (NRC)', slug: 'nrc', ats: 'reliefweb', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Lead Budgeting, IFRS compliance, Accounts Payable & Receivable, and Grant Management audits in Kabul.</p>' },
  { id: 'acc_4', title: 'Senior Finance Officer / CPA', company: 'Aga Khan Foundation', slug: 'akf', ats: 'jobs_af', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Oversee QuickBooks, Auditing, Taxation, Microsoft Excel templates, and Financial Reporting in Kabul.</p>' },
  { id: 'acc_5', title: 'Finance Specialist - Country Office', company: 'Mercy Corps', slug: 'mercycorps', ats: 'reliefweb', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Coordinate Bookkeeping, Payroll, Donor Reporting, and Budget Management for Afghanistan programs.</p>' },
  { id: 'acc_6', title: 'Regional Finance Coordinator', company: 'International Rescue Committee (IRC)', slug: 'irc', ats: 'acbar', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Annual Auditing, IFRS financial controls, and QuickBooks reconciliations in Kabul.</p>' },

  // Nurse - Kabul (5+ humanitarian/medical orgs)
  { id: 'nu_1', title: 'Registered Nurse - Emergency Triage', company: 'Doctors Without Borders (MSF)', slug: 'msf', ats: 'reliefweb', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Provide Patient Care, Emergency Triage, Vital Signs Monitoring, Medication Administration, and Infection Control in Kabul.</p>' },
  { id: 'nu_2', title: 'Senior ICU Nurse', company: 'Emergency NGO', slug: 'emergency', ats: 'acbar', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Deliver ICU / Critical Care nursing, Wound Care, BLS / ACLS / CPR, and EMR documentation in Kabul hospital.</p>' },
  { id: 'nu_3', title: 'Community Health Nurse', company: 'UNICEF Afghanistan', slug: 'unicef', ats: 'reliefweb', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Lead maternal Patient Care, immunization Triage, and DHIS2 clinical reporting across Kabul clinics.</p>' },
  { id: 'nu_4', title: 'Clinical Nursing Officer', company: 'WHO Afghanistan', slug: 'who', ats: 'jobs_af', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Coordinate Infection Control, Pharmacology protocols, and Vital Signs Monitoring standards in Kabul.</p>' },
  { id: 'nu_5', title: 'Ward Nurse - Trauma Unit', company: 'Afghan Red Crescent', slug: 'arcs', ats: 'acbar', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Hands-on Wound Care, Medication Administration, Patient Care, and emergency response in Kabul.</p>' },

  // NGO Programme Officer - Kabul (5+ orgs)
  { id: 'ngo_1', title: 'NGO Programme Officer - Livelihoods', company: 'UNDP Afghanistan', slug: 'undp', ats: 'reliefweb', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Lead M&E, KoboToolbox data collection, Grant Management, Logframe, and Needs Assessment in Kabul.</p>' },
  { id: 'ngo_2', title: 'Senior Programme Coordinator', company: 'Oxfam Novib', slug: 'oxfam', ats: 'acbar', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Manage Proposal Writing, Donor Reporting, Humanitarian coordination, and Monitoring & Evaluation (M&E).</p>' },
  { id: 'ngo_3', title: 'Field Programme Officer', company: 'UNHCR Afghanistan', slug: 'unhcr', ats: 'reliefweb', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Oversee Needs Assessment, Protection field coordination, KoboToolbox surveys, and Grant Management.</p>' },
  { id: 'ngo_4', title: 'M&E & Programme Officer', company: 'ACTED', slug: 'acted', ats: 'jobs_af', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Design Logframe indicators, MEAL evaluations, SPSS/DHIS2 analysis, and Donor Reporting in Kabul.</p>' },
  { id: 'ngo_5', title: 'Humanitarian Program Officer', company: 'Concern Worldwide', slug: 'concern', ats: 'acbar', location: 'Kabul, Afghanistan', remote: false, descriptionHtml: '<p>Coordinate emergency distribution, Grant Management, Proposal Writing, and Needs Assessment in Kabul.</p>' },
];

function installMockFetch() {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    // Greenhouse board JSON
    const ghMatch = url.match(/boards-api\.greenhouse\.io\/v1\/boards\/([^/]+)\/jobs/);
    if (ghMatch) {
      const slug = ghMatch[1];
      const matching = SIM_WEB.filter((j) => j.ats === 'greenhouse' && j.slug === slug);
      return new Response(
        JSON.stringify({
          jobs: matching.map((j) => ({
            id: Number(j.id.replace(/\D/g, '')) || Math.floor(Math.random() * 10000),
            title: j.title,
            location: { name: j.location },
            absolute_url: `https://boards.greenhouse.io/${slug}/jobs/${j.id}`,
            updated_at: '2026-11-28T00:00:00Z',
            content: j.descriptionHtml,
          })),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Lever board JSON
    const lvMatch = url.match(/api\.lever\.co\/v0\/postings\/([^/?]+)/);
    if (lvMatch) {
      const slug = lvMatch[1];
      const matching = SIM_WEB.filter((j) => j.ats === 'lever' && j.slug === slug);
      return new Response(
        JSON.stringify(
          matching.map((j) => ({
            id: j.id,
            text: j.title,
            categories: { location: j.location, team: 'General' },
            workplaceType: j.remote ? 'remote' : 'onsite',
            hostedUrl: `https://jobs.lever.co/${slug}/${j.id}`,
            applyUrl: `https://jobs.lever.co/${slug}/${j.id}/apply`,
            createdAt: Date.now(),
            description: j.descriptionHtml,
            descriptionPlain: j.descriptionHtml.replace(/<[^>]+>/g, ''),
          }))
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Ashby board JSON
    const abMatch = url.match(/api\.ashbyhq\.com\/posting-api\/job-board\/([^/?]+)/);
    if (abMatch) {
      const slug = abMatch[1];
      const matching = SIM_WEB.filter((j) => j.ats === 'ashby' && j.slug === slug);
      return new Response(
        JSON.stringify({
          jobs: matching.map((j) => ({
            id: j.id,
            title: j.title,
            location: j.location,
            isRemote: j.remote,
            jobUrl: `https://jobs.ashbyhq.com/${slug}/${j.id}`,
            applyUrl: `https://jobs.ashbyhq.com/${slug}/${j.id}/application`,
            publishedAt: '2026-11-28T00:00:00Z',
            descriptionHtml: j.descriptionHtml,
          })),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // WeWorkRemotely RSS
    if (url.includes('weworkremotely.com/categories/remote-')) {
      const catMatch = url.match(/remote-([a-z-]+)-jobs\.rss/);
      const cat = catMatch ? catMatch[1] : 'programming';
      const matching = SIM_WEB.filter((j) => j.ats === 'wwr' && (!j.wwrCat || j.wwrCat === cat));
      const rss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>${matching
        .map(
          (j) =>
            `<item><title><![CDATA[${j.company}: ${j.title}]]></title><link>https://weworkremotely.com/remote-jobs/${j.id}</link><guid>${j.id}</guid><region><![CDATA[${j.location}]]></region><description><![CDATA[${j.descriptionHtml}]]></description><pubDate>Fri, 28 Nov 2026 00:00:00 GMT</pubDate></item>`
        )
        .join('')}</channel></rss>`;
      return new Response(rss, { status: 200, headers: { 'Content-Type': 'application/xml' } });
    }

    // ACBAR HTML list + detail
    if (url.startsWith('https://www.acbar.org/jobs/') && url.length > 'https://www.acbar.org/jobs/'.length) {
      const idNum = url.split('/').pop();
      const job = SIM_WEB.find((j) => j.ats === 'acbar' && url.includes(j.id.replace(/\D/g, '') || 'none'));
      const html = `<div class="job-details">${job?.descriptionHtml || '<p>Humanitarian opportunity in Kabul.</p>'}</div>`;
      return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } });
    }
    if (url.startsWith('https://www.acbar.org/jobs')) {
      const acbarJobs = SIM_WEB.filter((j) => j.ats === 'acbar');
      const rows = acbarJobs
        .map((j, i) => {
          const numId = 9000 + i;
          return `<tr><td><a href="/jobs/${numId}-${j.id}">${j.title}</a></td><td>${j.company}</td><td>${j.location}</td><td>2026-12-30</td></tr>`;
        })
        .join('');
      return new Response(`<html><body><table>${rows}</table></body></html>`, {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    }

    // Jobs.af RSS
    if (url.includes('jobs.af')) {
      const jobsAf = SIM_WEB.filter((j) => j.ats === 'jobs_af');
      const rss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>${jobsAf
        .map(
          (j) =>
            `<item><title><![CDATA[${j.title}]]></title><link>https://www.jobs.af/jobs/${j.id}</link><author><![CDATA[${j.company}]]></author><description><![CDATA[Location: ${j.location}. ${j.descriptionHtml}]]></description><pubDate>Fri, 28 Nov 2026 00:00:00 GMT</pubDate></item>`
        )
        .join('')}</channel></rss>`;
      return new Response(rss, { status: 200, headers: { 'Content-Type': 'application/xml' } });
    }

    // ReliefWeb API
    if (url.includes('api.reliefweb.int')) {
      const rwJobs = SIM_WEB.filter((j) => j.ats === 'reliefweb');
      return new Response(
        JSON.stringify({
          data: rwJobs.map((j) => ({
            id: j.id,
            fields: {
              title: j.title,
              url: `https://reliefweb.int/job/${j.id}`,
              source: [{ shortname: j.company, name: j.company }],
              country: [{ name: 'Afghanistan' }],
              city: [{ name: 'Kabul' }],
              body: j.descriptionHtml,
              date: { created: '2026-11-28T00:00:00+00:00' },
            },
          })),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // UNjobs / other company boards empty 200
    if (url.includes('unjobs.org')) {
      return new Response('<html><body></body></html>', { status: 200 });
    }
    return new Response(JSON.stringify({ jobs: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
}

function makeProfile(opts: {
  id: string;
  targetTitles: string[];
  skills: string[];
  location: string;
}): UserProfile {
  return {
    id: opts.id,
    version: 1,
    createdAt: '2026-11-28T00:00:00Z',
    updatedAt: '2026-11-28T00:00:00Z',
    contact: { fullName: `Eval User ${opts.id}`, email: `${opts.id}@example.org`, location: opts.location },
    summary: `${opts.targetTitles[0]} with deep experience in ${opts.skills.join(', ')}.`,
    experiences: [
      {
        id: `${opts.id}_exp_1`,
        title: opts.targetTitles[0],
        company: 'Previous Employer',
        location: opts.location,
        startDate: '2021',
        isCurrent: true,
        achievements: [`Delivered key outcomes with ${opts.skills.slice(0, 3).join(', ')}`],
        skillsUsed: opts.skills,
      },
    ],
    education: [],
    skills: opts.skills.map((name, i) => ({ id: `sk_${opts.id}_${i}`, name })),
    languages: [],
    certifications: [],
    targetTitles: opts.targetTitles,
    workAuthorization: [],
  };
}

async function main() {
  const { isRoleFamilyCompatible } = await import('../../packages/shared/src/index.js');
  const { defaultPoliteClient } = await import('../../packages/adapters/src/network/client.js');
  const { defaultJobSourcesManager } = await import('../../packages/engine/src/sources/handler.js');
  const { toJobPostingDto } = await import('../../packages/engine/src/sources/dto.js');
  const { defaultMatchingService } = await import('../../packages/engine/src/matching/handler.js');

  installMockFetch();
  const t0 = performance.now();

  const scenarios: Array<{ label: string; profile: UserProfile; remoteOnly?: boolean }> = [
    {
      label: 'frontend',
      profile: makeProfile({
        id: 'eval_frontend',
        targetTitles: ['Senior Frontend Engineer'],
        skills: ['React', 'TypeScript', 'Angular', 'Vue.js', 'Tailwind CSS'],
        location: 'Remote',
      }),
      remoteOnly: true,
    },
    {
      label: 'backend',
      profile: makeProfile({
        id: 'eval_backend',
        targetTitles: ['Senior Backend Engineer'],
        skills: ['Go', 'Node.js', 'PostgreSQL', 'Apache Kafka', 'Redis'],
        location: 'Remote',
      }),
      remoteOnly: true,
    },
    {
      label: 'ml',
      profile: makeProfile({
        id: 'eval_ml',
        targetTitles: ['Machine Learning Engineer'],
        skills: ['Python', 'PyTorch', 'Hugging Face', 'RAG', 'NLP'],
        location: 'Remote',
      }),
      remoteOnly: true,
    },
    {
      label: 'devops',
      profile: makeProfile({
        id: 'eval_devops',
        targetTitles: ['Senior DevOps Engineer'],
        skills: ['Kubernetes', 'Terraform', 'AWS', 'Docker', 'Linux'],
        location: 'Remote',
      }),
      remoteOnly: true,
    },
    {
      label: 'designer',
      profile: makeProfile({
        id: 'eval_designer',
        targetTitles: ['Product Designer'],
        skills: ['Figma', 'UI/UX Design', 'Adobe Creative Suite'],
        location: 'Remote',
      }),
      remoteOnly: true,
    },
    {
      label: 'accountant-kabul',
      profile: makeProfile({
        id: 'eval_accountant',
        targetTitles: ['Senior Accountant', 'Finance Officer'],
        skills: ['IFRS', 'QuickBooks', 'Budgeting', 'Microsoft Excel', 'Financial Reporting'],
        location: 'Kabul, Afghanistan',
      }),
    },
    {
      label: 'nurse-kabul',
      profile: makeProfile({
        id: 'eval_nurse',
        targetTitles: ['Registered Nurse', 'Clinical Nursing Officer'],
        skills: ['Patient Care', 'Triage', 'EMR / EHR', 'Vital Signs Monitoring', 'Wound Care'],
        location: 'Kabul, Afghanistan',
      }),
    },
    {
      label: 'ngo-programme-kabul',
      profile: makeProfile({
        id: 'eval_ngo',
        targetTitles: ['NGO Programme Officer', 'Programme Coordinator'],
        skills: ['Monitoring & Evaluation (M&E)', 'KoboToolbox', 'Grant Management', 'Logframe & Proposal Writing'],
        location: 'Kabul, Afghanistan',
      }),
    },
  ];

  // Register mock companies as custom boards in SourcesManager so directory rotation covers all 10+ boards
  for (const board of [
    { id: 'sim_vercel', name: 'Vercel', domain: 'vercel.com', atsType: 'ashby' as const, boardSlug: 'vercel', boardUrl: 'https://jobs.ashbyhq.com/vercel', country: 'US', active: true, jobCount: 0, remotePolicy: 'remote-first' as const },
    { id: 'sim_notion', name: 'Notion', domain: 'notion.so', atsType: 'ashby' as const, boardSlug: 'notion', boardUrl: 'https://jobs.ashbyhq.com/notion', country: 'US', active: true, jobCount: 0, remotePolicy: 'hybrid' as const },
    { id: 'sim_openai', name: 'OpenAI', domain: 'openai.com', atsType: 'ashby' as const, boardSlug: 'openai', boardUrl: 'https://jobs.ashbyhq.com/openai', country: 'US', active: true, jobCount: 0, remotePolicy: 'hybrid' as const },
    { id: 'sim_figma', name: 'Figma', domain: 'figma.com', atsType: 'lever' as const, boardSlug: 'figma', boardUrl: 'https://jobs.lever.co/figma', country: 'US', active: true, jobCount: 0, remotePolicy: 'remote-first' as const },
    { id: 'sim_stripe', name: 'Stripe', domain: 'stripe.com', atsType: 'greenhouse' as const, boardSlug: 'stripe', boardUrl: 'https://boards.greenhouse.io/stripe', country: 'US', active: true, jobCount: 0, remotePolicy: 'remote-first' as const },
    { id: 'sim_gitlab', name: 'GitLab', domain: 'gitlab.com', atsType: 'greenhouse' as const, boardSlug: 'gitlab', boardUrl: 'https://boards.greenhouse.io/gitlab', country: 'US', active: true, jobCount: 0, remotePolicy: 'remote-first' as const },
    { id: 'sim_datadog', name: 'Datadog', domain: 'datadoghq.com', atsType: 'greenhouse' as const, boardSlug: 'datadog', boardUrl: 'https://boards.greenhouse.io/datadog', country: 'US', active: true, jobCount: 0, remotePolicy: 'remote-first' as const },
    { id: 'sim_automattic', name: 'Automattic', domain: 'automattic.com', atsType: 'greenhouse' as const, boardSlug: 'automattic', boardUrl: 'https://boards.greenhouse.io/automattic', country: 'Global', active: true, jobCount: 0, remotePolicy: 'remote-first' as const },
  ]) {
    defaultJobSourcesManager.addCompanyBoard(board);
  }

  const resultsByScenario = new Map<string, Set<string>>();
  const failures: string[] = [];

  for (const s of scenarios) {
    defaultPoliteClient.clearCache();
    const rawSearch = await defaultJobSourcesManager.searchJobsWithStatus({
      query: {
        titles: s.profile.targetTitles,
        skills: s.profile.skills.map((k) => k.name),
        locations: s.profile.contact.location ? [s.profile.contact.location] : [],
        remoteOnly: Boolean(s.remoteOnly),
        limit: 200,
      },
    });

    const jobDtos = rawSearch.jobs.map(toJobPostingDto) as JobPosting[];
    const ranked = defaultMatchingService.rankAllJobs(s.profile, jobDtos);
    const jobs = ranked.map((r) => r.job);

    if (jobs.length < 5) {
      const failed = rawSearch.sources.filter((src) => src.status === 'failed');
      failures.push(
        `[${s.label}] Expected >= 5 results, got ${jobs.length} (sources ok=${rawSearch.sources.filter((x) => x.status === 'ok').length}, failed=${failed.map((f) => `${f.id}:${f.error}`).join('; ')})`
      );
    }

    const top10 = jobs.slice(0, 10);
    const inFamilyCount = top10.filter((j) =>
      isRoleFamilyCompatible(s.profile.targetTitles, j.title).compatible
    ).length;
    const precision = top10.length > 0 ? inFamilyCount / top10.length : 0;
    if (precision < 0.8) {
      failures.push(`[${s.label}] Top-10 role-family precision ${(precision * 100).toFixed(0)}% < 80%`);
    }

    const companies = new Set(jobs.map((j) => j.company));
    if (companies.size < 5) {
      failures.push(`[${s.label}] Expected >= 5 distinct companies, got ${companies.size}: ${Array.from(companies).join(', ')}`);
    }

    for (const j of jobs) {
      if ((j.descriptionMarkdown || '').length <= j.title.length) {
        failures.push(`[${s.label}] Job "${j.title}" (${j.sourceId}) missing real markdown description`);
      }
    }

    const idSet = new Set(jobs.map((j) => j.id));
    resultsByScenario.set(s.label, idSet);

    console.log(
      `[DiscoveryEval] ${s.label.padEnd(20)} | results=${String(jobs.length).padEnd(3)} | companies=${String(companies.size).padEnd(2)} | top10_family=${(precision * 100).toFixed(0)}%`
    );
  }

  // Verify low cross-profile overlap (< 20%) and zero bleed between runs A -> B
  const entries = Array.from(resultsByScenario.entries());
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [labelA, setA] = entries[i];
      const [labelB, setB] = entries[j];
      const shared = Array.from(setA).filter((id) => setB.has(id));
      const union = new Set([...setA, ...setB]).size;
      const overlap = union > 0 ? shared.length / union : 0;
      if (overlap >= 0.2) {
        failures.push(
          `Cross-profile overlap too high between ${labelA} and ${labelB}: ${(overlap * 100).toFixed(1)}% >= 20% (${shared.join(', ')})`
        );
      }
    }
  }

  const elapsed = Math.round(performance.now() - t0);
  if (failures.length > 0) {
    console.error('\n❌ DISCOVERY EVAL FAILED:\n - ' + failures.join('\n - '));
    process.exit(1);
  }

  console.log(`\n✅ DISCOVERY EVAL PASSED ALL 8 PROFILES in ${elapsed}ms!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
