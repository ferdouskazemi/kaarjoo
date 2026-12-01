import { describe, expect, it } from 'vitest';
import { groupSameRole } from '../jobSelection.js';

const job = (id: string, title: string, company: string, matchScore: number, remoteType = 'on-site') => ({ id, title, company, matchScore, remoteType });

describe('groupSameRole', () => {
  it('shows one role posted in many cities once, best match first', () => {
    const groups = groupSameRole([
      job('sf', 'Founding Engineer ($3M pre-seed)', 'Clera', 80),
      job('nyc', 'Founding Engineer ($3M pre-seed)', 'Clera', 84),
      job('remote', 'Founding Engineer ($3M pre-seed)', 'Clera', 84, 'remote'),
      job('mts', 'Member of Technical Staff / Fullstack Engineer', 'Clera', 70),
      job('other', 'Founding Engineer', 'Acme', 60),
    ]);
    expect(groups).toHaveLength(3);
    const clera = groups.find((g) => g.lead.company === 'Clera' && g.lead.title.startsWith('Founding'))!;
    expect(clera.lead.id).toBe('remote'); // same score: the remote posting leads
    expect(clera.others.map((o) => o.id)).toEqual(['nyc', 'sf']);
    expect(groups.find((g) => g.lead.company === 'Acme')!.others).toEqual([]);
  });
});
