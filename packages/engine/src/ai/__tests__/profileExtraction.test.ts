import { describe, expect, it, vi } from 'vitest';
import { extractResumeWithLlm, verifyResumeAgainstText, type LlmResume } from '../profileExtraction.js';
import { extractProfileFromParsedDocument } from '../../ingestion/pipeline.js';

const RESUME = [
  'Layla Haidari',
  'Senior Frontend Engineer',
  'Kabul, Afghanistan',
  'Email: layla@example.com | Phone: +93 79 221 4401',
  'Work Experience',
  'SilkRoad Digital - Senior Frontend Engineer',
  '2022 - Present',
  '• Built React and TypeScript design systems serving 400k monthly',
  'users.',
  'Education',
  'Kabul Polytechnic University',
  'Bachelor of Science in Computer Engineering',
  '2015 to 2019',
  'Skills',
  'TypeScript, React, Next.js',
].join('\n');

const answer = (over: Partial<LlmResume> = {}): LlmResume => ({
  fullName: 'Layla Haidari',
  headline: 'Senior Frontend Engineer',
  location: 'Kabul, Afghanistan',
  experiences: [
    {
      title: 'Senior Frontend Engineer',
      company: 'SilkRoad Digital',
      location: '',
      startDate: '2022',
      endDate: 'Present',
      isCurrent: true,
      achievements: ['• Built React and TypeScript design systems serving 400k monthly users.'],
    },
  ],
  education: [
    { institution: 'Kabul Polytechnic University', degree: 'Bachelor of Science', fieldOfStudy: 'Computer Engineering', startDate: '2015', endDate: '2019' },
  ],
  skills: ['TypeScript', 'React', 'Next.js'],
  languages: [],
  certifications: [],
  ...over,
});

describe('verifyResumeAgainstText', () => {
  it('keeps what the résumé says, including text split across a line break', () => {
    const v = verifyResumeAgainstText(RESUME, answer());
    expect(v.droppedCount).toBe(0);
    expect(v.location).toBe('Kabul, Afghanistan');
    expect(v.experiences[0]).toMatchObject({ title: 'Senior Frontend Engineer', company: 'SilkRoad Digital', startDate: '2022', endDate: '', isCurrent: true });
    expect(v.experiences[0].achievements).toEqual(['Built React and TypeScript design systems serving 400k monthly users.']);
    expect(v.education[0]).toMatchObject({ degree: 'Bachelor of Science', fieldOfStudy: 'Computer Engineering', endDate: '2019' });
  });

  it('drops anything the model made up, and an entry left with no main fact', () => {
    const v = verifyResumeAgainstText(
      RESUME,
      answer({
        location: 'Berlin, Germany',
        skills: ['TypeScript', 'Kubernetes'],
        experiences: [
          { title: 'CTO', company: 'Google', location: '', startDate: '2010', endDate: '2012', isCurrent: false, achievements: [] },
          { title: 'Senior Frontend Engineer', company: 'SilkRoad Digital', location: '', startDate: '2018', endDate: '', isCurrent: true, achievements: ['Led a team of 40'] },
        ],
      })
    );
    expect(v.location).toBe('');
    expect(v.skills).toEqual(['TypeScript']);
    expect(v.experiences).toHaveLength(1); // the invented CTO job is gone
    expect(v.experiences[0].startDate).toBe(''); // 2018 is not in the résumé
    expect(v.experiences[0].achievements).toEqual([]);
    expect(v.droppedCount).toBe(6); // location, Kubernetes, CTO, Google, 2018, the achievement
  });

  it('puts a backwards right-to-left date range in order, and reads "اکنون" as current', () => {
    const text = 'نگار سیستم - توسعه‌دهنده نرم‌افزار\n1400 - 1397\nپردازش ابری پارس\n1400 - اکنون';
    const v = verifyResumeAgainstText(text, {
      experiences: [
        { title: 'توسعه‌دهنده نرم‌افزار', company: 'نگار سیستم', location: '', startDate: '1400', endDate: '1397', isCurrent: false, achievements: [] },
        { title: '', company: 'پردازش ابری پارس', location: '', startDate: '1400', endDate: 'اکنون', isCurrent: false, achievements: [] },
      ],
    });
    expect(v.experiences[0]).toMatchObject({ startDate: '1397', endDate: '1400', isCurrent: false });
    expect(v.experiences[1]).toMatchObject({ startDate: '1400', endDate: '', isCurrent: true });
  });
});

