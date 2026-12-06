import { describe, expect, it } from 'vitest';
import { answerFeedback, demoTimeline, institutionTypeOf, INTERVIEW_QUESTIONS, interviewQuestions, teachingDemoPlan } from '../academic/interviewCoach.js';

describe('interview questions', () => {
  it('chooses questions for the setting, opening and closing in place', () => {
    const cc = interviewQuestions({ institution: 'community_college', appointment: 'part_time', field: 'life_sciences' }, 12);
    const ids = cc.map((q) => q.id);
    expect(ids[0]).toBe('why_us');
    expect(ids[ids.length - 1]).toBe('questions_for_us');
    expect(ids).toHaveLength(12);
    expect(ids).toEqual(expect.arrayContaining(['lab_safety', 'working_students', 'availability']));
    expect(ids).not.toContain('research_agenda');
    expect(ids).not.toContain('service');
    const r1 = interviewQuestions({ institution: 'research_university', appointment: 'full_time', field: 'humanities' }, 30).map((q) => q.id);
    expect(r1).toEqual(expect.arrayContaining(['research_agenda', 'funding', 'writing_feedback', 'service']));
    expect(r1).not.toContain('lab_safety');
    expect(r1).not.toContain('availability');
    expect(interviewQuestions({ institution: 'teaching_college', appointment: 'part_time', online: true }, 40).map((q) => q.id)).toContain('online_engage');
  });

  it('has unique ids and something to look for in every question', () => {
    expect(new Set(INTERVIEW_QUESTIONS.map((q) => q.id)).size).toBe(INTERVIEW_QUESTIONS.length);
    for (const q of INTERVIEW_QUESTIONS) expect(q.lookFor.length).toBeGreaterThan(0);
  });

  it('tells the institution type from the name and the ad', () => {
    expect(institutionTypeOf('Example Valley College')).toBe('community_college');
    expect(institutionTypeOf('Example Community College District')).toBe('community_college');
    expect(institutionTypeOf('Example State University', ['tenure_track'])).toBe('research_university');
    expect(institutionTypeOf('Example State University', ['adjunct'])).toBe('teaching_college');
    expect(institutionTypeOf('Example College', [], 'Students earn an associate degree or transfer.')).toBe('community_college');
  });
});

describe('answer feedback', () => {
  const q = INTERVIEW_QUESTIONS.find((x) => x.id === 'struggling')!;
  it('rewards a concrete, student-centred answer of the right length', () => {
    const strong =
      'In my introductory biology course last semester, several students were failing the first exam. I met with each of them in office hours and found that most had never been taught how to study from a textbook. ' +
      'I started weekly study groups and short practice quizzes with feedback, and I posted worked examples for every lab. Students could retake one quiz to show growth. ' +
      'As a result, the pass rate on the second exam rose from 60 percent to 78 percent, and four students told me the study groups helped them stay in college. ' +
      'I learned that struggling students often need structure more than extra content, so I now build these supports into the first weeks of every course.';
    const f = answerFeedback(q, strong);
    expect(f.missing).toEqual([]);
    expect(f.notes).toEqual([]);
    expect(f.score).toBeGreaterThanOrEqual(90);
    expect(f.minutes).toBeGreaterThan(0.8);
  });

  it('points out what is missing, a short answer and fillers', () => {
    const weak = 'Um, I guess I would, you know, basically help them. Um, I think maybe they need more time.';
    const f = answerFeedback(q, weak);
    expect(f.notes).toEqual(expect.arrayContaining(['too_short', 'fillers', 'hedging']));
    expect(f.missing).toEqual(expect.arrayContaining(['example', 'method', 'result']));
    expect(f.score).toBeLessThan(40);
    expect(answerFeedback(q, '').score).toBe(0);
  });
});

describe('teaching demonstration plan', () => {
  it('splits the time into whole minutes that add up', () => {
    for (const total of [10, 15, 20, 30, 45]) {
      const t = demoTimeline(total);
      expect(t.reduce((a, b) => a + b, 0)).toBe(total);
      expect(Math.min(...t)).toBeGreaterThanOrEqual(1);
    }
  });

  it('writes a timed plan and slide outline with prompts, for online or in person', () => {
    const md = teachingDemoPlan({ topic: 'Cellular respiration', course: 'BIO 101', minutes: 15, level: 'intro', modality: 'online', presenter: 'Sam Rivera' });
    expect(md).toContain('# Teaching Demonstration: Cellular respiration');
    expect(md).toContain('BIO 101 · 15 minutes · introductory students · online');
    expect(md).toMatch(/\| 0–2 min \| Hook \|/);
    expect(md).toMatch(/\| \d+–15 min \| Wrap-up \|/);
    expect(md).toContain('breakout');
    expect(md).toContain('1. Cellular respiration — Sam Rivera');
    expect(md).toMatch(/\[Write an objective/);
    expect(teachingDemoPlan({ topic: '', minutes: 20, level: 'advanced', modality: 'in_person' })).toContain('think-pair-share');
  });
});
