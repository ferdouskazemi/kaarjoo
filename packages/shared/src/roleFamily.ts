export type RoleFamily =
  | 'frontend'
  | 'backend'
  | 'fullstack'
  | 'devops'
  | 'mobile'
  | 'qa'
  | 'engineering'
  | 'design'
  | 'data'
  | 'product'
  | 'finance'
  | 'health'
  | 'sales'
  | 'operations'
  | 'education'
  | 'ngo_programme'
  | 'hr'
  | 'legal'
  | 'marketing'
  | 'admin'
  | 'customer_service'
  | 'public_sector'
  | 'hospitality_retail'
  | 'trades'
  | 'security'
  | 'other';

const FAMILY_RULES: Array<{ family: RoleFamily; pattern: RegExp }> = [
  {
    family: 'health',
    pattern:
      /\b(registered nurse|nurse|nursing|physician|doctor|medical|clinical|pharmacist|pharmacy|therapist|surgeon|healthcare|dentist|dental|midwife|caregiver|care (?:assistant|worker|aide)|home health|psychologist|counsell?or|social worker|paramedic|emt|radiograph\w*|sonograph\w*|lab(?:oratory)? (?:technician|scientist)|phlebotomist|veterinar\w*|optometrist|dietitian|nutritionist|physiotherapist|public health|epidemiologist|vaccinator)\b/i,
  },
  {
    family: 'finance',
    pattern:
      /\b(accountant|accounting|bookkeeper|auditor|financial analyst|finance|controller|treasurer|payroll|tax specialist|cpa|cfo|grants? accountant|finance officer|bank(?:ing)?|teller|loan officer|underwriter|actuar\w*|insurance|credit analyst|investment analyst|financial advisor)\b/i,
  },
  {
    family: 'sales',
    pattern:
      /\b(sales development|sdr|bdr|account executive|sales manager|sales representative|business development|inside sales|revenue|customer success|solutions? (?:architect|engineer|consultant)|sales engineer|pre-?sales|field engineer(?:ing)?|forward deployed|technical account manager|commercial solutions)\b/i,
  },
  {
    family: 'education',
    pattern:
      /\b(teacher|lecturer|professor|instructor|tutor|curriculum|academic|school principal|vice principal|headmaster|dean|educator|trainer|education specialist|education officer|education coordinator|teaching assistant|early childhood|childcare|nanny|librarian)\b/i,
  },
  {
    family: 'public_sector',
    pattern:
      /\b(government|public sector|civil servant|civil service|policy (?:officer|analyst|advis[eo]r)|public policy|public administration|municipal|ministry|diplomat|consular|customs officer|police|firefighter|city planner|urban planner|immigration officer|tax officer)\b/i,
  },
  {
    family: 'ngo_programme',
    pattern:
      /\b(programme officer|program officer|program coordinator|programme coordinator|program manager|programme manager|ngo|humanitarian|grant manager|m&e|meal|monitoring(?:,| and)? evaluation|field coordinator|protection officer|livelihood)\b/i,
  },
  {
    family: 'security',
    pattern: /(?<!information |cyber |it |network |cloud |application )\b(security (?:guard|officer|supervisor)|loss prevention|bodyguard|watchman|gatekeeper)\b/i,
  },
  {
    family: 'hospitality_retail',
    pattern:
      /\b(cashier|barista|chef|cook|waiter|waitress|bartender|housekeep\w*|hotel|restaurant|retail|store manager|sales associate|shop assistant|merchandiser|front desk agent|catering|baker)\b/i,
  },
  {
    family: 'customer_service',
    pattern:
      /\b(customer service|customer support|customer care|support (?:specialist|agent|representative)|call cent(?:er|re)|contact cent(?:er|re)|client services|help ?desk|technical support|service desk)\b/i,
  },
  {
    family: 'admin',
    pattern:
      /\b(administrative|admin(?:istration)? (?:assistant|officer|coordinator)|office (?:manager|administrator|assistant)|receptionist|secretary|executive assistant|personal assistant|virtual assistant|clerk|data entry|front desk|translator|interpreter)\b/i,
  },
  {
    family: 'trades',
    pattern:
      /\b(electrician|plumber|carpenter|welder|mechanic|machinist|hvac|construction|foreman|installer|technician|maintenance worker|line worker|assembler|forklift|machine operator|production worker|painter|mason|tailor)\b/i,
  },
  {
    family: 'legal',
    pattern: /\b(lawyer|attorney|legal counsel|paralegal|compliance officer|solicitor|legal assistant|contracts? manager|notary|judge)\b/i,
  },
  {
    family: 'hr',
    pattern: /\b(recruiter|talent acquisition|human resources|hr manager|people partner|people ops)\b/i,
  },
  {
    family: 'marketing',
    pattern: /\b(marketing|seo|sem|growth marketer|content strategist|brand manager|copywriter|social media)\b/i,
  },
  {
    family: 'design',
    pattern: /\b(designer|ui\/ux|ux|ui designer|product design|graphic design|visual design|figma)\b/i,
  },
  {
    family: 'data',
    pattern: /\b(data scientist|data analyst|data engineer|machine learning|ml engineer|ai engineer|analytics|bi analyst)\b/i,
  },
  {
    family: 'product',
    pattern: /\b(product manager|product owner|technical product|scrum master|agile coach)\b/i,
  },
  {
    family: 'operations',
    pattern: /\b(operations manager|supply chain|logistics|procurement|warehouse|fleet|facilities|driver|delivery|courier|dispatcher|truck|inventory|purchasing|buyer|storekeeper)\b/i,
  },
  {
    family: 'devops',
    pattern: /\b(devops|sre|site reliability|platform engineer|infrastructure engineer|cloud engineer|kubernetes|devsecops)\b/i,
  },
  {
    family: 'frontend',
    pattern: /\b(frontend|front[- ]?end|ui engineer|react developer|angular developer|vue developer)\b/i,
  },
  {
    family: 'backend',
    pattern: /\b(backend|back[- ]?end|api engineer|server engineer|distributed systems|systems engineer)\b/i,
  },
  {
    family: 'fullstack',
    pattern: /\b(full[- ]?stack)\b/i,
  },
  {
    family: 'mobile',
    pattern: /\b(mobile engineer|ios developer|android developer|flutter developer|react native)\b/i,
  },
  {
    family: 'qa',
    pattern: /\b(qa|quality assurance|test automation|sdet)\b/i,
  },
  {
    family: 'engineering',
    pattern:
      /\b(software|developer|engineer|architect|programmer|web)\b/i,
  },
];

