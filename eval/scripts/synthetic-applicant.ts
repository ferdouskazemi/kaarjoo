/** A made-up applicant for the live form scripts (no real person's data). */
export const SYNTHETIC_PROFILE = {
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
  experiences: [{ title: 'Frontend Engineer', company: 'Example Corp', startDate: '2021-03', isCurrent: true, bullets: [] }],
  education: [{ institution: 'Example State University', degree: 'BSc Computer Science', field: 'Computer Science', endDate: '2020-06' }],
  skills: [{ name: 'React' }, { name: 'TypeScript' }],
  targetTitles: ['Frontend Engineer'],
};

/** What a user would answer once in "Common questions" (synthetic). */
export const SYNTHETIC_ANSWERS: Record<string, string> = {
  work_authorization: 'Yes',
  visa_sponsorship: 'No',
  age_18: 'Yes',
  how_heard: 'Job board',
  relocation: 'Yes',
  notice_period: '2 weeks',
  salary: '120000',
  experience_years: '5',
  government_official: 'No',
  government_relative: 'No',
  referral: 'No',
};
