import type { ApplicationStatus, KanbanColumnId } from '@kaarjoo/shared';

/** The tracker column an application belongs in. */
export function kanbanColumnOf(status: ApplicationStatus | string): KanbanColumnId {
  switch (status) {
    case 'needs_user':
    case 'needs_review':
    case 'failed':
      return 'action';
    case 'submitting':
    case 'submitted':
    case 'submitted_verified':
    case 'submitted_unverified':
    case 'applied':
      return 'applied';
    case 'interview':
      return 'interview';
    case 'offer':
    case 'rejected':
    case 'withdrawn':
    case 'cancelled':
      return 'closed';
    default:
      // saved, draft, queued, ready_to_fill, filling, kit_ready
      return 'todo';
  }
}

const SENDABLE = new Set(['draft', 'saved', 'kit_ready', 'queued', 'ready_to_fill', 'needs_user', 'needs_review', 'failed', 'submitted_unverified', 'cancelled']);
const WITHDRAWABLE = new Set(['draft', 'saved', 'kit_ready', 'queued', 'ready_to_fill', 'needs_user', 'needs_review', 'failed', 'submitted_verified', 'submitted_unverified', 'applied', 'interview']);

/**
 * The statuses the user may set from here (the same rules as the app's state machine in
 * application_fsm.rs): "Sent" for anything not yet confirmed as sent, then interview, offer,
 * rejected, and withdraw while it is still open.
 */
export function userStatusChoices(status: ApplicationStatus | string): ApplicationStatus[] {
  const out: ApplicationStatus[] = [];
  if (SENDABLE.has(status)) out.push('applied');
  if (['submitted_verified', 'submitted_unverified', 'applied'].includes(status)) out.push('interview');
  if (['submitted_verified', 'submitted_unverified', 'applied', 'interview'].includes(status)) out.push('offer', 'rejected');
  if (WITHDRAWABLE.has(status)) out.push('withdrawn');
  return out;
}

/**
 * Whether an application belongs in the Application Queue: still to do, needing the user, or sent.
 * Interviews and closed ones (withdrawn, rejected, offer) live in the Tracker only (2026-12-02:
 * a removed application stayed in "Needs you", and removing it again failed).
 */
export function isInQueue(status: ApplicationStatus | string): boolean {
  const column = kanbanColumnOf(status);
  return column !== 'closed' && column !== 'interview';
}
