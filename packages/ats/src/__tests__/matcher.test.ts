import { describe, it, expect } from 'vitest';
import { matchOption, identifyCanonicalField } from '../matcher.js';
import { FormField } from '@kaarjoo/shared';

describe('ATS Option and Canonical Field Matcher', () => {
  it('matches exact options in dropdowns', () => {
    const options = [
      { label: 'Yes', value: 'yes' },
      { label: 'No', value: 'no' },
    ];
    const match = matchOption(options, 'yes');
    expect(match?.value).toBe('yes');
  });

  it('handles boolean variations (بله / خیر / True / False)', () => {
    const options = [
      { label: 'Yes', value: 'true' },
      { label: 'No', value: 'false' },
    ];
    expect(matchOption(options, 'بله')?.value).toBe('true');
    expect(matchOption(options, 'خیر')?.value).toBe('false');
  });

  it('strictly selects Decline / Prefer not to say for EEO demographic questions', () => {
    const genderOptions = [
      { label: 'Male', value: 'm' },
      { label: 'Female', value: 'f' },
      { label: 'Non-binary', value: 'nb' },
      { label: 'I decline to self-identify', value: 'decline' },
    ];
    const match = matchOption(genderOptions, 'anything', true);
    expect(match?.value).toBe('decline');
  });

  it('identifies canonical fields accurately', () => {
    const testCases: Array<{ field: Partial<FormField>; expected: string }> = [
      { field: { label: 'First Name *', name: 'first_name', id: 'fn', type: 'text', required: true, selector: '#fn' }, expected: 'first_name' },
      { field: { label: 'Family Name', name: 'last_name', id: 'ln', type: 'text', required: true, selector: '#ln' }, expected: 'last_name' },
      { field: { label: 'Email Address', name: 'email', id: 'email', type: 'email', required: true, selector: '#email' }, expected: 'email' },
      { field: { label: 'Phone Number', name: 'phone', id: 'tel', type: 'tel', required: true, selector: '#tel' }, expected: 'phone' },
      { field: { label: 'Resume / CV', name: 'resume', id: 'resume_file', type: 'file', required: true, selector: '#resume_file' }, expected: 'resume' },
      { field: { label: 'Cover Letter', name: 'cover_letter', id: 'cl', type: 'textarea', required: false, selector: '#cl' }, expected: 'cover_letter' },
      { field: { label: 'LinkedIn Profile', name: 'urls[LinkedIn]', id: 'li', type: 'url', required: false, selector: '#li' }, expected: 'linkedin' },
      { field: { label: 'GitHub Profile', name: 'urls[GitHub]', id: 'gh', type: 'url', required: false, selector: '#gh' }, expected: 'github' },
      { field: { label: 'Are you authorized to work in the US?', name: 'work_auth', id: 'wa', type: 'select', required: true, selector: '#wa' }, expected: 'work_authorization' },
    ];

    for (const tc of testCases) {
      const canonical = identifyCanonicalField(tc.field as FormField);
      expect(canonical).toBe(tc.expected);
    }
  });

  it('matches whole words only and never gives a question a contact value', () => {
    const f = (label: string, type: FormField['type'] = 'text') =>
      identifyCanonicalField({ id: 'x', name: 'x', label, type, required: true, selector: '[id="x"]' } as FormField);
    // Regressions from live forms (2026-11-30): "remotely" contains "tel", "capacity" contains "city".
    expect(f('No, I’m only able to work remotely')).toBeUndefined();
    expect(f('Have you previously been employed by Coinbase in any capacity?')).toBe('previously_employed');
    expect(f('Legal First and Last Name')).toBe('full_name');
    expect(f('Preferred Last Name')).toBe('last_name');
    expect(f('Are you a current government official or were you a government official in the last five years?')).toBe('government_official');
    expect(f('Are you a close relative of a government official?')).toBe('government_relative');
    expect(f('Are you friends or relatives with any current employees at PsiQuantum?')).toBe('employee_relative');
    expect(f('Are you a US citizen, US national, legal permanent resident, asylee, or refugee?')).toBe('us_person');
    expect(f('Do you hold an active clearance?')).toBe('security_clearance');
    expect(f('Which US State do you reside?')).toBe('state');
    expect(f('Please specify the total number of years you have worked in roles relevant to this position')).toBe('years_of_experience');
    expect(f('Please confirm receipt of the above linked Global Data Privacy Notice.')).toBe('consent');
    expect(f('Are you at least 18 years of age?')).toBe('age_18');
    expect(f('How did you hear about this job?')).toBe('how_heard');
    expect(f('Start date month')).toBe('experience_start_month');
    expect(f('Where have you most recently worked?')).toBe('current_company');
    expect(f('What is your highest level of education?')).toBe('education_degree');
    expect(f('What is your current job title?')).toBe('current_title');
    const byId = (id: string, label: string) =>
      identifyCanonicalField({ id, name: id, label, type: 'combobox', required: true, selector: 'x' } as FormField);
    expect(byId('start-month--0', 'Start date month')).toBe('education_start_month'); // degree dates
    expect(byId('start-date-month-0', 'Start date month')).toBe('experience_start_month'); // job dates
    expect(f('What made you want to apply to Harvey?', 'textarea')).toBeUndefined();
    // UUID ids are not read as words.
    expect(identifyCanonicalField({ id: '05c647fe-127c', name: '05c647fe-127c', label: 'Phone Number', type: 'tel', required: true, selector: 'x' } as FormField)).toBe('phone');
  });

  it('answers yes/no to phrased options, but never guesses between several', () => {
    const sponsorship = [
      { label: 'Yes, I will require Acme to sponsor my employment', value: 'a' },
      { label: 'No, I do not require sponsorship', value: 'b' },
    ];
    expect(matchOption(sponsorship, 'No')?.value).toBe('b');
    expect(matchOption(sponsorship, 'Yes')?.value).toBe('a');
    const office = [
      { label: 'Yes, I’m based in this location', value: '1' },
      { label: 'No, I’m not based here but willing to relocate', value: '2' },
      { label: 'No, I’m only able to work remotely', value: '3' },
    ];
    expect(matchOption(office, 'No')).toBeNull(); // two "No, ..." options: left to the applicant
    // "no" is not found inside "now" / "not".
    expect(matchOption([{ label: 'Not now', value: 'x' }, { label: 'Later', value: 'y' }], 'no')).toBeNull();
    // EEO: decline only, nothing else.
    expect(matchOption([{ label: 'Male', value: 'm' }, { label: 'Female', value: 'f' }], 'x', true)).toBeNull();
  });
});

