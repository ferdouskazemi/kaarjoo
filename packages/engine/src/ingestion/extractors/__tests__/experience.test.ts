import { describe, it, expect } from 'vitest';
import { extractExperiences } from '../experience.js';

describe('Deterministic Experience Extractor', () => {
  it('extracts Persian Jalali experience items and achievements', () => {
    const sectionText = `
      توسعه‌دهنده ارشد نرم‌افزار | شرکت داده‌پردازی نوین
      ۱۳۹۹ تا اکنون
      • رهبری تیم فرانت‌اند ۵ نفره در پیاده‌سازی پلتفرم پرداخت
      • بهبود سرعت بارگذاری وبسایت تا ۴۵٪ با استراتژی‌های کشینگ
      
      برنامه‌نویس ری‌اکت | استارتاپ هوشمند
      ۱۳۹۷ تا ۱۳۹۹
      - توسعه بیش از ۲۰ ماژول اختصاصی با TypeScript
    `;

    const items = extractExperiences(sectionText);
    expect(items.length).toBeGreaterThanOrEqual(1);

    const first = items[0];
    expect(first.startDate).toBe('1399');
    expect(first.isCurrent).toBe(true);
    expect(first.achievements.length).toBe(2);
    expect(first.achievements[0]).toContain('رهبری تیم');
  });

  it('extracts English Gregorian experience items', () => {
    const sectionText = `
      Senior Backend Engineer - Tech Corp
      2021 to 2023
      * Designed scalable microservices using Node.js and PostgreSQL
      * Reduced database query latencies by 30%
    `;

    const items = extractExperiences(sectionText);
    expect(items.length).toBe(1);
    expect(items[0].startDate).toBe('2021');
    expect(items[0].endDate).toBe('2023');
    expect(items[0].achievements.length).toBe(2);
  });

  it('extracts two-line company-first header without fabricating placeholder Company or Software Engineer', () => {
    const sectionText = `
      INOLITIX, CA, United States — 2022 – Present
      Part-time Front-End Developer • UI & UX WordPress Designer (Aug 2022 – Current)
      • Built responsive marketing and web applications
    `;

    const items = extractExperiences(sectionText);
    expect(items.length).toBe(1);
    expect(items[0].company).toBe('INOLITIX');
    expect(items[0].location).toBe('CA, United States');
    expect(items[0].title).toContain('Front-End Developer');
    expect(items[0].company).not.toBe('Company');
    expect(items[0].title).not.toBe('Software Engineer');
    expect(items[0].isCurrent).toBe(true);
  });

  it('reads a title line followed by "Company | City | dates" without swapping fields', () => {
    const items = extractExperiences(`
      Senior Frontend Engineer
      Bactria Cloud | Remote | 2021 - Present
      • Led a React rewrite of the customer dashboard.
      Frontend Developer
      Hindukush Apps | Kabul | 2018 - 2021
      • Shipped Next.js sites.
    `);
    expect(items.map((e) => [e.title, e.company, e.location])).toEqual([
      ['Senior Frontend Engineer', 'Bactria Cloud', 'Remote'],
      ['Frontend Developer', 'Hindukush Apps', 'Kabul'],
    ]);
    expect(items[0].isCurrent).toBe(true);
    expect(items[1].startDate).toBe('2018');
  });

  it('reads the same layout in Persian with Jalali dates', () => {
    const items = extractExperiences(`
      مدیر محصول
      شرکت نرم‌افزاری آریا | کابل | ۱۳۹۹ - اکنون
      • مدیریت نقشه راه محصول.
      مالک محصول
      استارتاپ پامیر | کابل | ۱۳۹۶ - ۱۳۹۹
      • هدایت تیم اسکرام.
    `);
    expect(items.map((e) => [e.title, e.company])).toEqual([
      ['مدیر محصول', 'شرکت نرم‌افزاری آریا'],
      ['مالک محصول', 'استارتاپ پامیر'],
    ]);
    expect(items[0].isCurrent).toBe(true);
  });

  it('does not treat a wrapped achievement sentence as the next title', () => {
    const items = extractExperiences(`
      Accountant
      Kabul Trading | Kabul | 2016 - 2019
      • Handled bank reconciliation and payroll for
      three subsidiaries.
      Acme Ltd | Herat | 2014 - 2016
    `);
    expect(items[1].title).not.toBe('three subsidiaries.');
  });

  it('reads a company header followed by a title line without a role word, and a one-year header', () => {
    const items = extractExperiences(`
      Northwind Labs, Software Outsourcing Company • 2021 - 2022
      Build Marketing Sites on a Headless CMS (2021 March – 2022 May)
      Acted as a CMS developer building client websites. Implemented custom modules and
      templates.
      Projects:
      • Built custom modules for five client sites
      Contoso Studio , Design Agency • 2023
      Acted as a freelancer to design and build online stores.
      • Built a storefront theme
    `);
    expect(items.map((e) => [e.title, e.company, e.startDate])).toEqual([
      ['Build Marketing Sites on a Headless CMS', 'Northwind Labs', '2021-03'],
      // No title line: the job's own words "Acted as a freelancer" name the role.
      ['Freelancer', 'Contoso Studio', '2023'],
    ]);
    expect(items[1].isCurrent).toBe(false); // "• 2023" says nothing about still working there
    expect(items[0].achievements).toEqual(['Built custom modules for five client sites']);
    expect(items[1].achievements).toEqual(['Built a storefront theme']);
    // "Software Outsourcing Company" and "Design Agency" describe the employer: not a location.
    expect(items.map((e) => e.location ?? null)).toEqual([null, null]);
  });

  it('keeps a real place after the employer as the location', () => {
    const items = extractExperiences(`
      Contoso Studio, Berlin, Germany • 2019 - 2021
      Web Developer
      • Built the booking site
    `);
    expect(items.map((e) => [e.company, e.location])).toEqual([['Contoso Studio', 'Berlin, Germany']]);
  });

  it("keeps each job's technologies line as the skills that job used", () => {
    const items = extractExperiences(`
      Northwind Labs, Remote • 2021 - 2023
      Frontend Developer (2021 March – 2023 May)
      • Built the customer dashboard
      Technologies: TypeScript, React, Next.js, Figma,
      Chart.js, Mapbox
      Contoso Studio, Berlin • 2019 - 2021
      Web Developer
      Tools: WordPress; PHP
    `);
    expect(items.map((e) => e.skillsUsed)).toEqual([
      ['TypeScript', 'React', 'Next.js', 'Figma', 'Chart.js', 'Mapbox'],
      ['WordPress', 'PHP'],
    ]);
    expect(items[0].achievements).toEqual(['Built the customer dashboard']);
    expect(items[1].title).toBe('Web Developer');
  });
});
