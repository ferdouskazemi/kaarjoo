import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import { formatStopReason } from '../errorMessages.js';

// Echo the key so the test checks which translation is chosen, not its wording.
const t = ((key: string) => key) as unknown as TFunction;

/** Stop messages written by packages/ats/src/applyLink.ts (APPLY_LINK_MESSAGES). */
const engineMessages = {
  noApplyLink:
    "This page is a job listing, not an application form, and it has no clear Apply button. Open the employer's application form in the browser window, then click Resume in Chrome.",
  ambiguous:
    'This job listing has several different Apply buttons (Apply, Apply on company site). Click the right one in the browser window, then click Resume in Chrome.',
  followedNoForm:
    "Kaarjoo opened the listing's Apply link, but the next page has no application form either. Finish the steps in the browser window, then click Resume in Chrome.",
  authTarget:
    'Login required: the Apply button leads to a sign-in or sign-up page on weworkremotely.com. Kaarjoo never signs in for you. Sign in yourself in the browser window, open the application form, then click Resume in Chrome.',
};

describe('formatStopReason for aggregator listing pages', () => {
  it('shows a specific translated hint instead of the generic "no form" text', () => {
    expect(formatStopReason('unrecognized_page', engineMessages.noApplyLink, t)).toBe('applyErrors.listingNoApply');
    expect(formatStopReason('unrecognized_page', engineMessages.ambiguous, t)).toBe('applyErrors.listingAmbiguousApply');
    expect(formatStopReason('unrecognized_page', engineMessages.followedNoForm, t)).toBe('applyErrors.applyLinkNoForm');
    expect(formatStopReason('login_wall', engineMessages.authTarget, t)).toBe('applyErrors.applyNeedsAccount');
  });

  it('keeps the existing texts for other stops', () => {
    expect(formatStopReason('login_wall', 'Login required: Password input detected.', t)).toBe('queue.stopReasons.login_wall');
    expect(formatStopReason('unrecognized_page', 'No interactive form fields found on application page.', t)).toBe(
      'queue.stopReasons.unrecognized_page'
    );
  });
});

describe('unconfirmed submit', () => {
  it('tells the user to check the open window and shows what the form says', async () => {
    const { formatStopReason } = await import('../errorMessages.js');
    const t = (key: string, opts: Record<string, unknown> = {}) =>
      key === 'queue.formShows' ? `The form shows: ${String(opts.errors)}` : key === 'queue.stopReasons.submit_unverified' ? 'Check the open window.' : key;
    expect(formatStopReason('submit_unverified', 'Submit was clicked but no confirmation appeared. The form shows: Resume/CV is required', t as never)).toBe(
      'Check the open window. The form shows: Resume/CV is required'
    );
    expect(formatStopReason('submit_unverified', 'Submit was clicked but no confirmation appeared. Check the open browser window.', t as never)).toBe('Check the open window.');
  });
});
