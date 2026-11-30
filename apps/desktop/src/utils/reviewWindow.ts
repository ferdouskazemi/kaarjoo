/**
 * Statuses whose application still holds the single review browser window. 'needs_user'
 * windows are closed automatically by the queue, so only these two keep one open.
 */
const WINDOW_HOLDING_STATUSES = new Set(['filling', 'needs_review']);

export interface WindowHolderCandidate {
  id: string;
  status: string;
  jobTitle?: string | null;
  company?: string | null;
}

/**
 * The engine opens one review window at a time. When "Start filling" comes back as
 * `ready_to_fill`, the application was queued behind another open window; this finds that
 * application so the UI can say which one it is instead of silently refreshing.
 */
export function findReviewWindowHolder<T extends WindowHolderCandidate>(
  applications: T[],
  startedId: string
): T | undefined {
  return applications.find((a) => a.id !== startedId && WINDOW_HOLDING_STATUSES.has(a.status));
}

export function describeApplication(app: WindowHolderCandidate | undefined): string {
  if (!app) return '';
  return [app.jobTitle, app.company].filter(Boolean).join(' · ');
}
