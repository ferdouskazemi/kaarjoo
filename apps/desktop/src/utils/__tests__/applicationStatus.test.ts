import { describe, expect, it } from 'vitest';
import { kanbanColumnOf, userStatusChoices } from '../applicationStatus.js';

describe('tracker columns and status choices', () => {
  it('puts every application in one of five columns', () => {
    expect(kanbanColumnOf('queued')).toBe('todo');
    expect(kanbanColumnOf('needs_user')).toBe('action');
    expect(kanbanColumnOf('failed')).toBe('action');
    expect(kanbanColumnOf('submitted_unverified')).toBe('applied');
    expect(kanbanColumnOf('applied')).toBe('applied');
    expect(kanbanColumnOf('interview')).toBe('interview');
    expect(kanbanColumnOf('offer')).toBe('closed');
    expect(kanbanColumnOf('rejected')).toBe('closed');
  });

  it('lets the user mark an application they finished themselves as sent, then follow it up', () => {
    // 2026-12-01: "Action needed" items the owner sent in the browser could not be recorded.
    expect(userStatusChoices('needs_user')).toEqual(['applied', 'withdrawn']);
    expect(userStatusChoices('applied')).toEqual(['interview', 'offer', 'rejected', 'withdrawn']);
    expect(userStatusChoices('interview')).toEqual(['offer', 'rejected', 'withdrawn']);
    expect(userStatusChoices('offer')).toEqual([]);
    expect(userStatusChoices('filling')).toEqual([]);
  });
});

describe('isInQueue', () => {
  it('keeps to-do, needs-you and sent applications in the queue and moves closed ones to the Tracker', async () => {
    const { isInQueue } = await import('../applicationStatus.js');
    for (const s of ['saved', 'queued', 'ready_to_fill', 'filling', 'needs_user', 'needs_review', 'failed', 'submitted_unverified', 'applied']) expect([s, isInQueue(s)]).toEqual([s, true]);
    for (const s of ['withdrawn', 'rejected', 'offer', 'interview', 'cancelled']) expect([s, isInQueue(s)]).toEqual([s, false]);
  });
});
