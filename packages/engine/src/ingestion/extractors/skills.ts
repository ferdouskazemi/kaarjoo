import { SkillItem } from '@kaarjoo/shared';
import { joinWrappedLines } from './wrappedLines.js';

export interface CanonicalSkill {
  escoId: string;
  canonicalName: string;
  category: string;
  aliases: string[];
}

export const CANONICAL_SKILLS_TAXONOMY: CanonicalSkill[] = [
  // Software & Frontend/Backend/Cloud
  { escoId: 'esco_js', canonicalName: 'JavaScript', category: 'Programming Languages', aliases: ['javascript', 'js', 'جاوااسکریپت'] },
  { escoId: 'esco_ts', canonicalName: 'TypeScript', category: 'Programming Languages', aliases: ['typescript', 'ts', 'تایپ‌اسکریپت'] },
  { escoId: 'esco_py', canonicalName: 'Python', category: 'Programming Languages', aliases: ['python', 'py', 'پایتون', 'python3'] },
  { escoId: 'esco_react', canonicalName: 'React', category: 'Frontend Frameworks', aliases: ['react', 'react.js', 'reactjs', 'ری‌اکت', 'ری‌اکت‌جی‌اس'] },
  { escoId: 'esco_angular', canonicalName: 'Angular', category: 'Frontend Frameworks', aliases: ['angular', 'angularjs', 'angular.js', 'انگولار'] },
  { escoId: 'esco_vue', canonicalName: 'Vue.js', category: 'Frontend Frameworks', aliases: ['vue', 'vue.js', 'vuejs', 'ویو'] },
  { escoId: 'esco_node', canonicalName: 'Node.js', category: 'Backend Frameworks', aliases: ['node', 'node.js', 'nodejs', 'نود', 'نودجی‌اس'] },
  { escoId: 'esco_pg', canonicalName: 'PostgreSQL', category: 'Databases', aliases: ['postgresql', 'postgres', 'پستگرس'] },
  { escoId: 'esco_sqlite', canonicalName: 'SQLite', category: 'Databases', aliases: ['sqlite', 'اس‌کیولایت'] },
  { escoId: 'esco_docker', canonicalName: 'Docker', category: 'DevOps & Tools', aliases: ['docker', 'داکر'] },
  { escoId: 'esco_k8s', canonicalName: 'Kubernetes', category: 'DevOps & Tools', aliases: ['kubernetes', 'k8s', 'کوبرنتیز'] },
  { escoId: 'esco_git', canonicalName: 'Git', category: 'DevOps & Tools', aliases: ['git', 'گیت'] },
  { escoId: 'esco_rust', canonicalName: 'Rust', category: 'Programming Languages', aliases: ['rust', 'راست'] },
  { escoId: 'esco_go', canonicalName: 'Go', category: 'Programming Languages', aliases: ['go', 'golang', 'گو'] },
  { escoId: 'esco_kafka', canonicalName: 'Apache Kafka', category: 'Distributed Systems', aliases: ['kafka', 'apache kafka', 'کافکا'] },
  { escoId: 'esco_redis', canonicalName: 'Redis', category: 'Databases', aliases: ['redis', 'ردیس'] },
  { escoId: 'esco_pytorch', canonicalName: 'PyTorch', category: 'AI & Machine Learning', aliases: ['pytorch', 'پای‌تورچ'] },
  { escoId: 'esco_hf', canonicalName: 'Hugging Face', category: 'AI & Machine Learning', aliases: ['hugging face', 'huggingface', 'transformers'] },
  { escoId: 'esco_rag', canonicalName: 'RAG', category: 'AI & Machine Learning', aliases: ['rag', 'retrieval augmented generation', 'langchain', 'llm fine-tuning'] },
  { escoId: 'esco_aws', canonicalName: 'AWS', category: 'Cloud Platforms', aliases: ['aws', 'amazon web services'] },
  { escoId: 'esco_terraform', canonicalName: 'Terraform', category: 'DevOps & Tools', aliases: ['terraform'] },
  { escoId: 'esco_linux', canonicalName: 'Linux', category: 'Systems', aliases: ['linux', 'ubuntu', 'لینوکس'] },
  { escoId: 'esco_cicd', canonicalName: 'CI/CD', category: 'DevOps & Tools', aliases: ['ci/cd', 'github actions', 'gitlab ci'] },
  { escoId: 'esco_sql', canonicalName: 'SQL', category: 'Databases', aliases: ['sql'] },
  { escoId: 'esco_nextjs', canonicalName: 'Next.js', category: 'Frontend Frameworks', aliases: ['next.js', 'nextjs'] },
  { escoId: 'esco_tailwind', canonicalName: 'Tailwind CSS', category: 'Frontend Frameworks', aliases: ['tailwind css', 'tailwindcss', 'tailwind'] },
  { escoId: 'esco_graphql', canonicalName: 'GraphQL', category: 'Backend Frameworks', aliases: ['graphql'] },
  { escoId: 'esco_rest', canonicalName: 'REST APIs', category: 'Backend Frameworks', aliases: ['rest apis', 'rest api', 'restful'] },
  { escoId: 'esco_playwright', canonicalName: 'Playwright', category: 'Testing', aliases: ['playwright'] },
  { escoId: 'esco_vitest', canonicalName: 'Vitest', category: 'Testing', aliases: ['vitest'] },
  { escoId: 'esco_java', canonicalName: 'Java', category: 'Programming Languages', aliases: ['java', 'جاوا'] },
  { escoId: 'esco_spring', canonicalName: 'Spring Boot', category: 'Backend Frameworks', aliases: ['spring boot', 'spring'] },
  { escoId: 'esco_flutter', canonicalName: 'Flutter', category: 'Mobile', aliases: ['flutter', 'فلاتر'] },
  { escoId: 'esco_kotlin', canonicalName: 'Kotlin', category: 'Programming Languages', aliases: ['kotlin', 'کاتلین'] },
  { escoId: 'esco_figma', canonicalName: 'Figma', category: 'Design', aliases: ['figma', 'فیگما'] },
  { escoId: 'esco_agile', canonicalName: 'Agile', category: 'Methodology', aliases: ['agile', 'scrum', 'اجایل', 'اسکرام'] },
  { escoId: 'esco_sec', canonicalName: 'Cybersecurity', category: 'Security', aliases: ['cybersecurity', 'appsec', 'penetration testing'] },
  { escoId: 'esco_tauri', canonicalName: 'Tauri', category: 'Desktop', aliases: ['tauri'] },
  { escoId: 'esco_cpp', canonicalName: 'C++', category: 'Programming Languages', aliases: ['c++'] },
  { escoId: 'esco_nlp', canonicalName: 'NLP', category: 'AI & Machine Learning', aliases: ['nlp', 'natural language processing', 'پردازش زبان طبیعی'] },
  { escoId: 'esco_microservices', canonicalName: 'Microservices', category: 'Architecture', aliases: ['microservices', 'میکروسرویس'] },
  { escoId: 'esco_mysql', canonicalName: 'MySQL', category: 'Databases', aliases: ['mysql'] },
  { escoId: 'esco_redux', canonicalName: 'Redux', category: 'Frontend Frameworks', aliases: ['redux'] },
  { escoId: 'esco_html', canonicalName: 'HTML', category: 'Frontend Frameworks', aliases: ['html', 'html5'] },
  { escoId: 'esco_css', canonicalName: 'CSS', category: 'Frontend Frameworks', aliases: ['css', 'css3'] },
  { escoId: 'esco_bootstrap', canonicalName: 'Bootstrap', category: 'Frontend Frameworks', aliases: ['bootstrap'] },
  { escoId: 'esco_wordpress', canonicalName: 'WordPress', category: 'CMS', aliases: ['wordpress'] },
  { escoId: 'esco_shopify', canonicalName: 'Shopify', category: 'CMS', aliases: ['shopify'] },
  { escoId: 'esco_azure', canonicalName: 'Microsoft Azure', category: 'Cloud Platforms', aliases: ['microsoft azure', 'azure'] },
  { escoId: 'esco_hubspot', canonicalName: 'HubSpot', category: 'Platforms', aliases: ['hubspot'] },
  { escoId: 'esco_chartjs', canonicalName: 'Chart.js', category: 'Frontend Frameworks', aliases: ['chart.js', 'chartjs'] },

  // Finance & Accounting (ESCO)
  { escoId: 'esco_ifrs', canonicalName: 'IFRS', category: 'Finance & Accounting', aliases: ['ifrs', 'international financial reporting standards', 'استانداردهای بین‌المللی گزارشگری مالی'] },
  { escoId: 'esco_gaap', canonicalName: 'GAAP', category: 'Finance & Accounting', aliases: ['gaap', 'us gaap'] },
  { escoId: 'esco_quickbooks', canonicalName: 'QuickBooks', category: 'Finance & Accounting', aliases: ['quickbooks', 'کوئیک‌بوکس'] },
  { escoId: 'esco_excel', canonicalName: 'Microsoft Excel', category: 'Finance & Accounting', aliases: ['microsoft excel', 'excel', 'ms excel', 'اکسل'] },
  { escoId: 'esco_budgeting', canonicalName: 'Budgeting', category: 'Finance & Accounting', aliases: ['budgeting', 'budget management', 'بودجه‌بندی', 'مدیریت بودجه'] },
  { escoId: 'esco_financial_reporting', canonicalName: 'Financial Reporting', category: 'Finance & Accounting', aliases: ['financial reporting', 'financial statements', 'گزارشگری مالی', 'صورت‌های مالی'] },
  { escoId: 'esco_auditing', canonicalName: 'Auditing', category: 'Finance & Accounting', aliases: ['auditing', 'internal audit', 'external audit', 'حسابرسی'] },
  { escoId: 'esco_bookkeeping', canonicalName: 'Bookkeeping', category: 'Finance & Accounting', aliases: ['bookkeeping', 'general ledger', 'دفترداری', 'دفتر کل'] },
  { escoId: 'esco_ap_ar', canonicalName: 'Accounts Payable & Receivable', category: 'Finance & Accounting', aliases: ['accounts payable', 'accounts receivable', 'ap/ar', 'حساب‌های پرداختنی', 'حساب‌های دریافتنی'] },
  { escoId: 'esco_payroll', canonicalName: 'Payroll', category: 'Finance & Accounting', aliases: ['payroll', 'payroll processing', 'حقوق و دستمزد'] },
  { escoId: 'esco_reconciliation', canonicalName: 'Bank Reconciliation', category: 'Finance & Accounting', aliases: ['bank reconciliation', 'reconciliation', 'مغایرت‌گیری بانکی'] },
  { escoId: 'esco_taxation', canonicalName: 'Tax Compliance', category: 'Finance & Accounting', aliases: ['tax compliance', 'taxation', 'tax accounting', 'مالیات'] },
  { escoId: 'esco_sap', canonicalName: 'SAP', category: 'Finance & Accounting', aliases: ['sap', 'sap fico', 'sap erp'] },
  { escoId: 'esco_xero', canonicalName: 'Xero', category: 'Finance & Accounting', aliases: ['xero', 'sage'] },

  // Health & Nursing (ESCO)
  { escoId: 'esco_patient_care', canonicalName: 'Patient Care', category: 'Health & Nursing', aliases: ['patient care', 'clinical care', 'مراقبت از بیمار'] },
  { escoId: 'esco_triage', canonicalName: 'Triage', category: 'Health & Nursing', aliases: ['triage', 'emergency triage', 'تریاژ'] },
  { escoId: 'esco_emr', canonicalName: 'EMR / EHR', category: 'Health & Nursing', aliases: ['emr', 'ehr', 'electronic medical records', 'پرونده الکترونیک سلامت'] },
  { escoId: 'esco_vital_signs', canonicalName: 'Vital Signs Monitoring', category: 'Health & Nursing', aliases: ['vital signs', 'vital signs monitoring', 'علائم حیاتی'] },
  { escoId: 'esco_icu', canonicalName: 'ICU / Critical Care', category: 'Health & Nursing', aliases: ['icu', 'critical care', 'مراقبت‌های ویژه'] },
  { escoId: 'esco_medication_admin', canonicalName: 'Medication Administration', category: 'Health & Nursing', aliases: ['medication administration', 'iv therapy', 'pharmacology', 'تزریقات و دارو'] },
  { escoId: 'esco_wound_care', canonicalName: 'Wound Care', category: 'Health & Nursing', aliases: ['wound care', 'پانسمان و مراقبت زخم'] },
  { escoId: 'esco_bls_acls', canonicalName: 'BLS / ACLS / CPR', category: 'Health & Nursing', aliases: ['bls', 'acls', 'cpr', 'basic life support', 'احیای قلبی'] },
  { escoId: 'esco_infection_control', canonicalName: 'Infection Control', category: 'Health & Nursing', aliases: ['infection control', 'کنترل عفونت'] },

  // NGO, Humanitarian & M&E (ESCO)
  { escoId: 'esco_me', canonicalName: 'Monitoring & Evaluation (M&E)', category: 'NGO & Humanitarian', aliases: ['m&e', 'meal', 'monitoring & evaluation', 'monitoring and evaluation', 'نظارت و ارزیابی'] },
  { escoId: 'esco_kobotoolbox', canonicalName: 'KoboToolbox', category: 'NGO & Humanitarian', aliases: ['kobotoolbox', 'kobo toolbox', 'odk'] },
  { escoId: 'esco_grant_mgmt', canonicalName: 'Grant Management', category: 'NGO & Humanitarian', aliases: ['grant management', 'donor reporting', 'usaid compliance', 'مدیریت گرنت'] },
  { escoId: 'esco_logframe', canonicalName: 'Logframe & Proposal Writing', category: 'NGO & Humanitarian', aliases: ['logframe', 'proposal writing', 'project cycle management', 'پروپوزال‌نویسی'] },
  { escoId: 'esco_needs_assessment', canonicalName: 'Needs Assessment', category: 'NGO & Humanitarian', aliases: ['needs assessment', 'field coordination', 'نیازسنجی'] },
  { escoId: 'esco_dhis2', canonicalName: 'DHIS2', category: 'NGO & Humanitarian', aliases: ['dhis2', 'spss', 'power bi', 'gis'] },

  // Admin, Sales, Design & Education (ESCO)
  { escoId: 'esco_ms_office', canonicalName: 'Microsoft Office', category: 'Administration', aliases: ['microsoft office', 'ms office', 'word', 'powerpoint', 'آفیس'] },
  { escoId: 'esco_data_entry', canonicalName: 'Data Entry', category: 'Administration', aliases: ['data entry', 'records management', 'ورود اطلاعات'] },
  { escoId: 'esco_crm', canonicalName: 'CRM', category: 'Sales & Marketing', aliases: ['crm', 'salesforce', 'pipedrive'] },
  { escoId: 'esco_b2b_sales', canonicalName: 'Account Management', category: 'Sales & Marketing', aliases: ['account management', 'lead generation', 'business development', 'فروش'] },
  { escoId: 'esco_adobe_creative', canonicalName: 'Adobe Creative Suite', category: 'Design', aliases: ['photoshop', 'illustrator', 'indesign', 'adobe xd', 'فتوشاپ', 'ایلاستریتور'] },
  { escoId: 'esco_ui_ux', canonicalName: 'UI/UX Design', category: 'Design', aliases: ['ui/ux', 'ui/ux design', 'ux research', 'wireframing', 'prototyping', 'طراحی رابط کاربری'] },
  // Web marketing tools (the owner's résumé, 2026-12-02: "SEO Improvement", "GTM", "Google Analytics")
  { escoId: 'esco_seo', canonicalName: 'SEO', category: 'Sales & Marketing', aliases: ['seo', 'search engine optimization', 'search engine optimisation', 'سئو'] },
  { escoId: 'esco_gtm', canonicalName: 'Google Tag Manager', category: 'Sales & Marketing', aliases: ['google tag manager', 'gtm'] },
  { escoId: 'esco_google_analytics', canonicalName: 'Google Analytics', category: 'Sales & Marketing', aliases: ['google analytics', 'ga4'] },
  { escoId: 'esco_ms_teams', canonicalName: 'Microsoft Teams', category: 'Administration', aliases: ['microsoft teams', 'ms teams', 'ms team'] },
  { escoId: 'esco_chrome_ext', canonicalName: 'Chrome Extensions', category: 'Frontend Frameworks', aliases: ['chrome extension', 'chrome extensions', 'chrome extension development', 'browser extension', 'browser extensions'] },
  { escoId: 'esco_curriculum', canonicalName: 'Curriculum Development', category: 'Education', aliases: ['curriculum development', 'lesson planning', 'classroom management', 'آموزش و تدریس', 'طراحی برنامه درسی'] },
];