describe('numeric answers against range options', () => {
  it('puts a number in the one range that holds it, and leaves overlaps to the user', async () => {
    const { matchOption, numberFitsOption } = await import('../matcher.js');
    const opts = (labels: string[]) => labels.map((label, i) => ({ label, value: String(i) }));
    expect(matchOption(opts(['0-2 years', '3-5 years', '6-9 years', '10+ years']), '6')?.label).toBe('6-9 years');
    expect(matchOption(opts(['Less than 1 year', '1 to 3 years', 'More than 3 years']), '0')?.label).toBe('Less than 1 year');
    expect(matchOption(opts(['Less than 1 year', '1 to 3 years', 'More than 3 years']), '12')?.label).toBe('More than 3 years');
    expect(matchOption(opts(['1-3', '3-5', '5-7']), '3')).toBeNull();
    expect(numberFitsOption(10, '10 or more')).toBe(true);
    expect(numberFitsOption(5, '5')).toBe(true);
    expect(numberFitsOption(5, 'Senior')).toBe(false);
  });
});

describe('academic upload fields', () => {
  it('tells academic documents apart from the résumé and the cover letter', () => {
    const f = (label: string) => ({ label, name: 'f', id: 'f', type: 'file', required: false, selector: '#f' }) as FormField;
    expect(identifyCanonicalField(f('Statement of Teaching Philosophy'))).toBe('teaching_philosophy');
    expect(identifyCanonicalField(f('Research Statement'))).toBe('research_statement');
    expect(identifyCanonicalField(f('Diversity Statement'))).toBe('diversity_statement');
    expect(identifyCanonicalField(f('Unofficial Transcripts'))).toBe('transcripts');
    expect(identifyCanonicalField(f('Foreign Degree Evaluation'))).toBe('evaluation_document');
    expect(identifyCanonicalField(f('Curriculum Vitae'))).toBe('resume');
    expect(identifyCanonicalField(f('Cover Letter'))).toBe('cover_letter');
  });

  it('keeps letters someone wrote apart from the list of referees, and student evaluations apart from writing samples', () => {
    const f = (label: string) => ({ label, name: 'f', id: 'f', type: 'file', required: false, selector: '#f' }) as FormField;
    expect(identifyCanonicalField(f('Letters of Recommendation (up to 3)'))).toBe('recommendation_letters');
    expect(identifyCanonicalField(f('Reference Letter'))).toBe('recommendation_letters');
    expect(identifyCanonicalField(f('List of References'))).toBe('references_document');
    expect(identifyCanonicalField(f('Student Evaluations of Teaching'))).toBe('teaching_evaluations');
    expect(identifyCanonicalField(f('Writing Sample'))).toBe('other_document');
  });
});
