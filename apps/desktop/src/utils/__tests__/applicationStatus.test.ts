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
