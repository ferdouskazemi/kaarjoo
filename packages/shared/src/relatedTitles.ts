import { classifyRoleFamily } from './roleFamily.js';

/**
 * Other ways employers write the same job (AIHawk's "title search plan", made deterministic so it
 * costs nothing on a CPU-only computer, 2026-12-02). Keyword-searched boards (Himalayas, Jobicy,
 * Hacker News, EURES) find more with them, and a Persian/Dari title gets English equivalents.
 * A related title is only used when it is in the same role family as the user's own title, so a
 * front-end search never widens into back-end roles.
 */
const RULES: Array<{ pattern: RegExp; titles: string[] }> = [
  { pattern: /front[- ]?end|react|vue|angular|فرانت/i, titles: ['Frontend Developer', 'Frontend Engineer', 'React Developer'] },
  { pattern: /back[- ]?end|بک ?اند/i, titles: ['Backend Developer', 'Backend Engineer'] },
  { pattern: /full[- ]?stack|فول ?استک/i, titles: ['Full Stack Developer', 'Full Stack Engineer'] },
  { pattern: /mobile|android|\bios\b|flutter|react native|اندروید|موبایل/i, titles: ['Mobile Developer', 'Android Developer', 'iOS Developer'] },
  { pattern: /devops|\bsre\b|site reliability|دواپس/i, titles: ['DevOps Engineer', 'Site Reliability Engineer', 'Cloud Engineer'] },
  { pattern: /\bqa\b|quality assurance|test automation|\bsdet\b/i, titles: ['QA Engineer', 'Test Automation Engineer'] },
  { pattern: /data analyst|bi analyst|تحلیلگر داده/i, titles: ['Data Analyst', 'Business Intelligence Analyst'] },
  { pattern: /data scien|machine learning|دانشمند داده|یادگیری ماشین/i, titles: ['Data Scientist', 'Machine Learning Engineer'] },
  { pattern: /wordpress|webflow|shopify|وردپرس/i, titles: ['Web Designer', 'WordPress Designer', 'WordPress Developer'] },
  { pattern: /graphic design|visual design|طراح گرافیک/i, titles: ['Graphic Designer', 'Visual Designer'] },
  { pattern: /product design|ux|ui\/ux|ui designer|web designer|طراح (رابط|تجربه|محصول|وب)/i, titles: ['Product Designer', 'UX Designer', 'UI Designer'] },
  { pattern: /product manager|product owner|مدیر محصول|مالک محصول/i, titles: ['Product Manager', 'Product Owner'] },
  { pattern: /marketing|seo|بازاریابی|مارکتینگ/i, titles: ['Digital Marketing Specialist', 'Marketing Manager'] },
  { pattern: /sales|account executive|business development|فروش/i, titles: ['Sales Representative', 'Account Executive'] },
  { pattern: /accountant|accounting|bookkeep|حسابدار/i, titles: ['Accountant', 'Finance Officer', 'Bookkeeper'] },
  { pattern: /finance officer|financial analyst|مالی/i, titles: ['Finance Officer', 'Financial Analyst'] },
  { pattern: /nurse|nursing|پرستار/i, titles: ['Registered Nurse', 'Staff Nurse'] },
  { pattern: /doctor|physician|medical officer|داکتر|پزشک/i, titles: ['Medical Doctor', 'Physician', 'Medical Officer'] },
  { pattern: /midwife|قابله|ماما/i, titles: ['Midwife'] },
  { pattern: /pharmac|داروساز/i, titles: ['Pharmacist'] },
  { pattern: /teacher|معلم|آموزگار/i, titles: ['Teacher', 'Instructor'] },
  { pattern: /program(?:me)? (?:officer|coordinator|manager)|project officer|مسئول برنامه|افسر برنامه|مدیر برنامه/i, titles: ['Program Officer', 'Programme Officer', 'Project Officer'] },
  { pattern: /m&e|meal|monitoring (?:and|&) evaluation|نظارت و ارزیابی/i, titles: ['Monitoring and Evaluation Officer', 'MEAL Officer'] },
  { pattern: /\bhr\b|human resources|منابع انسانی/i, titles: ['HR Officer', 'Human Resources Officer'] },
  { pattern: /recruit|talent acquisition|جذب و استخدام/i, titles: ['Recruiter', 'Talent Acquisition Specialist'] },
  { pattern: /admin|office assistant|secretary|receptionist|منشی|اداری/i, titles: ['Administrative Assistant', 'Office Assistant', 'Executive Assistant'] },
  { pattern: /customer (?:service|support|care)|support (?:specialist|agent)|پشتیبانی مشتری|خدمات مشتریان/i, titles: ['Customer Support Specialist', 'Customer Service Representative'] },
  { pattern: /policy|public administration|دولتی|وزارت/i, titles: ['Policy Officer', 'Policy Analyst'] },
  { pattern: /logistic|procurement|supply chain|لجستیک|تدارکات/i, titles: ['Logistics Officer', 'Procurement Officer'] },
  { pattern: /driver|راننده|دریور/i, titles: ['Driver', 'Delivery Driver'] },
  { pattern: /translator|interpreter|مترجم|ترجمان/i, titles: ['Translator', 'Interpreter'] },
  { pattern: /lawyer|legal|paralegal|وکیل|حقوقی/i, titles: ['Legal Officer', 'Paralegal'] },
  { pattern: /security guard|security officer|نگهبان|محافظ/i, titles: ['Security Guard', 'Security Officer'] },
  { pattern: /electrician|برقکار|برق کار/i, titles: ['Electrician'] },
  { pattern: /technician|تکنیسین/i, titles: ['Technician', 'Maintenance Technician'] },
];

/** Related titles for the user's titles (same role family only), at most `max`, none repeated. */
export function relatedTitles(titles: string[], max = 4): string[] {
  const have = new Set(titles.map((t) => t.trim().toLowerCase()));
  const out: string[] = [];
  for (const title of titles) {
    const family = classifyRoleFamily(title);
    for (const rule of RULES) {
      if (!rule.pattern.test(title)) continue;
      for (const candidate of rule.titles) {
        if (out.length >= max) return out;
        const key = candidate.toLowerCase();
        if (have.has(key)) continue;
        // Same family only (a title we cannot classify takes any related title of its rule).
        if (family !== 'other' && classifyRoleFamily(candidate) !== family) continue;
        have.add(key);
        out.push(candidate);
      }
    }
  }
  return out;
}