/**
 * Persian/Dari job titles. JS `\b` does not treat Persian letters as word characters, so these
 * patterns match on normalized phrases (ZWNJ -> space, Arabic yeh/kaf -> Persian) instead.
 * Order matters: specific phrases come before generic ones.
 */
const PERSIAN_FAMILY_RULES: Array<{ family: RoleFamily; pattern: RegExp }> = [
  { family: 'health', pattern: /(پرستار|پزشک|داکتر|دکتر|ماما|قابله|دندان ?پزشک|داروساز|فیزیوتراپ|روانشناس|مددکار|پیراپزشک|واکسیناتور|لابراتوار|آزمایشگاه|صحت عامه|بهداشت)/ },
  { family: 'finance', pattern: /(حسابدار|حسابرس|مدیر مالی|کارشناس مالی|مسئول مالی|افسر مالی|امور مالی|خزانه دار)/ },
  { family: 'ngo_programme', pattern: /(مسئول برنامه|افسر برنامه|هماهنگ کننده برنامه|مدیر برنامه|نظارت و ارزیابی|بشردوستانه|مسئول پروژه های انکشافی)/ },
  { family: 'education', pattern: /(معلم|آموزگار|استاد|مدرس|مربی آموزشی)/ },
  { family: 'design', pattern: /(طراح (رابط|تجربه|محصول|گرافیک|ui|ux)|طراح وب)/i },
  { family: 'product', pattern: /(مدیر محصول|مالک محصول|مدیریت محصول|اسکرام مستر)/ },
  { family: 'data', pattern: /(دانشمند داده|تحلیلگر داده|مهندس داده|یادگیری ماشین|هوش مصنوعی)/ },
  { family: 'devops', pattern: /(دواپس|دوآپس|مهندس زیرساخت|مهندس ابری)/ },
  { family: 'frontend', pattern: /(فرانت ?اند|فرانت ?ند|رابط کاربری)/ },
  { family: 'backend', pattern: /(بک ?اند|بک ?ند)/ },
  { family: 'fullstack', pattern: /(فول ?استک)/ },
  { family: 'mobile', pattern: /(اندروید|موبایل|آی ?او ?اس)/ },
  { family: 'sales', pattern: /(فروش|توسعه بازار|توسعه کسب و کار)/ },
  { family: 'marketing', pattern: /(بازاریابی|مارکتینگ|تبلیغات)/ },
  { family: 'hr', pattern: /(منابع انسانی|کارگزینی|جذب و استخدام)/ },
  { family: 'legal', pattern: /(حقوقی|وکیل|مشاور حقوقی|قاضی|سارنوال)/ },
  { family: 'public_sector', pattern: /(دولتی|وزارت|شهرداری|شاروالی|کارمند دولت|ریاست|اداره امور|مامور گمرک|پولیس|پلیس)/ },
  { family: 'security', pattern: /(نگهبان|محافظ|حراست|امنیت فزیکی)/ },
  { family: 'hospitality_retail', pattern: /(آشپز|گارسون|صندوقدار|فروشنده|هتل|رستوران|باریستا|نانوا)/ },
  { family: 'customer_service', pattern: /(پشتیبانی مشتری|خدمات مشتریان|مرکز تماس|اپراتور تلفن)/ },
  { family: 'admin', pattern: /(منشی|دستیار اداری|کارمند اداری|مدیر دفتر|متصدی پذیرش|مترجم|ترجمان|کارمند)/ },
  { family: 'trades', pattern: /(برقکار|برق کار|لوله کش|نجار|جوشکار|مکانیک|تکنیسین|خیاط|بنا|نقاش ساختمان)/ },
  { family: 'operations', pattern: /(لجستیک|تدارکات|عملیات|انبار|راننده|دریور|پیک|خریدار)/ },
  { family: 'engineering', pattern: /(مهندس نرم افزار|برنامه نویس|توسعه دهنده|مهندس کامپیوتر)/ },
];

