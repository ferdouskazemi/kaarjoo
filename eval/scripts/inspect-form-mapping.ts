/**
 * Shows how Kaarjoo reads one live application form, without typing anything (manual run):
 *
 *   pnpm tsx eval/scripts/inspect-form-mapping.ts <form url> [<form url> ...]
 *
 * Opens each URL in a hidden system Chrome/Edge window, runs the same field detection and
 * profile mapping the app uses (with a synthetic profile), and prints every field with its
 * label, type, required flag, canonical field and the value Kaarjoo would fill. Nothing is
 * typed, uploaded or submitted.
 */
import { chromium } from 'playwright-core';

const SYNTHETIC_PROFILE = {
  id: 'synthetic',
  contact: {
    fullName: 'Jane Q Doe',
    email: 'jane.doe@example.com',
    phone: '+1 415 555 0100',
    location: 'Austin, TX, United States',
    linkedinUrl: 'https://www.linkedin.com/in/jane-doe-example',
    githubUrl: 'https://github.com/jane-doe-example',
    portfolioUrl: 'https://jane-doe.example.com',
  },
  experiences: [{ title: 'Frontend Engineer', company: 'Example Corp', isCurrent: true, bullets: [] }],
  education: [],
  skills: [],
  targetTitles: [],
};

async function main() {
  const urls = process.argv.slice(2);
  if (urls.length === 0) throw new Error('Pass one or more application form URLs');
  const ats = await import('../../packages/ats/src/index.js');
  const browserInfo = ats.discoverSystemBrowsers()[0];
  if (!browserInfo) throw new Error('No system Chrome/Edge found');
  const browser = await chromium.launch({ executablePath: browserInfo.executablePath, headless: true });
  try {
    for (const url of urls) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      const filler =
        [new ats.GreenhouseFiller(), new ats.LeverFiller(), new ats.AshbyFiller(), new ats.WorkableFiller()].find((f) => f.canHandle(page.url())) ??
        new ats.GenericFormFiller();
      const fields = await filler.detectFields(page);
      for (const f of fields) f.canonicalField = f.canonicalField ?? ats.identifyCanonicalField(f);
      const { mappedValues, missingRequiredFields } = ats.mapFields(fields, { profile: SYNTHETIC_PROFILE, answers: {} } as never);
      console.log(`\n=== ${url}\n${fields.length} fields, missing required: ${JSON.stringify(missingRequiredFields)}`);
      for (const f of fields) {
        const m = mappedValues.get(f.selector);
        const opts = f.options?.length
          ? ` options=[${f.options
              .slice(0, 6)
              .map((o) => o.label)
              .join(' | ')}${f.options.length > 6 ? ' …' : ''}]`
          : '';
        console.log(
          `${f.required ? '*' : ' '} ${f.type.padEnd(8)} ${String(f.canonicalField ?? '-').padEnd(20)} ${JSON.stringify(f.label).slice(0, 70).padEnd(72)} -> ${m ? JSON.stringify(m.option?.label ?? m.value).slice(0, 40) : '(none)'}${opts}`
        );
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
