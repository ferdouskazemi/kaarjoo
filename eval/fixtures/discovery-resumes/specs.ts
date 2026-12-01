/**
 * Synthetic résumés for the discovery eval. No real people: names are invented,
 * emails use example.com/example.org and phone numbers are placeholders.
 */

export interface DiscoveryResumeSpec {
  label: string;
  file: string;
  format: 'pdf' | 'docx';
  language: 'en' | 'fa' | 'mixed';
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  summary: string;
  experiences: Array<{ title: string; company: string; city: string; start: string; end: string; bullets: string[] }>;
  education: Array<{ degree: string; institution: string; years: string }>;
  skills: string[];
  /** Ground truth used to judge results, independent of what extraction produced. */
  truthTitles: string[];
  /** Mirrors the Preferences screen settings the Rust core reads (pref.locations / pref.remote). */
  prefs: { locations: string; remote: 'remote' | 'hybrid' | 'on-site' };
  /** Trap postings this profile must never receive. */
  forbiddenTraps?: Array<'go-chicago-google' | 'ngo-data-scientist' | 'off-family-noise'>;
}

export const DISCOVERY_RESUMES: DiscoveryResumeSpec[] = [
  {
    label: 'frontend-react',
    file: 'frontend_react_en.pdf',
    format: 'pdf',
    language: 'en',
    fullName: 'Nadia Rahimi',
    headline: 'Senior Frontend Engineer',
    email: 'nadia.rahimi@example.com',
    phone: '+93 70 000 1101',
    location: 'Kabul, Afghanistan',
    summary: 'Senior Frontend Engineer with 7 years of experience building React and TypeScript products for fintech and SaaS teams.',
    experiences: [
      { title: 'Senior Frontend Engineer', company: 'Bactria Cloud', city: 'Remote', start: '2021', end: 'Present', bullets: ['Led a React and TypeScript rewrite of the customer dashboard used by 300k users.', 'Built a design system with Storybook, Jest and Playwright tests.'] },
      { title: 'Frontend Developer', company: 'Hindukush Apps', city: 'Kabul', start: '2018', end: '2021', bullets: ['Shipped Next.js marketing sites and Redux single-page apps.'] },
    ],
    education: [{ degree: 'BSc Computer Science', institution: 'Kabul University', years: '2014 - 2018' }],
    skills: ['React', 'TypeScript', 'JavaScript', 'Next.js', 'Redux', 'CSS', 'Jest', 'Playwright'],
    truthTitles: ['Senior Frontend Engineer'],
    prefs: { locations: 'Remote', remote: 'remote' },
    forbiddenTraps: ['off-family-noise'],
  },
  {
    label: 'backend-go',
    file: 'backend_go_en.docx',
    format: 'docx',
    language: 'en',
    fullName: 'Omid Karimi',
    headline: 'Backend Engineer',
    email: 'omid.karimi@example.com',
    phone: '+93 70 000 1102',
    location: 'Herat, Afghanistan',
    summary: 'Backend Engineer focused on Go and Node.js services, PostgreSQL and event-driven systems with Kafka.',
    experiences: [
      { title: 'Backend Engineer', company: 'Ariana Payments', city: 'Remote', start: '2020', end: 'Present', bullets: ['Built Go microservices handling 2M payment events per day on Kafka and PostgreSQL.', 'Cut p99 latency by 40% with Redis caching and gRPC.'] },
      { title: 'Software Developer', company: 'Herat Tech', city: 'Herat', start: '2017', end: '2020', bullets: ['Developed REST APIs in Node.js and TypeScript.'] },
    ],
    education: [{ degree: 'BSc Software Engineering', institution: 'Herat University', years: '2013 - 2017' }],
    skills: ['Go', 'Node.js', 'PostgreSQL', 'Kafka', 'Redis', 'gRPC', 'REST APIs', 'Docker'],
    truthTitles: ['Backend Engineer'],
    prefs: { locations: 'Remote', remote: 'remote' },
    forbiddenTraps: ['go-chicago-google', 'off-family-noise'],
  },
  {
    label: 'ml-bilingual',
    file: 'ml_engineer_mixed.pdf',
    format: 'pdf',
    language: 'mixed',
    fullName: 'Farid Noori',
    headline: 'Machine Learning Engineer | مهندس یادگیری ماشین',
    email: 'farid.noori@example.org',
    phone: '+93 70 000 1103',
    location: 'Kabul, Afghanistan',
    summary: 'Machine Learning Engineer working on Persian and English NLP, retrieval-augmented generation and model evaluation. مهندس یادگیری ماشین با تجربه در پردازش زبان طبیعی فارسی.',
    experiences: [
      { title: 'Machine Learning Engineer', company: 'Zabansaz AI', city: 'Remote', start: '2022', end: 'Present', bullets: ['Fine-tuned Transformers with PyTorch and Hugging Face for Persian NLP.', 'Built a RAG search service with vector databases.'] },
      { title: 'Data Analyst', company: 'Kabul Insights', city: 'Kabul', start: '2019', end: '2022', bullets: ['Analysed survey data with Python, Pandas and SQL.'] },
    ],
    education: [{ degree: 'MSc Artificial Intelligence', institution: 'Amirkabir University of Technology', years: '2017 - 2019' }],
    skills: ['Python', 'PyTorch', 'Hugging Face', 'NLP', 'Transformers', 'RAG', 'SQL', 'MLOps'],
    truthTitles: ['Machine Learning Engineer'],
    prefs: { locations: 'Remote', remote: 'remote' },
    forbiddenTraps: ['off-family-noise'],
  },
  {
    label: 'frontend-angular-vue',
    file: 'frontend_angular_vue_en.docx',
    format: 'docx',
    language: 'en',
    fullName: 'Mariam Sultani',
    headline: 'Frontend Developer',
    email: 'mariam.sultani@example.com',
    phone: '+93 70 000 1104',
    location: 'Mazar-i-Sharif, Afghanistan',
    summary: 'Frontend Developer specialising in Angular and Vue.js enterprise applications with RxJS and TypeScript.',
    experiences: [
      { title: 'Frontend Developer', company: 'Balkh Software House', city: 'Remote', start: '2020', end: 'Present', bullets: ['Built Angular and RxJS dashboards for logistics clients.', 'Migrated a legacy jQuery app to Vue.js 3 with Pinia.'] },
      { title: 'Junior Web Developer', company: 'Mazar Digital', city: 'Mazar-i-Sharif', start: '2018', end: '2020', bullets: ['Maintained JavaScript and CSS for client websites.'] },
    ],
    education: [{ degree: 'BSc Computer Engineering', institution: 'Balkh University', years: '2014 - 2018' }],
    skills: ['Angular', 'Vue.js', 'RxJS', 'TypeScript', 'JavaScript', 'CSS', 'Pinia', 'Jest'],
    truthTitles: ['Frontend Developer'],
    prefs: { locations: 'Remote', remote: 'remote' },
    forbiddenTraps: ['off-family-noise'],
  },
  {
    label: 'accountant-kabul',
    file: 'accountant_kabul_en.pdf',
    format: 'pdf',
    language: 'en',
    fullName: 'Habiba Amiri',
    headline: 'Senior Accountant',
    email: 'habiba.amiri@example.org',
    phone: '+93 70 000 1105',
    location: 'Kabul, Afghanistan',
    summary: 'Senior Accountant with 8 years in NGO and donor-funded finance: IFRS reporting, budgeting and audits.',
    experiences: [
      { title: 'Senior Accountant', company: 'Hope for Afghan Families', city: 'Kabul', start: '2019', end: 'Present', bullets: ['Prepared IFRS financial statements and donor financial reports.', 'Managed a USD 4M annual budget in QuickBooks and Microsoft Excel.'] },
      { title: 'Accountant', company: 'Kabul Trading Company', city: 'Kabul', start: '2016', end: '2019', bullets: ['Handled bank reconciliation, accounts payable and payroll.'] },
    ],
    education: [{ degree: 'BBA Accounting', institution: 'Kardan University', years: '2012 - 2016' }],
    skills: ['IFRS', 'QuickBooks', 'Microsoft Excel', 'Budgeting', 'Financial reporting', 'Bank reconciliation', 'Audit', 'Payroll'],
    truthTitles: ['Senior Accountant'],
    prefs: { locations: 'Kabul', remote: 'on-site' },
  },
  {
    label: 'ngo-programme-kabul',
    file: 'programme_officer_kabul_en.docx',
    format: 'docx',
    language: 'en',
    fullName: 'Ahmad Zia Hakimi',
    headline: 'Programme Officer',
    email: 'ahmadzia.hakimi@example.org',
    phone: '+93 70 000 1106',
    location: 'Kabul, Afghanistan',
    summary: 'Humanitarian Programme Officer with 6 years managing livelihoods and protection programmes for international NGOs.',
    experiences: [
      { title: 'Programme Officer', company: 'Global Relief Partners', city: 'Kabul', start: '2020', end: 'Present', bullets: ['Managed a livelihoods programme for 12,000 households with three implementing partners.', 'Wrote donor reports and proposals for ECHO and USAID.'] },
      { title: 'Field Coordinator', company: 'Afghan Community Aid', city: 'Bamyan', start: '2017', end: '2020', bullets: ['Led needs assessments with KoboToolbox and community engagement sessions.'] },
    ],
    education: [{ degree: 'BA Social Sciences', institution: 'Kabul University', years: '2012 - 2016' }],
    skills: ['Project management', 'Donor reporting', 'Proposal writing', 'Grant management', 'Needs assessment', 'Community engagement', 'KoboToolbox', 'Logframe'],
    truthTitles: ['Programme Officer'],
    prefs: { locations: 'Kabul', remote: 'on-site' },
    forbiddenTraps: ['ngo-data-scientist'],
  },
  {
    label: 'nurse-kabul',
    file: 'nurse_kabul_en.pdf',
    format: 'pdf',
    language: 'en',
    fullName: 'Shabnam Wardak',
    headline: 'Registered Nurse',
    email: 'shabnam.wardak@example.org',
    phone: '+93 70 000 1107',
    location: 'Kabul, Afghanistan',
    summary: 'Registered Nurse with 5 years of emergency and ICU experience in Kabul hospitals.',
    experiences: [
      { title: 'Registered Nurse', company: 'Kabul Emergency Hospital', city: 'Kabul', start: '2021', end: 'Present', bullets: ['Provided patient care and triage in a 60-bed emergency department.', 'Administered medication and monitored vital signs for critical patients.'] },
      { title: 'Staff Nurse', company: 'Ibn Sina Clinic', city: 'Kabul', start: '2019', end: '2021', bullets: ['Delivered wound care and infection control on the surgical ward.'] },
    ],
    education: [{ degree: 'BSc Nursing', institution: 'Kabul University of Medical Sciences', years: '2015 - 2019' }],
    skills: ['Patient care', 'Triage', 'Vital signs monitoring', 'Medication administration', 'Infection control', 'Wound care', 'BLS', 'EMR'],
    truthTitles: ['Registered Nurse'],
    prefs: { locations: 'Kabul', remote: 'on-site' },
  },
  {
    label: 'product-manager-fa',
    file: 'product_manager_fa.docx',
    format: 'docx',
    language: 'fa',
    fullName: 'سارا محمدی',
    headline: 'مدیر محصول ارشد',
    email: 'sara.mohammadi@example.com',
    phone: '+93 70 000 1108',
    location: 'کابل، افغانستان',
    summary: 'مدیر محصول با ۶ سال تجربه در طراحی نقشه راه محصول، تحقیقات کاربر و اجرای اسکرام در تیم‌های نرم‌افزاری.',
    experiences: [
      { title: 'مدیر محصول', company: 'شرکت نرم‌افزاری آریا', city: 'کابل', start: '۱۳۹۹', end: 'اکنون', bullets: ['مدیریت نقشه راه محصول پرداخت موبایلی برای ۲۰۰ هزار کاربر.', 'اجرای آزمون A/B و تحلیل داده محصول با تیم مهندسی.'] },
      { title: 'مالک محصول', company: 'استارتاپ پامیر', city: 'کابل', start: '۱۳۹۶', end: '۱۳۹۹', bullets: ['هدایت تیم اسکرام و اولویت‌بندی بک‌لاگ در Jira.'] },
    ],
    education: [{ degree: 'کارشناسی مهندسی کامپیوتر', institution: 'دانشگاه کابل', years: '۱۳۹۰ تا ۱۳۹۴' }],
    skills: ['نقشه راه محصول', 'تحقیقات کاربر', 'اسکرام', 'Agile', 'Jira', 'A/B testing', 'تحلیل داده محصول', 'مدیریت ذی‌نفعان'],
    truthTitles: ['Product Manager'],
    prefs: { locations: 'Remote', remote: 'remote' },
    forbiddenTraps: ['off-family-noise'],
  },
  {
    label: 'devops',
    file: 'devops_en.pdf',
    format: 'pdf',
    language: 'en',
    fullName: 'Jawid Popal',
    headline: 'DevOps Engineer',
    email: 'jawid.popal@example.com',
    phone: '+93 70 000 1109',
    location: 'Kabul, Afghanistan',
    summary: 'DevOps Engineer running Kubernetes, Terraform and AWS infrastructure with strong CI/CD and observability practice.',
    experiences: [
      { title: 'DevOps Engineer', company: 'Kabul Cloud Services', city: 'Remote', start: '2020', end: 'Present', bullets: ['Operated multi-region Kubernetes clusters with Terraform and Helm on AWS.', 'Built CI/CD pipelines and Prometheus alerting.'] },
      { title: 'Linux System Administrator', company: 'Afghan Telecom', city: 'Kabul', start: '2017', end: '2020', bullets: ['Managed Linux servers and Docker deployments.'] },
    ],
    education: [{ degree: 'BSc Computer Science', institution: 'Kabul Polytechnic University', years: '2013 - 2017' }],
    skills: ['Kubernetes', 'Terraform', 'AWS', 'Docker', 'Linux', 'CI/CD', 'Prometheus', 'Helm'],
    truthTitles: ['DevOps Engineer'],
    prefs: { locations: 'Remote', remote: 'remote' },
    forbiddenTraps: ['off-family-noise'],
  },
  {
    label: 'designer',
    file: 'product_designer_en.docx',
    format: 'docx',
    language: 'en',
    fullName: 'Lida Barakzai',
    headline: 'Product Designer',
    email: 'lida.barakzai@example.com',
    phone: '+93 70 000 1110',
    location: 'Kabul, Afghanistan',
    summary: 'Product Designer crafting research-driven web and mobile experiences, from discovery to polished UI in Figma.',
    experiences: [
      { title: 'Product Designer', company: 'Lapis Studio', city: 'Remote', start: '2021', end: 'Present', bullets: ['Designed onboarding flows that raised activation by 18% using Figma prototypes.', 'Ran usability testing and maintained the design system.'] },
      { title: 'UI Designer', company: 'Kabul Creative', city: 'Kabul', start: '2018', end: '2021', bullets: ['Produced wireframes and visual design for client apps.'] },
    ],
    education: [{ degree: 'BFA Graphic Design', institution: 'Kabul University', years: '2014 - 2018' }],
    skills: ['Figma', 'User research', 'Prototyping', 'Design systems', 'Wireframing', 'Usability testing'],
    truthTitles: ['Product Designer'],
    prefs: { locations: 'Remote', remote: 'remote' },
    forbiddenTraps: ['off-family-noise'],
  },
];