const PERSIAN_CHAR_REGEX = /[؀-ۿ]/;

function normalizePersianTitle(title: string): string {
  return title
    .replace(/‌/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ً-ْ]/g, '')
    .replace(/[-‌]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyRoleFamily(title: string): RoleFamily {
  if (!title) return 'other';
  for (const rule of FAMILY_RULES) {
    if (rule.pattern.test(title)) {
      return rule.family;
    }
  }
  if (PERSIAN_CHAR_REGEX.test(title)) {
    const normalized = normalizePersianTitle(title);
    for (const rule of PERSIAN_FAMILY_RULES) {
      if (rule.pattern.test(normalized)) {
        return rule.family;
      }
    }
  }
  return 'other';
}

const ENGINEERING_SUBFAMILIES = new Set<RoleFamily>(['frontend', 'backend', 'fullstack', 'devops', 'mobile', 'qa', 'engineering']);

export function isRoleFamilyCompatible(
  targetTitles: string[] | undefined,
  jobTitle: string,
  strictSubfamily = false
): { compatible: boolean; profileFamilies: RoleFamily[]; jobFamily: RoleFamily } {
  const jobFamily = classifyRoleFamily(jobTitle);
  const profileFamilies = Array.from(
    new Set(
      (targetTitles || [])
        .map((t) => classifyRoleFamily(t))
        .filter((f) => f !== 'other')
    )
  );

  if (profileFamilies.length === 0) {
    return { compatible: true, profileFamilies, jobFamily };
  }
  // A title with no recognisable family (e.g. "Integrated Campaigns", "Screenwriter") is not
  // evidence of a match; callers may still accept it via sharesTargetTitleWord().
  if (jobFamily === 'other') {
    return { compatible: false, profileFamilies, jobFamily };
  }

  if (profileFamilies.includes(jobFamily)) {
    return { compatible: true, profileFamilies, jobFamily };
  }

  const compatible = profileFamilies.some((pf) => {
    if (!strictSubfamily && ENGINEERING_SUBFAMILIES.has(pf) && ENGINEERING_SUBFAMILIES.has(jobFamily)) {
      return true;
    }
    if (pf === 'engineering' && ENGINEERING_SUBFAMILIES.has(jobFamily)) return true;
    if (pf === 'fullstack' && (jobFamily === 'frontend' || jobFamily === 'backend' || jobFamily === 'engineering')) return true;
    if ((pf === 'frontend' || pf === 'backend') && (jobFamily === 'fullstack' || jobFamily === 'engineering')) return true;
    return false;
  });

  return {
    compatible,
    profileFamilies,
    jobFamily,
  };
}

export function hasWholeWordTerm(text: string, term: string): boolean {
  if (!text || !term) return false;
  const escaped = term.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!escaped) return false;
  const rx = new RegExp(`(?:^|[^a-zA-Z0-9_\\u0600-\\u06FF])${escaped}(?:$|[^a-zA-Z0-9_\\u0600-\\u06FF])`, 'i');
  return rx.test(text);
}

