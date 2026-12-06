import { describe, expect, it } from 'vitest';
import { classifyRoleFamily, matchesSearchTitleAndLocation } from '../roleFamily.js';

describe('classifyRoleFamily: NGO M&E titles', () => {
  it.each(['MEAL Coordinator', 'M&E Specialist', 'Monitoring and Evaluation Officer', 'Monitoring, Evaluation and Learning Officer'])(
    '%s -> ngo_programme',
    (title) => {
      expect(classifyRoleFamily(title)).toBe('ngo_programme');
    }
  );
  it('does not match meal inside other words', () => {
    expect(classifyRoleFamily('Mealtime Assistant')).toBe('other');
  });
});

describe('classifyRoleFamily: Persian/Dari titles', () => {
  it.each([
    ['مدیر محصول ارشد', 'product'],
    ['مالک محصول', 'product'],
    ['طراح محصول', 'design'],
    ['حسابدار ارشد', 'finance'],
    ['مدیر مالی', 'finance'],
    ['پرستار بخش اورژانس', 'health'],
    ['مسئول برنامه', 'ngo_programme'],
    ['کارشناس نظارت و ارزیابی', 'ngo_programme'],
    ['توسعه‌دهنده فرانت‌اند', 'frontend'],
    ['برنامه‌نويس بک‌اند', 'backend'],
    ['مهندس یادگیری ماشین', 'data'],
    ['معلم ریاضی', 'education'],
  ])('%s -> %s', (title, family) => {
    expect(classifyRoleFamily(title)).toBe(family);
  });

  it('keeps English rules first for mixed titles', () => {
    expect(classifyRoleFamily('Machine Learning Engineer | مهندس یادگیری ماشین')).toBe('data');
  });

  it('leaves unknown Persian text as other', () => {
    expect(classifyRoleFamily('شرکت نرم‌افزاری آریا')).toBe('other');
  });
});

describe('matchesSearchTitleAndLocation with Persian query titles', () => {
  const query = { titles: ['مدیر محصول ارشد'], locations: ['Remote'], remoteOnly: true };

  it('accepts English postings in the same family', () => {
    expect(matchesSearchTitleAndLocation(query, 'Senior Product Manager', 'Remote', 'remote')).toBe(true);
  });

  it('rejects postings from other families', () => {
    expect(matchesSearchTitleAndLocation(query, 'Senior Accountant', 'Remote', 'remote')).toBe(false);
    expect(matchesSearchTitleAndLocation(query, 'Registered Nurse', 'Remote', 'remote')).toBe(false);
  });
});

describe('classifyRoleFamily: every kind of job, not only tech', () => {
  it('knows public sector, health, admin, service, retail, trades and security titles', () => {
    const cases: Array<[string, string]> = [
      ['Policy Analyst', 'public_sector'],
      ['Ministry of Health Program Officer', 'public_sector'],
      ['Caregiver', 'health'],
      ['Social Worker', 'health'],
      ['Executive Assistant', 'admin'],
      ['Receptionist', 'admin'],
      ['Customer Support Specialist', 'customer_service'],
      ['Store Manager', 'hospitality_retail'],
      ['Chef', 'hospitality_retail'],
      ['Electrician', 'trades'],
      ['Delivery Driver', 'operations'],
      ['Bank Teller', 'finance'],
      ['Security Guard', 'security'],
    ];
    for (const [title, family] of cases) expect([title, classifyRoleFamily(title)]).toEqual([title, family]);
  });

  it('keeps information security roles out of the guard family', () => {
    expect(classifyRoleFamily('Information Security Officer')).not.toBe('security');
    expect(classifyRoleFamily('Senior Software Engineer')).toBe('engineering');
  });

  it('reads the same families in Persian/Dari', () => {
    expect(classifyRoleFamily('منشی')).toBe('admin');
    expect(classifyRoleFamily('راننده')).toBe('operations');
    expect(classifyRoleFamily('کارمند وزارت معارف')).toBe('public_sector');
    expect(classifyRoleFamily('نگهبان')).toBe('security');
    expect(classifyRoleFamily('برقکار')).toBe('trades');
  });
});

describe('relatedTitles', () => {
  it('adds other ways employers write the job, in the same family only', async () => {
    const { relatedTitles } = await import('../relatedTitles.js');
    expect(relatedTitles(['Front-End Developer'])).toEqual(['Frontend Developer', 'Frontend Engineer', 'React Developer']);
    expect(relatedTitles(['WordPress Designer'])).toEqual(['Web Designer']); // "WordPress Developer" is another family
    expect(relatedTitles(['Senior Software Engineer'])).toEqual([]);
  });

  it('gives a Persian/Dari title its English equivalents', async () => {
    const { relatedTitles } = await import('../relatedTitles.js');
    expect(relatedTitles(['حسابدار'])).toEqual(['Accountant', 'Finance Officer', 'Bookkeeper']);
    expect(relatedTitles(['پرستار'])).toEqual(['Registered Nurse', 'Staff Nurse']);
  });
});
