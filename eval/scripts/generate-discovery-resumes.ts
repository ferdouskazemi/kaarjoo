/**
 * Renders eval/fixtures/discovery-resumes/specs.ts into real PDF (via headless Chrome/Edge)
 * and DOCX files, so the discovery eval exercises the real ingestion pipeline.
 *
 *   pnpm tsx eval/scripts/generate-discovery-resumes.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { DISCOVERY_RESUMES, type DiscoveryResumeSpec } from '../fixtures/discovery-resumes/specs.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../fixtures/discovery-resumes');

function findBrowser(): string {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean) as string[];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error('Chrome/Edge not found; set CHROME_PATH to generate PDF fixtures');
  return found;
}

function labels(spec: DiscoveryResumeSpec) {
  return spec.language === 'fa'
    ? { summary: 'خلاصه', experience: 'سوابق کاری', education: 'تحصیلات', skills: 'مهارت‌ها', email: 'ایمیل', phone: 'تلفن', location: 'محل سکونت' }
    : { summary: 'Summary', experience: 'Work Experience', education: 'Education', skills: 'Skills', email: 'Email', phone: 'Phone', location: 'Location' };
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildHtml(spec: DiscoveryResumeSpec): string {
  const l = labels(spec);
  const dir = spec.language === 'fa' ? 'rtl' : 'ltr';
  const exp = spec.experiences
    .map(
      (e) => `<div class="job"><div class="t">${esc(e.title)}</div><div class="m">${esc(e.company)} | ${esc(e.city)} | ${esc(e.start)} - ${esc(e.end)}</div><ul>${e.bullets
        .map((b) => `<li>${esc(b)}</li>`)
        .join('')}</ul></div>`
    )
    .join('');
  const edu = spec.education.map((e) => `<div>${esc(e.degree)}, ${esc(e.institution)} (${esc(e.years)})</div>`).join('');
  return `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><style>
    body{font-family:Arial,'Segoe UI',Tahoma,sans-serif;font-size:13px;color:#111;margin:36px;line-height:1.45}
    h1{font-size:24px;margin:0} .head{font-size:15px;margin:2px 0 8px} h2{font-size:15px;border-bottom:1px solid #888;margin:18px 0 6px}
    .t{font-weight:700} .m{color:#444} ul{margin:4px 0 10px;padding-inline-start:18px}
  </style></head><body>
  <h1>${esc(spec.fullName)}</h1><div class="head">${esc(spec.headline)}</div>
  <div>${l.email}: ${esc(spec.email)} | ${l.phone}: ${esc(spec.phone)} | ${l.location}: ${esc(spec.location)}</div>
  <h2>${l.summary}</h2><p>${esc(spec.summary)}</p>
  <h2>${l.experience}</h2>${exp}
  <h2>${l.education}</h2>${edu}
  <h2>${l.skills}</h2><div>${spec.skills.map(esc).join(', ')}</div>
  </body></html>`;
}

async function buildDocx(spec: DiscoveryResumeSpec): Promise<Buffer> {
  const l = labels(spec);
  const rtl = spec.language === 'fa';
  const p = (text: string, opts: { bold?: boolean; heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel] } = {}) =>
    new Paragraph({
      heading: opts.heading,
      bidirectional: rtl,
      alignment: rtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
      children: [new TextRun({ text, bold: opts.bold, rightToLeft: rtl })],
    });
  const children: Paragraph[] = [
    p(spec.fullName, { heading: HeadingLevel.HEADING_1 }),
    p(spec.headline),
    p(`${l.email}: ${spec.email} | ${l.phone}: ${spec.phone} | ${l.location}: ${spec.location}`),
    p(l.summary, { heading: HeadingLevel.HEADING_2 }),
    p(spec.summary),
    p(l.experience, { heading: HeadingLevel.HEADING_2 }),
  ];
  for (const e of spec.experiences) {
    children.push(p(e.title, { bold: true }), p(`${e.company} | ${e.city} | ${e.start} - ${e.end}`));
    for (const b of e.bullets) children.push(p(`• ${b}`));
  }
  children.push(p(l.education, { heading: HeadingLevel.HEADING_2 }));
  for (const e of spec.education) children.push(p(`${e.degree}, ${e.institution} (${e.years})`));
  children.push(p(l.skills, { heading: HeadingLevel.HEADING_2 }), p(spec.skills.join(', ')));
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const needsPdf = DISCOVERY_RESUMES.some((s) => s.format === 'pdf');
  const browser = needsPdf ? await chromium.launch({ executablePath: findBrowser(), headless: true }) : null;
  try {
    const page = browser ? await browser.newPage() : null;
    for (const spec of DISCOVERY_RESUMES) {
      const out = path.join(OUT_DIR, spec.file);
      if (spec.format === 'pdf') {
        await page!.setContent(buildHtml(spec), { waitUntil: 'load' });
        await page!.pdf({ path: out, format: 'A4', printBackground: true });
      } else {
        fs.writeFileSync(out, await buildDocx(spec));
      }
      console.log(`wrote ${path.relative(process.cwd(), out)}`);
    }
  } finally {
    await browser?.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
