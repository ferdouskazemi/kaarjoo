import { describe, expect, it } from 'vitest';
import { joinWrappedLines } from '../extractors/wrappedLines.js';
import { extractExperiences, roleFromActedAs } from '../extractors/experience.js';
import { extractSkills } from '../extractors/skills.js';
import { extractEducation } from '../extractors/education.js';
import { extractHeaderLocation } from '../extractors/contact.js';
import { institutionName, normalizeMonthYear, properCaseName, summaryFromHeader, tidyProfile } from '../tidy.js';
// Imported up front: loading the pipeline (and its AI runtime) inside a test ran past the 5 s limit in a full run.
import { applyAiReading } from '../pipeline.js';

// Regressions from the owner's résumé (2026-12-02), on made-up text with the same layout.

describe('wrapped lines', () => {
  it('joins a bullet point that wraps onto the next line', () => {
    expect(
      joinWrappedLines([
        '• Built the account pages (Dashboard, Billing, Sign In & Sign Up, Profile Settings',
        'and …).',
        '• Improved page speed.',
      ])
    ).toEqual(['• Built the account pages (Dashboard, Billing, Sign In & Sign Up, Profile Settings and …).', '• Improved page speed.']);
  });

  it('joins a list of tools that wraps, keeping names split across lines whole', () => {
    expect(
      joinWrappedLines([
        'Technologies: TypeScript, React, HTML, CSS, Git, Google',
        'Tag Manager, Microsoft Teams, Hotjar, Google Analytics , Email Template',
        'Development, Testing.',
        'Northwind Labs, Berlin, Germany • 2019 – 2021',
      ])
    ).toEqual([
      'Technologies: TypeScript, React, HTML, CSS, Git, Google Tag Manager, Microsoft Teams, Hotjar, Google Analytics, Email Template Development, Testing.',
      'Northwind Labs, Berlin, Germany • 2019 – 2021',
    ]);
  });

  it('leaves a job title after a bullet point alone', () => {
    expect(joinWrappedLines(['• Shipped the new checkout', 'Senior Web Developer', 'Contoso • 2018 – 2019'])).toHaveLength(3);
  });
});

describe('a job without a title line', () => {
  it('takes the role from "Acted as a …"', () => {
    expect(roleFromActedAs('Acted as a Freelancer to develop and design WordPress and Shopify Projects.')).toBe('Freelancer');
    expect(roleFromActedAs('Worked as an IT Officer at the ministry.')).toBe('IT Officer');
    expect(roleFromActedAs('Acted as a key member of a team that shipped five products.')).toBeNull();
    expect(roleFromActedAs('Built and shipped the storefront.')).toBeNull();
  });

  it('reads the wrapped tools of a job as whole names', () => {
    const [job] = extractExperiences(`
      Northwind Labs, Berlin, Germany • 2019 – 2021
      Web Developer (2019 March – 2021 May)
      • Built the account pages (Dashboard, Billing, Profile Settings
      and …).
      Technologies: TypeScript, React, Git, Google
      Tag Manager, Microsoft Teams, Email Template
      Development, Testing.
    `);
    expect(job.achievements).toEqual(['Built the account pages (Dashboard, Billing, Profile Settings and …).']);
    expect(job.skillsUsed).toEqual(['TypeScript', 'React', 'Git', 'Google Tag Manager', 'Microsoft Teams', 'Email Template Development', 'Testing']);
  });
});

describe('skills in a résumé without a SKILLS heading', () => {
  it('reads labelled skill lines however few items the dictionary knows', () => {
    const names = extractSkills(
      ['Languages: Typescript/JavaScript', 'Web Design: Tailwind Css, Shadcn UI , Motions', 'Tools: Git, GitHub, MS Team,', 'Platform: HubSpot, Analytics ,GTM ,Chart.js & QuickBooks.', 'Improved SEO performance of the website.'].join('\n')
    ).map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['TypeScript', 'JavaScript', 'Tailwind CSS', 'Shadcn UI', 'Motions', 'Git', 'GitHub', 'Microsoft Teams', 'HubSpot', 'Google Tag Manager', 'Chart.js', 'QuickBooks', 'SEO']));
    expect(names).not.toContain('Typescript/JavaScript');
    expect(names).not.toContain('MS Team');
  });

  it('does not read spoken languages as skills', () => {
    const names = extractSkills('Languages: English, Dari, Pashto').map((s) => s.name);
    expect(names).not.toContain('English');
  });

  it('drops a one-word item that is part of a longer skill', () => {
    const names = extractSkills('Platform: HubSpot, Hotjar, Analytics\nTechnologies: Google Analytics, Hotjar, HubSpot').map((s) => s.name);
    expect(names).toContain('Google Analytics');
    expect(names).not.toContain('Analytics');
  });
});