describe('résumé reading with the local model', () => {
  const runtime = (data: unknown) => ({
    isInstructModelAvailable: () => true,
    generateStructured: vi.fn(async () => ({ data, tokensPerSec: 12 })),
  });

  it('does nothing without an instruct model', async () => {
    expect(
      await extractResumeWithLlm({ rawText: RESUME, header: '', experience: '', education: '' }, { isInstructModelAvailable: () => false, generateStructured: vi.fn() })
    ).toBeNull();
  });

  it('asks one small question per section, and skips a section the résumé does not have', async () => {
    const rt = runtime(answer());
    const steps: number[] = [];
    const res = await extractResumeWithLlm({ rawText: RESUME, header: 'Layla Haidari', experience: 'SilkRoad Digital - Senior Frontend Engineer', education: '' }, rt, (step) => steps.push(step));
    expect(rt.generateStructured).toHaveBeenCalledTimes(2); // header and jobs; no education text
    expect(steps).toEqual([1, 2, 3]);
    expect(res?.education).toEqual([]);
    expect(res?.experiences).toHaveLength(1);
    const jobsCall = rt.generateStructured.mock.calls[1][0] as { jsonSchema: { properties: { experiences: { minItems: number } } } };
    expect(jobsCall.jsonSchema.properties.experiences.minItems).toBe(1);
  });

  it('uses the model\'s structure for location, jobs and education, and keeps email and phone from the rules', async () => {
    const doc = { fileName: 'cv.txt', rawText: RESUME, pages: [{ pageNumber: 1, text: RESUME, blocks: [] }], pageCount: 1, isScanned: false } as never;
    const res = await extractProfileFromParsedDocument(doc, { runtime: runtime(answer({ fullName: 'Layla Haidari' })) as never });
    expect(res.extractionMode).toBe('rule+llm');
    expect(res.profile.contact.location).toBe('Kabul, Afghanistan');
    expect(res.profile.contact.email).toBe('layla@example.com');
    expect(res.profile.education[0]).toMatchObject({ institution: 'Kabul Polytechnic University', degree: 'Bachelor of Science', fieldOfStudy: 'Computer Engineering' });
    expect(res.profile.experiences[0]).toMatchObject({ title: 'Senior Frontend Engineer', company: 'SilkRoad Digital', isCurrent: true });
  });

  it('keeps the rules\' reading when the model fails', async () => {
    const failing = { isInstructModelAvailable: () => true, generateStructured: vi.fn(async () => Promise.reject(new Error('model crashed'))) };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const doc = { fileName: 'cv.txt', rawText: RESUME, pages: [{ pageNumber: 1, text: RESUME, blocks: [] }], pageCount: 1, isScanned: false } as never;
    const res = await extractProfileFromParsedDocument(doc, { runtime: failing as never });
    expect(res.extractionMode).toBe('rule-only');
    expect(res.profile.contact.email).toBe('layla@example.com');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('mergeLlmResume (rules first)', () => {
  const reading = (over: Partial<LlmResume> = {}) => ({ ...answer(), droppedCount: 0, ...over });
  const ruleProfile = () =>
    ({
      contact: { fullName: 'Layla Haidari', email: 'layla@example.com' },
      experiences: [
        { id: 'r1', title: 'Senior Frontend Engineer', company: 'SilkRoad Digital', startDate: '2022', isCurrent: true, achievements: [], skillsUsed: [] },
        { id: 'r2', title: 'QA', company: null, startDate: null, isCurrent: false, achievements: [], skillsUsed: [] },
      ],
      education: [{ id: 'e1', institution: '', degree: 'Bachelor of Science', fieldOfStudy: 'Computer Engineering' }],
      skills: [],
      certifications: [],
      targetTitles: [],
    }) as never;

  it('keeps what the rules read, fills their gaps, and replaces a job they read incompletely', async () => {
    // Measured 2026-12-01: letting the model overwrite the rules lost job titles (86% -> 68%)
    // and degrees (94% -> 74%); rules first gave 95.4% of fields right (rules alone 91.4%).
    const { mergeLlmResume } = await import('../../ingestion/pipeline.js');
    const p: any = ruleProfile();
    mergeLlmResume(
      p,
      reading({
        location: 'Kabul, Afghanistan',
        experiences: [
          { title: 'Frontend Engineer', company: 'SilkRoad Digital', location: '', startDate: '2021', endDate: '', isCurrent: true, achievements: ['Built design systems'] },
          { title: 'QA Automation Lead', company: 'Oasis FinTech', location: '', startDate: '2019', endDate: '2021', isCurrent: false, achievements: [] },
        ],
        education: [
          { institution: 'Kabul Polytechnic University', degree: 'Bachelor of Science in Computer Engineering', fieldOfStudy: '', startDate: '2015', endDate: '2019' },
          { institution: 'Kabul Polytechnic Univ.', degree: 'BSc', fieldOfStudy: '', startDate: '', endDate: '' },
        ],
      })
    );
    expect(p.contact.location).toBe('Kabul, Afghanistan'); // gap filled
    expect(p.experiences[0]).toMatchObject({ title: 'Senior Frontend Engineer', startDate: '2022', achievements: ['Built design systems'] }); // rules kept, gap filled
    expect(p.experiences[1]).toMatchObject({ title: 'QA Automation Lead', company: 'Oasis FinTech', startDate: '2019' }); // incomplete job replaced
    expect(p.education).toHaveLength(1); // no duplicate degree added
    expect(p.education[0]).toMatchObject({ institution: 'Kabul Polytechnic University', degree: 'Bachelor of Science', endDate: '2019' });
  });

  it('never fills a missing job title with a sentence about the work', async () => {
    // Regression for 2026-12-02: the owner's freelance job got the title
    // "Acted as a Freelancer to develop and design WordPress and Shopify Projects".
    const { mergeLlmResume } = await import('../../ingestion/pipeline.js');
    const p: any = {
      ...(ruleProfile() as object),
      experiences: [{ id: 'r1', title: null, company: 'Acme Marketing', startDate: '2024', isCurrent: false, achievements: [], skillsUsed: [] }],
    };
    mergeLlmResume(
      p,
      reading({
        experiences: [
          { title: 'Acted as a Freelancer to develop and design WordPress and Shopify Projects', company: 'Acme Marketing', location: '', startDate: '2024', endDate: '', isCurrent: true, achievements: [] },
        ],
      })
    );
    expect(p.experiences[0].title).toBeNull();
    // The rules read "• 2024" and saw no "present": the model's guess does not make it current.
    expect(p.experiences[0].isCurrent).toBe(false);
  });

  it('keeps an employer description out of the location and lets the model date an undated job', async () => {
    const { mergeLlmResume } = await import('../../ingestion/pipeline.js');
    const p: any = {
      ...(ruleProfile() as object),
      experiences: [
        { id: 'r1', title: 'Freelancer', company: 'Acme Marketing', location: null, startDate: '2024', isCurrent: false, achievements: [], skillsUsed: [] },
        { id: 'r2', title: 'Web Developer', company: 'Contoso Studio', location: null, startDate: null, isCurrent: false, achievements: [], skillsUsed: [] },
      ],
    };
    mergeLlmResume(
      p,
      reading({
        experiences: [
          { title: 'Freelancer', company: 'Acme Marketing', location: 'Software Outsourcing Company', startDate: '2024', endDate: '', isCurrent: true, achievements: [] },
          { title: 'Web Developer', company: 'Contoso Studio', location: 'Berlin, Germany', startDate: '2021', endDate: '', isCurrent: true, achievements: [] },
        ],
      })
    );
    expect(p.experiences.map((e: any) => [e.location, e.startDate, e.isCurrent])).toEqual([
      [null, '2024', false],
      ['Berlin, Germany', '2021', true],
    ]);
  });

  it('uses the model\'s jobs and degrees when the rules found none', async () => {
    const { mergeLlmResume } = await import('../../ingestion/pipeline.js');
    const p: any = { contact: {}, experiences: [], education: [], skills: [], certifications: [], targetTitles: [] };
    mergeLlmResume(p, reading());
    expect(p.contact.fullName).toBe('Layla Haidari');
    expect(p.experiences).toHaveLength(1);
    expect(p.education[0]).toMatchObject({ degree: 'Bachelor of Science', fieldOfStudy: 'Computer Engineering' });
  });
});

describe('résumé reading speed on the CPU', () => {
  it('asks the model only about parts the rules could not read completely when there is no GPU', async () => {
    // Regression for 2026-12-01: reading a résumé took 6 minutes on a CPU-only computer.
    const complete = [
      'Layla Haidari',
      'Location: Kabul, Afghanistan',
      'Work Experience',
      'SilkRoad Digital - Senior Frontend Engineer',
      '2022 - Present',
      'Education',
      'Kabul Polytechnic University',
      'Bachelor of Science in Computer Engineering',
      '2015 to 2019',
    ].join('\n');
    const doc = { fileName: 'cv.txt', rawText: complete, pages: [{ pageNumber: 1, text: complete, blocks: [] }], pageCount: 1, isScanned: false } as never;
    const cpu = { isInstructModelAvailable: () => true, usesCpuOnly: async () => true, generateStructured: vi.fn(async () => ({ data: answer() })) };
    await extractProfileFromParsedDocument(doc, { runtime: cpu as never });
    expect(cpu.generateStructured).not.toHaveBeenCalled(); // everything was read by the rules
    const gpu = { isInstructModelAvailable: () => true, usesCpuOnly: async () => false, generateStructured: vi.fn(async () => ({ data: answer() })) };
    await extractProfileFromParsedDocument(doc, { runtime: gpu as never });
    expect(gpu.generateStructured).toHaveBeenCalledTimes(3); // with a GPU every part is asked about
  });
});
