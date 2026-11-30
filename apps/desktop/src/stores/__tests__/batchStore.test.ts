import { describe, expect, it } from 'vitest';
import { batchItemState, isBatchSettled } from '../batchStore.js';

const filling = { phase: 'filling' as const, skippedByUser: false };

describe('batchItemState', () => {
  it('maps DB statuses to what the panel shows', () => {
    expect(batchItemState(undefined, { phase: 'preparing', skippedByUser: false })).toBe('tailoring');
    expect(batchItemState('ready_to_fill', filling)).toBe('waiting');
    expect(batchItemState('filling', filling)).toBe('filling');
    expect(batchItemState('needs_review', filling)).toBe('ready');
    expect(batchItemState('submitted_unverified', filling)).toBe('sent');
    expect(batchItemState('failed', filling)).toBe('skipped');
    expect(batchItemState('withdrawn', filling)).toBe('removed');
  });

  it('shows a user skip only for rows the user skipped', () => {
    expect(batchItemState('saved', { phase: 'filling', skippedByUser: true })).toBe('skipped_by_user');
    expect(batchItemState('saved', filling)).toBe('waiting');
  });
});

describe('isBatchSettled', () => {
  it('is settled when only user decisions or final states remain', () => {
    expect(isBatchSettled(['sent', 'skipped', 'ready'])).toBe(true);
    expect(isBatchSettled(['sent', 'waiting'])).toBe(false);
    expect(isBatchSettled(['filling'])).toBe(false);
    expect(isBatchSettled([])).toBe(false);
  });
});