describe('education and header', () => {
  it('reads month-and-year ranges and keeps the school name without its city', () => {
    const [degree] = tidyProfile({
      contact: {},
      experiences: [],
      education: extractEducation('B.Sc. Computer Science, Software Engineering\nKandahar University, Kandahar, Afghanistan 2017 Jan – 2021 Dec'),
    } as any).education;
    expect(degree).toMatchObject({ degree: 'B.Sc', fieldOfStudy: 'Computer Science, Software Engineering', institution: 'Kandahar University', startDate: '2017-01', endDate: '2021-12' });
  });

  it('finds an unlabelled "City, Country" line under the name', () => {
    expect(extractHeaderLocation(['Kandahar, Afghanistan', '+93 700 000 000 • someone@example.com'])).toBe('Kandahar, Afghanistan');
    expect(extractHeaderLocation(['Kabul, Afghanistan • +93 700 000 000 • someone@example.com'])).toBe('Kabul, Afghanistan');
    expect(extractHeaderLocation(['Senior Developer, Payments'])).toBeUndefined();
  });

  it('reads the paragraph under the headline as the summary', () => {
    expect(
      summaryFromHeader([
        'LAYLA HAIDARI',
        'Kabul, Afghanistan',
        '+93 700 000 000 • someone@example.com',
        'Senior Front-End Developer',
        'With five years of experience in product teams, I build fast and accessible web apps and',
        'design systems. I enjoy working closely with designers.',
        'Front-End Development • Design Systems • Testing • Accessibility',
      ])
    ).toBe('With five years of experience in product teams, I build fast and accessible web apps and design systems. I enjoy working closely with designers.');
  });
});

describe('what the AI step reports as improved', () => {
  it('reports nothing when only the order of fields or a missing value written as null differs', async () => {
    const job = { id: 'j1', title: 'Web Developer', company: 'Contoso', startDate: '2021-03', isCurrent: true, achievements: ['Built the site'], skillsUsed: ['React'] };
    const profile: any = { contact: { fullName: 'Layla Haidari', location: 'Kabul, Afghanistan' }, experiences: [job], education: [], skills: [], certifications: [], targetTitles: ['Web Developer'] };
    const ai: any = {
      fullName: '',
      location: '',
      headline: '',
      experiences: [{ title: 'Web Developer', company: 'Contoso', location: '', startDate: '2021', endDate: '', isCurrent: true, achievements: [] }],
      education: [],
      skills: [],
      certifications: [],
      droppedCount: 0,
    };
    expect(applyAiReading(profile, ai).changed).toEqual([]);
  });
});

describe('tidy', () => {
  it('writes dates, names and schools the same way', () => {
    expect(['2022 Dec', 'Dec 2022', 'December, 2022', '12/2022', '2022/12', '2024', '1399', 'present'].map((d) => normalizeMonthYear(d))).toEqual([
      '2022-12',
      '2022-12',
      '2022-12',
      '2022-12',
      '2022-12',
      '2024',
      '1399',
      'present',
    ]);
    expect(properCaseName('LAYLA HAIDARI')).toBe('Layla Haidari');
    expect(properCaseName("JEAN-PAUL O'NEIL")).toBe("Jean-Paul O'Neil");
    expect(properCaseName('Layla McKenzie')).toBe('Layla McKenzie');
    expect(institutionName('Kabul University, Kabul, Afghanistan')).toBe('Kabul University');
    expect(institutionName('University of California, Berkeley')).toBe('University of California, Berkeley');
  });
});
