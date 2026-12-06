import { describe, expect, it } from 'vitest';
import { academicQuestionOf } from '../academic/formQuestions.js';

describe('academic form questions by meaning', () => {
  it('recognises the usual wordings', () => {
    const cases: Array<[string, string]> = [
      ['Do you meet the minimum qualifications for this position?', 'meets_minimum'],
      ['Do you possess the minimum qualifications as stated in the job announcement?', 'meets_minimum'],
      ['Do you possess the minimum qualifications or the equivalent?', 'meets_minimum'],
      ['Are you requesting equivalency?', 'equivalency'],
      ['If not, are you applying on the basis of equivalency?', 'equivalency'],
      ['Were any of your degrees earned outside of the United States?', 'foreign_degree'],
      ['Do you hold a foreign degree?', 'foreign_degree'],
      ['Has your foreign degree been evaluated by a NACES member agency?', 'foreign_evaluated'],
      ['Have your foreign transcripts been evaluated?', 'foreign_evaluated'],
      ['How many years of college teaching experience do you have?', 'teaching_years'],
      ['Number of years of teaching experience at a community college or university', 'teaching_years'],
      ['Are you currently teaching at a college or university?', 'currently_teaching'],
      ['Which courses are you qualified to teach?', 'courses'],
      ['List the classes you are able to teach', 'courses'],
      ['How many peer-reviewed publications do you have?', 'publications'],
    ];
    for (const [label, key] of cases) expect([label, academicQuestionOf(label)]).toEqual([label, key]);
  });

  it('leaves ordinary job questions alone', () => {
    for (const label of [
      'How many years of professional experience do you have?',
      'Are you legally authorized to work in the United States?',
      'Do you have a bachelor\'s degree?',
      'Have you studied abroad?',
      'Desired salary',
      'Why do you want to work here?',
    ]) {
      expect([label, academicQuestionOf(label)]).toEqual([label, null]);
    }
  });
});
