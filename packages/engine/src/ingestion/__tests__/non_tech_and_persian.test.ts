import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { extractProfileFromParsedDocument, processAndExtractProfile } from '../pipeline.js';

describe('A5 Extraction for Persian & Non-Tech Resumes', () => {
  const resumesDir = path.resolve(__dirname, '../../../../../eval/resumes');

  it('extracts clean targetTitles and skills for resume_03, resume_16, and resume_32 without dates or company names', async () => {
    const r03 = await processAndExtractProfile(path.join(resumesDir, 'resume_03_fa_en_mixed.txt'), { useLlm: false });
    expect(r03.profile.targetTitles.length).toBeGreaterThanOrEqual(1);
    expect(r03.profile.targetTitles.some((t) => t.includes('۱۴۰۰') || t.includes('اکنون'))).toBe(false);
    expect(r03.profile.experiences[0]?.title).toContain('مهندس ارشد یادگیری ماشین');

    const r16 = await processAndExtractProfile(path.join(resumesDir, 'resume_16_fa_docx_onecol.docx'), { useLlm: false });
    expect(r16.profile.targetTitles).toContain('مدیر محصول فنی');
    expect(r16.profile.targetTitles).not.toContain('رایان هم‌افزا');
    expect(r16.profile.experiences[0]?.company).toBe('رایان هم‌افزا');

    const r32 = await processAndExtractProfile(path.join(resumesDir, 'resume_32_en_pdf_humanitarian.pdf'), { useLlm: false });
    expect(r32.profile.targetTitles).toContain('Information Management Officer');
    expect(r32.profile.targetTitles).not.toContain('Global Relief Mission');
  });

  it('extracts finance/accountant and clinical nurse skills and titles without dropping explicit SKILLS', async () => {
    const accountantDoc = {
      fileName: 'accountant.txt',
      fileType: 'txt' as const,
      pageCount: 1,
      isScanned: false,
      pages: [
        {
          pageNumber: 1,
          text: [
            'Wahidullah Karimi',
            'Senior Grants Accountant',
            'wahid.karimi@example.org',
            'Kabul, Afghanistan',
            '',
            'Experience',
            'Senior Accountant | CARE Afghanistan',
            '2020 - Present',
            '• Managed USAID and ECHO grant budgets in Kabul.',
            '',
            'Skills',
            'IFRS, Microsoft Excel, QuickBooks, Budgeting, Bank Reconciliation, CustomAuditToolX',
          ].join('\n'),
        },
      ],
      rawText: [
        'Wahidullah Karimi',
        'Senior Grants Accountant',
        'wahid.karimi@example.org',
        'Kabul, Afghanistan',
        '',
        'Experience',
        'Senior Accountant | CARE Afghanistan',
        '2020 - Present',
        '• Managed USAID and ECHO grant budgets in Kabul.',
        '',
        'Skills',
        'IFRS, Microsoft Excel, QuickBooks, Budgeting, Bank Reconciliation, CustomAuditToolX',
      ].join('\n'),
    };

    const acc = await extractProfileFromParsedDocument(accountantDoc, { useLlm: false });
    const accSkills = acc.profile.skills.map((s) => s.name);
    expect(accSkills).toContain('IFRS');
    expect(accSkills).toContain('Microsoft Excel');
    expect(accSkills).toContain('QuickBooks');
    expect(accSkills).toContain('Budgeting');
    expect(accSkills).toContain('CustomAuditToolX');
    expect(acc.profile.targetTitles).toContain('Senior Accountant');
    expect(acc.profile.targetTitles).not.toContain('CARE Afghanistan');

    const nurseDoc = {
      fileName: 'nurse.txt',
      fileType: 'txt' as const,
      pageCount: 1,
      isScanned: false,
      pages: [
        {
          pageNumber: 1,
          text: [
            'Mariam Sadat',
            'Registered Nurse',
            'mariam.sadat@example.org',
            'Kabul, Afghanistan',
            '',
            'Work Experience',
            'Emergency Triage Nurse | Emergency NGO Hospital',
            '2021 - Present',
            '• Delivered emergency trauma care and triage.',
            '',
            'Skills',
            'Patient Care, Emergency Triage, ICU, EMR, Vital Signs, Wound Care, TriageProtocolY',
          ].join('\n'),
        },
      ],
      rawText: [
        'Mariam Sadat',
        'Registered Nurse',
        'mariam.sadat@example.org',
        'Kabul, Afghanistan',
        '',
        'Work Experience',
        'Emergency Triage Nurse | Emergency NGO Hospital',
        '2021 - Present',
        '• Delivered emergency trauma care and triage.',
        '',
        'Skills',
        'Patient Care, Emergency Triage, ICU, EMR, Vital Signs, Wound Care, TriageProtocolY',
      ].join('\n'),
    };

    const nurse = await extractProfileFromParsedDocument(nurseDoc, { useLlm: false });
    const nurseSkills = nurse.profile.skills.map((s) => s.name);
    expect(nurseSkills).toContain('Patient Care');
    expect(nurseSkills).toContain('Triage');
    expect(nurseSkills).toContain('ICU / Critical Care');
    expect(nurseSkills).toContain('TriageProtocolY');
    expect(nurse.profile.targetTitles).toContain('Emergency Triage Nurse');
    expect(nurse.profile.targetTitles).not.toContain('Emergency NGO Hospital');
  });
});

describe('splitTargetTitleCandidates', () => {
  it('splits multi-role lines and repairs a glued employment type', async () => {
    const { splitTargetTitleCandidates } = await import('../pipeline.js');
    expect(splitTargetTitleCandidates('Part-timeFront-End Developer |UI & UX | WordPress Designer')).toEqual([
      'Front-End Developer',
      'WordPress Designer',
    ]);
  });

  it('keeps single titles intact, including CamelCase product names', async () => {
    const { splitTargetTitleCandidates } = await import('../pipeline.js');
    expect(splitTargetTitleCandidates('Senior WordPress Developer')).toEqual(['Senior WordPress Developer']);
    expect(splitTargetTitleCandidates('Freelance Graphic Designer')).toEqual(['Graphic Designer']);
    expect(splitTargetTitleCandidates('مدیر محصول | Product Manager')).toEqual(['مدیر محصول', 'Product Manager']);
    expect(splitTargetTitleCandidates(null)).toEqual([]);
  });
});
