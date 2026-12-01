import { describe, expect, it, vi } from 'vitest';
import type { FormField, UserProfile } from '@kaarjoo/shared';
import { mapFields } from '../mapper.js';
import { assistUnansweredQuestions, type FormAnswerAssistant } from '../assistant.js';
import { identifyCanonicalField } from '../matcher.js';

const profile: UserProfile = {
  id: 'usr_assist',
  version: 1,
  createdAt: '',
  updatedAt: '',
  contact: { fullName: 'Jane Doe', email: 'jane@example.com' },
  experiences: [{ id: 'e1', title: 'Frontend Engineer', company: 'Example Corp', startDate: '2021-03', isCurrent: true, achievements: [], skillsUsed: [] }],
  education: [],
  skills: [],
  languages: [],
  certifications: [],
  targetTitles: [],
  workAuthorization: [],
};

const field = (id: string, label: string, type: FormField['type'], options?: string[]): FormField => {
  const f: FormField = {
    id,
    name: id,
    label,
    type,
    selector: `[id="${id}"]`,
    required: true,
    options: options?.map((o, i) => ({ label: o, value: String(i), selector: `[id="${id}-${i}"]` })),
  };
  f.canonicalField = identifyCanonicalField(f);
  return f;
};

describe('assistUnansweredQuestions', () => {
  const fields = [
    field('auth', 'Can you start working for us without any immigration restrictions?', 'radio', ['Yes', 'No']),
    field('why', 'What draws you to this team?', 'textarea'),
    field('consent', 'I agree to the privacy policy', 'checkbox'),
  ];
  const answers = { work_authorization: 'Yes' };

  it('uses saved answers the rules missed, marks them for checking, and only suggests drafts', async () => {
    const assistant: FormAnswerAssistant = {
      matchSavedAnswer: vi.fn(async (q: string) => (q.startsWith('Can you start') ? { key: 'work_authorization', confidence: 0.86 } : null)),
      draftOpenAnswer: vi.fn(async () => 'I build React interfaces at Example Corp and enjoy design systems.'),
    };
    const context = { profile, answers, assistant };
    const { mappedValues } = mapFields(fields, context);
    expect(mappedValues.has('[id="auth"]')).toBe(false); // the rules do not recognise this wording

    const { added, suggestions } = await assistUnansweredQuestions(fields, mappedValues, context);
    const auth = added.get('[id="auth"]');
    expect(auth?.option?.label).toBe('Yes');
    expect(auth?.source).toBe('ai');
    expect(auth!.confidence).toBeLessThan(0.8); // shown as "please verify"
    expect(added.has('[id="why"]')).toBe(false); // drafts are never filled in
    expect(suggestions.get('[id="why"]')).toContain('Example Corp');
    // Consents are never sent to the assistant.
    expect((assistant.matchSavedAnswer as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).not.toContain('I agree to the privacy policy');
  });

  it('keeps going when the assistant fails, and does nothing without one', async () => {
    const failing: FormAnswerAssistant = { matchSavedAnswer: vi.fn(async () => Promise.reject(new Error('model crashed'))) };
    const context = { profile, answers, assistant: failing };
    const { mappedValues } = mapFields(fields, context);
    const res = await assistUnansweredQuestions(fields, mappedValues, context);
    expect(res.added.size).toBe(0);
    const none = await assistUnansweredQuestions(fields, mappedValues, { profile, answers });
    expect(none.added.size + none.suggestions.size).toBe(0);
  });

  it('answers "worked here before?" from the résumé only when the question is about this employer', () => {
    const qs = [
      field('prev', 'Have you ever been employed by Acme or any of its subsidiaries?', 'radio', ['Yes', 'No']),
      field('current', 'Are you a current employee of Acme?', 'radio', ['Yes', 'No']),
      field('gov', 'Are you a current or former U.S. Government employee or U.S. armed forces?', 'radio', ['Yes', 'No']),
    ];
    const atAcme = { ...profile, experiences: [{ ...profile.experiences[0], company: 'Acme Inc', isCurrent: false }] };
    const notAcme = mapFields(qs, { profile, answers: {}, company: 'Acme' }).mappedValues;
    expect(notAcme.get('[id="prev"]')?.option?.label).toBe('No');
    expect(notAcme.get('[id="current"]')?.option?.label).toBe('No');
    expect(notAcme.has('[id="gov"]')).toBe(false);
    const formerAcme = mapFields(qs, { profile: atAcme, answers: {}, company: 'Acme' }).mappedValues;
    expect(formerAcme.get('[id="prev"]')?.option?.label).toBe('Yes');
    expect(formerAcme.get('[id="current"]')?.option?.label).toBe('No');
  });

  it('recognises degree spellings: BSc is the "Bachelor\'s Degree" option, highest degree first', () => {
    const q = [field('degree', 'What is your highest level of education?', 'radio', ['High School', "Associate's Degree", "Bachelor's Degree", "Master's Degree", 'Doctorate'])];
    const withDegrees = {
      ...profile,
      education: [
        { id: 'e1', institution: 'Example State University', degree: 'BSc Computer Science' },
        { id: 'e2', institution: 'Example Tech', degree: 'MSc Software Engineering' },
      ],
    } as never;
    const mapped = mapFields(q, { profile: withDegrees, answers: {} }).mappedValues;
    expect(mapped.get('[id="degree"]')?.option?.label).toBe("Master's Degree");
  });
});

describe('Application answers: résumé facts, corrections and new questions', () => {
  const withCv = {
    ...profile,
    experiences: [
      { id: 'e0', title: 'Junior Developer', company: 'First Co', startDate: '2016-01', endDate: '2018-12', isCurrent: false, achievements: [], skillsUsed: [] },
      { id: 'e1', title: 'Frontend Engineer', company: 'Example Corp', startDate: '2021-03', isCurrent: true, achievements: [], skillsUsed: [] },
    ],
    education: [{ id: 'ed', institution: 'Example State University', degree: 'BSc Computer Science', fieldOfStudy: 'Computer Science', endDate: '2015-06' }],
  } as never;

  it('works out years of experience from the résumé when no answer is saved, and picks the matching range', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 1));
    const qs = [field('yrs', 'How many years of experience do you have?', 'select', ['0-2 years', '3-5 years', '6-9 years', '10+ years'])];
    // 2016-01..2018-12 (36 months) + 2021-03..2026-12 (70 months) = 8 years
    const mapped = mapFields(qs, { profile: withCv, answers: {} }).mappedValues.get('[id="yrs"]');
    vi.useRealTimers();
    expect(mapped?.option?.label).toBe('6-9 years');
    expect(mapped?.source).toBe('profile');
    // A saved answer always wins over the computed one.
    const saved = mapFields(qs, { profile: withCv, answers: { years_of_experience: '4' } }).mappedValues.get('[id="yrs"]');
    expect(saved?.option?.label).toBe('3-5 years');
  });

  it('sends the applicant\'s corrections instead of the résumé value', () => {
    const qs = [
      field('emp', 'Current company', 'text'),
      field('school', 'School', 'text'),
      field('deg', 'What is your highest level of education?', 'radio', ["Bachelor's Degree", "Master's Degree"]),
    ];
    const fromCv = mapFields(qs, { profile: withCv, answers: {} }).mappedValues;
    expect(fromCv.get('[id="emp"]')?.value).toBe('Example Corp');
    expect(fromCv.get('[id="school"]')?.value).toBe('Example State University');
    const corrected = mapFields(qs, {
      profile: withCv,
      answers: { current_company: 'Example Corp (contract)', education_school: 'Example Tech', education_degree: 'MSc' },
    }).mappedValues;
    expect(corrected.get('[id="emp"]')?.value).toBe('Example Corp (contract)');
    expect(corrected.get('[id="emp"]')?.source).toBe('preferences');
    expect(corrected.get('[id="school"]')?.value).toBe('Example Tech');
    expect(corrected.get('[id="deg"]')?.option?.label).toBe("Master's Degree");
  });

  it('shows on the answers page exactly the résumé values forms receive', async () => {
    const { cvAnswerFacts } = await import('@kaarjoo/shared');
    const facts = cvAnswerFacts(withCv as never).values;
    const qs = [
      field('emp', 'Current company', 'text'),
      field('title', 'What is your current job title?', 'text'),
      field('school', 'School', 'text'),
      field('degree', 'Degree', 'text'),
      field('disc', 'Discipline', 'text'),
      field('grad', 'Graduation year', 'text'),
    ];
    const mapped = mapFields(qs, { profile: withCv, answers: {} }).mappedValues;
    const byCanonical = new Map(qs.map((q) => [q.canonicalField, mapped.get(q.selector)?.value]));
    expect(byCanonical.get('current_company')).toBe(facts.current_company);
    expect(byCanonical.get('current_title')).toBe(facts.current_title);
    expect(byCanonical.get('education_school')).toBe(facts.education_school);
    expect(byCanonical.get('education_degree')).toBe(facts.education_degree);
    expect(byCanonical.get('education_field')).toBe(facts.education_field);
    expect(byCanonical.get('education_end_year')).toBe(facts.education_end_year);
  });

  it('recognises "willing to travel" and "preferred name"; a preferred name falls back to the first name', () => {
    expect(identifyCanonicalField(field('t', 'Are you willing to travel up to 25% of the time?', 'radio', ['Yes', 'No']))).toBe('travel');
    expect(identifyCanonicalField(field('p', 'Preferred First Name', 'text'))).toBe('preferred_name');
    expect(identifyCanonicalField(field('p2', 'Preferred Last Name', 'text'))).toBe('last_name');
    const qs = [field('t', 'Are you willing to travel up to 25% of the time?', 'radio', ['Yes', 'No']), field('p', 'Preferred name', 'text')];
    const none = mapFields(qs, { profile, answers: {} }).mappedValues;
    expect(none.get('[id="t"]')).toBeUndefined();
    expect(none.get('[id="p"]')?.value).toBe('Jane');
    const saved = mapFields(qs, { profile, answers: { travel: 'Yes', preferred_name: 'JD' } }).mappedValues;
    expect(saved.get('[id="t"]')?.option?.label).toBe('Yes');
    expect(saved.get('[id="p"]')?.value).toBe('JD');
  });
});