/** Role nouns that appear across unrelated families and so prove nothing on their own. */
const GENERIC_TITLE_WORDS =
  /^(and|the|for|with|senior|junior|lead|staff|principal|mid-level|entry-level|part-time|full-time|remote|engineer|engineering|developer|manager|officer|specialist|coordinator|assistant|associate|director|head|consultant|representative|executive|intern|i|ii|iii)$/i;

/**
 * True when the job title contains one of the target titles, or a distinctive word from one
 * (e.g. "React" or "Accountant"), ignoring generic role nouns such as "Manager" or "Engineer".
 */
export function sharesTargetTitleWord(targetTitles: string[] | undefined, jobTitle: string): boolean {
  return (targetTitles || []).some((term) => {
    if (hasWholeWordTerm(jobTitle, term)) return true;
    return term
      .split(/[\s|,/()]+/)
      .filter((w) => w.length >= 3 && !GENERIC_TITLE_WORDS.test(w))
      .some((w) => hasWholeWordTerm(jobTitle, w));
  });
}

/**
 * Shared adapter filter: filters strictly by title/role-family and location (with whole-word boundaries).
 * Does NOT filter by skills so candidates aren't dropped before ranking.
 */
export function matchesSearchTitleAndLocation(
  query: {
    titles?: string[];
    keywords?: string[];
    locations?: string[];
    remoteOnly?: boolean;
  },
  jobTitle: string,
  jobLocation?: string,
  remoteType?: string
): boolean {
  if (query.remoteOnly && remoteType && remoteType !== 'remote') {
    return false;
  }

  const titleTerms = (query.titles && query.titles.length > 0 ? query.titles : query.keywords) || [];
  if (titleTerms.length > 0) {
    const familyCheck = isRoleFamilyCompatible(titleTerms, jobTitle, true);
    const hasWordMatch = sharesTargetTitleWord(titleTerms, jobTitle);

    if (familyCheck.profileFamilies.length > 0) {
      if (!familyCheck.compatible && !hasWordMatch) return false;
      if (familyCheck.jobFamily !== 'other' && !familyCheck.compatible) return false;
    } else if (!hasWordMatch) {
      return false;
    }
  }

  const locs = (query.locations || []).map((l) => l.trim()).filter(Boolean);
  if (locs.length > 0 && jobLocation) {
    const locLower = jobLocation.toLowerCase();
    const isRemoteLoc =
      remoteType === 'remote' ||
      /\b(remote|anywhere|worldwide|global)\b/i.test(locLower);
    const wantsRemote = locs.some((l) => /\bremote\b/i.test(l));
    const matchesLoc = locs.some((l) => {
      if (hasWholeWordTerm(jobLocation, l)) return true;
      return l
        .split(/[\s,/]+/)
        .filter((part) => part.length >= 3)
        .some((part) => hasWholeWordTerm(jobLocation, part));
    });
    if (!matchesLoc && !(isRemoteLoc && (wantsRemote || !query.remoteOnly))) {
      return false;
    }
  }

  return true;
}
