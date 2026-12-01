import { describe, it, expect } from 'vitest';
import { toJobPostingDto } from '../dto.js';

describe('A3 Real Job Text Extraction (toJobPostingDto)', () => {
  it('converts HTML and extra fields from every adapter shape to rich descriptionMarkdown longer than title', () => {
    const fixtures = [
      { id: 'gh1', title: 'Senior Accountant', company: 'CARE', atsType: 'greenhouse', extra: { cachedContent: '<p>Manage IFRS reporting, QuickBooks general ledger, and donor audits across Kabul programs.</p>' } },
      { id: 'ab1', title: 'ML Engineer', company: 'OpenAI', atsType: 'ashby', extra: { descriptionHtml: '<h2>Role</h2><p>Train transformer models in PyTorch, Python, and Hugging Face with distributed clusters.</p>' } },
      { id: 'tt1', title: 'Product Designer', company: 'Studio', atsType: 'teamtailor', extra: { bodyHtml: '<p>Lead UI/UX design systems in Figma and conduct quantitative usability testing across global teams.</p>' } },
      { id: 'rw1', title: 'Programme Officer', company: 'UNDP', atsType: 'reliefweb', extra: { cachedBody: '<p>Coordinate M&E, KoboToolbox field surveys, Grant Management, and Logframe indicators in Kabul.</p>' } },
      { id: 'lv1', title: 'Frontend Engineer', company: 'Figma', atsType: 'lever', extra: { cachedPosting: { descriptionPlain: 'Build real-time canvas tooling in TypeScript, React, and WebGL for multiplayer editing.', lists: [] } } },
      { id: 'wwr1', title: 'Backend Engineer', company: 'GitLab', atsType: 'weworkremotely', extra: { rawDescription: '<p>Architect distributed Go and PostgreSQL services for GitLab DevOps CI/CD runners.</p>' } },
      { id: 'jaf1', title: 'Registered Nurse', company: 'MSF', atsType: 'jobs_af', extra: { cachedDescription: '<p>Provide clinical triage, patient care, vital signs monitoring, and emergency wound management.</p>' } },
    ];

    for (const raw of fixtures) {
      const dto = toJobPostingDto(raw);
      expect(dto.descriptionMarkdown.length).toBeGreaterThan(raw.title.length + 10);
      expect(dto.descriptionMarkdown).not.toMatch(/<\/?[a-z]+>/i);
    }
  });
});