const NON_SKILL_NOISE_REGEX = /^(?:none|n\/a|skills?|technical\s*skills?|soft\s*skills?|core\s*competencies|مهارت[‌\s]*ها(?:ی\s*(?:تخصصی|فنی|نرم))?)$/i;

function normalizeForLookup(token: string): string {
  return token
    .toLowerCase()
    .replace(/[\u200c\u200b]/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitExplicitSkillLine(line: string): string[] {
  // Strip optional leading bullet and label prefix ("Technical Skills: IFRS, Excel")
  let cleaned = line.replace(/^[-*•·–—]\s*/, '').trim();
  cleaned = cleaned.replace(/^[^:：]{2,30}[:：]\s*/, '').trim();
  if (!cleaned) return [];

  // Split by comma, Arabic comma, semicolon, pipe, tab, or middot — preserving CI/CD, UI/UX, M&E, EMR/EHR
  const rawTokens = cleaned.split(/[,،;|•·\t]+/);
  return rawTokens
    .map((tok) =>
      tok
        .replace(/\((?:advanced|intermediate|beginner|basic|fluent|native|proficient|\d+\+?\s*years?)\)/gi, '')
        .replace(/^[-*•·\s]+|[-*•·\s]+$/g, '')
        .trim()
    )
    .filter((tok) => {
      if (tok.length < 2 || tok.length > 50) return false;
      if (NON_SKILL_NOISE_REGEX.test(tok)) return false;
      if (/^[\d\u06F0-\u06F9\u0660-\u0669\s/%.-]+$/.test(tok)) return false;
      if (/@/.test(tok) || /^https?:\/\//i.test(tok)) return false;
      if (tok.split(/\s+/).length > 5) return false;
      return true;
    });
}

export function extractSkills(rawText: string, explicitSkillsLines?: string[]): SkillItem[] {
  if (!rawText.trim() && (!explicitSkillsLines || explicitSkillsLines.length === 0)) return [];
  // "…, Git, Google" / "Tag Manager, Microsoft Teams, …" is one list with "Google Tag Manager" in it.
  const text = joinWrappedLines(rawText.split(/\r?\n/)).join('\n');

  const lowerText = normalizeForLookup(text);
  const matchedSkills: SkillItem[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();

  const addSkill = (item: SkillItem) => {
    const normName = normalizeForLookup(item.name);
    // "Map Box" and "MapBox", "Next JS" and "Next.js" are one skill.
    const compact = normName.replace(/[\s.\-_]+/g, '');
    if (seenIds.has(item.escoId || item.id) || seenNames.has(normName) || seenNames.has(compact)) return;
    if (item.escoId) seenIds.add(item.escoId);
    seenNames.add(normName);
    seenNames.add(compact);
    matchedSkills.push(item);
  };

  // 1. Dictionary matching across full text for canonical normalization
  for (const skill of CANONICAL_SKILLS_TAXONOMY) {
    let isMatched = false;

    for (const alias of skill.aliases) {
      const normAlias = normalizeForLookup(alias);
      const escaped = normAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?:^|[^a-zA-Z0-9_\u0600-\u06FF])${escaped}(?:$|[^a-zA-Z0-9_\u0600-\u06FF])`, 'i');

      if (regex.test(lowerText)) {
        isMatched = true;
        break;
      }
    }

    if (isMatched) {
      addSkill({
        id: `skill_${skill.escoId}`,
        name: skill.canonicalName,
        escoId: skill.escoId,
        category: skill.category,
      });
    }
  }

  // 2. Accept EVERY explicit item inside an explicit SKILLS / مهارت‌ها section, using dictionary only for normalization
  if (explicitSkillsLines && explicitSkillsLines.length > 0) {
    for (const line of explicitSkillsLines) {
      for (const token of splitExplicitSkillLine(line)) {
        const normTok = normalizeForLookup(token);
        const canonical = CANONICAL_SKILLS_TAXONOMY.find(
          (sk) => normalizeForLookup(sk.canonicalName) === normTok || sk.aliases.some((a) => normalizeForLookup(a) === normTok)
        );
        if (canonical) {
          addSkill({
            id: `skill_${canonical.escoId}`,
            name: canonical.canonicalName,
            escoId: canonical.escoId,
            category: canonical.category,
          });
        } else {
          const slug = normTok.replace(/[^a-z0-9\u0600-\u06ff]+/g, '_').replace(/^_|_$/g, '');
          if (slug) {
            addSkill({
              id: `skill_custom_${slug}`,
              name: token,
              category: 'Domain Skill',
            });
          }
        }
      }
    }
  }

  // 3. A skill list outside the skills section ("Platform: HubSpot, Hotjar, GTM, Map Box, Chart.js"):
  // when at least two of its items are known skills, the rest are skills too (resume-matcher's
  // restore_skills_from_markdown). The owner's r\u00e9sum\u00e9 lost Hotjar, GTM and Mapbox this way.
  const explicit = new Set((explicitSkillsLines ?? []).map((l) => l.trim()));
  for (const line of text.split(/\r?\n/)) {
    if (explicit.has(line.trim())) continue;
    // "Web Design: Tailwind Css, Shadcn UI, Motions" in a r\u00e9sum\u00e9 without a SKILLS heading: a line
    // labelled as a kind of skill is a skill list however few of its items are known.
    const labelled = SKILL_LIST_LABEL.test(line.trim()) && !listsSpokenLanguages(line);
    const tokens = skillListTokens(line, labelled ? 1 : 3)?.flatMap(splitKnownPair);
    if (!tokens || tokens.length === 0) continue;
    const known = tokens.map((t) => canonicalFor(t));
    if (!labelled && known.filter(Boolean).length < 2) continue;
    tokens.forEach((token, i) => {
      const canonical = known[i];
      if (canonical) {
        addSkill({ id: `skill_${canonical.escoId}`, name: canonical.canonicalName, escoId: canonical.escoId, category: canonical.category });
        return;
      }
      const slug = normalizeForLookup(token).replace(/[^a-z0-9\u0600-\u06ff]+/g, '_').replace(/^_|_$/g, '');
      if (slug) addSkill({ id: `skill_custom_${slug}`, name: token, category: 'Domain Skill' });
    });
  }

  // A one-word item the dictionary does not know, inside a longer skill ("Analytics" next to
  // "Google Analytics"), is that skill written short.
  const names = matchedSkills.map((s) => normalizeForLookup(s.name));
  return matchedSkills.filter((s, i) => {
    if (s.escoId || /\s/.test(names[i])) return true;
    return !names.some((other, j) => j !== i && other.split(/\s+/).length > 1 && other.split(/\s+/).includes(names[i]));
  });
}

function canonicalFor(token: string): CanonicalSkill | undefined {
  const norm = normalizeForLookup(token);
  return CANONICAL_SKILLS_TAXONOMY.find((sk) => normalizeForLookup(sk.canonicalName) === norm || sk.aliases.some((a) => normalizeForLookup(a) === norm));
}

/** "Frameworks:", "Cloud Technologies:", "Tools:", "Platform:": a line naming a kind of skill. */
const SKILL_LIST_LABEL =
  /^(?:(?:programming\s+|coding\s+)?languages|frameworks?(?:\s*(?:&|and)\s*libraries)?|libraries|databases?|cloud(?:\s+(?:technologies|platforms|services))?|platforms?|web\s+(?:design|development)|front[- ]?end|back[- ]?end|sdlc|methodolog(?:y|ies)|tools?(?:\s*(?:&|and)\s*technologies)?|technologies|tech(?:nical)?\s+stack|stack|devops|testing|design\s+tools|cms|version\s+control)\s*[:\uff1a]/i;

const SPOKEN_LANGUAGES =
  /\b(?:english|persian|farsi|dari|pashto|pashtu|arabic|french|german|spanish|urdu|turkish|russian|chinese|mandarin|hindi|italian|japanese|korean|portuguese|uzbek|tajik|dutch|swedish)\b|\u0627\u0646\u06af\u0644\u06cc\u0633\u06cc|\u0641\u0627\u0631\u0633\u06cc|\u062f\u0631\u06cc|\u067e\u0634\u062a\u0648|\u0639\u0631\u0628\u06cc/i;

/** "Languages: English, Dari" lists spoken languages, not programming languages. */
function listsSpokenLanguages(line: string): boolean {
  return /^languages\s*[:\uff1a]/i.test(line.trim()) && SPOKEN_LANGUAGES.test(line);
}

/** "Typescript/JavaScript" is two known skills; "CI/CD" and "UI/UX" stay one. */
function splitKnownPair(token: string): string[] {
  if (!token.includes('/') || canonicalFor(token)) return [token];
  const parts = token.split('/').map((p) => p.trim()).filter(Boolean);
  return parts.length > 1 && parts.every((p) => canonicalFor(p)) ? parts : [token];
}

/** The items of a line that reads as a list of short names (3+ items, none a sentence), or null. */
function skillListTokens(line: string, minItems = 3): string[] | null {
  const trimmed = line.trim();
  if (minItems > 1 && !/[,\u060c;|\u2022\u00b7]/.test(trimmed)) return null;
  const tokens = splitExplicitSkillLine(trimmed)
    .flatMap((t) => t.split(/\s+&\s+/))
    .map((t) => t.replace(/[.]+$/, '').trim())
    .filter(Boolean);
  // A long item ("Shopify Admin and Theme Editor") is left out; too many of them and it is prose.
  const short = tokens.filter((t) => t.length <= 30 && t.split(/\s+/).length <= 4);
  if (short.length < minItems || short.length < tokens.length * (2 / 3)) return null;
  return short;
}
