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
