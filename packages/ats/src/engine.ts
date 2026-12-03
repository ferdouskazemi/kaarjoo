import { chromium, BrowserContext, Page } from 'playwright-core';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {
  AtsType,
  ApplicationRecord,
  JobPosting,
  UserProfile,
  ApplicationMode,
  ReviewChecklistItem,
} from '@kaarjoo/shared';
import { AtsFiller, FormFillerContext, FillResult } from './types.js';
import { GreenhouseFiller } from './fillers/greenhouse.js';
import { LeverFiller } from './fillers/lever.js';
import { AshbyFiller } from './fillers/ashby.js';
import { WorkableFiller } from './fillers/workable.js';
import { GenericFormFiller } from './fillers/generic.js';
import { discoverSystemBrowsers } from './discovery.js';
import { seedChromiumProfile } from './utils/chromiumProfile.js';
import { detectCaptchaInPage, detectLoginWall } from './detector.js';
import { mapFields, resolveMapping, type MappedFieldInfo } from './mapper.js';
import { readComboboxOptions, ensurePageNameShim } from './formQuestions.js';
import type { FormAnswerAssistant } from './assistant.js';
import {
  APPLY_CANDIDATE_ATTR,
  APPLY_LINK_MESSAGES,
  findApplyTarget,
  looksLikeApplicationForm,
  looksLikeAuthUrl,
  type ApplyTarget,
} from './applyLink.js';

export function sanitizeAutomationError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown automation error');
  // Strip ANSI escape codes and Playwright verbose Call log blocks
  const cleaned = raw
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split(/\r?\nCall log:/i)[0]
    .trim();

  if (/ERR_NAME_NOT_RESOLVED/i.test(cleaned)) {
    return 'Could not reach the job application website (domain could not be resolved). Check your internet connection or verify the job link.';
  }
  if (/ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED/i.test(cleaned)) {
    return 'Connection to the application page was refused or interrupted by the website.';
  }
  if (/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/i.test(cleaned)) {
    return 'No active internet connection detected while opening the application page.';
  }
  if (/ERR_TIMED_OUT|Timeout\s+\d+ms\s+exceeded/i.test(cleaned)) {
    return 'The application page took too long to load. Please check your connection and try again.';
  }
  if (/Target page, context or browser has been closed/i.test(cleaned)) {
    return 'The browser window was closed before form filling completed.';
  }
  if (/ERR_FILE_NOT_FOUND/i.test(cleaned)) {
    return 'The application link or local file could not be found.';
  }
  return cleaned.replace(/^page\.goto:\s*/i, '').trim() || 'Form automation failed unexpectedly.';
}

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ApplicationEngineOptions {
  headless?: boolean;
  browserExecutablePath?: string;
  userDataDir?: string;
  maxConcurrentContexts?: number;
  windowBounds?: WindowBounds;
  onFieldChanged?: (appId: string, reviewChecklist: ReviewChecklistItem[]) => void;
  onSessionClosed?: (record: ApplicationRecord) => void;
  /** Optional local-AI helper for questions the rules cannot answer. */
  answerAssistant?: FormAnswerAssistant;
}

interface ActiveBrowserSession {
  context: BrowserContext;
  page: Page;
  tempDir?: string;
  userEditedSelectors: Set<string>;
  mappedValues?: Map<string, MappedFieldInfo>;
  fillContext?: FormFillerContext;
  /** Filler chosen for the page that was actually filled (it may differ from the listing's). */
  filler?: AtsFiller;
  /** Draft answers from the local AI, kept so later read-backs still show them. */
  suggestions?: Map<string, string>;
}

export class ApplicationEngine {
  private fillers: AtsFiller[];
  private applications: Map<string, ApplicationRecord> = new Map();
  private contexts: Map<string, ActiveBrowserSession> = new Map();
  private submittingIds: Set<string> = new Set();
  /**
   * Fills in progress, per application. A second start of the same application waits for the
   * running fill instead of filling the same page again (2026-12-01: a batch step and a "Review"
   * click filled one Affirm form twice at once; the reloaded page read back with all 26 fields
   * empty, even the name).
   */
  private fillsInFlight = new Map<string, Promise<ApplicationRecord>>();
  private closingIds: Set<string> = new Set();
  private completedAttemptIds: Set<string> = new Set();
  /** Job descriptions by application id, to ground AI drafts for open questions. */
  private jobDescriptions: Map<string, string> = new Map();
  /** Cover letter PDF per application id, for forms that ask for a cover letter file. */
  private coverLetterPaths: Map<string, string> = new Map();
  private academicDocuments: Map<string, Record<string, string>> = new Map();
  private options: ApplicationEngineOptions;

  constructor(options: ApplicationEngineOptions = {}) {
    this.options = options;
    this.fillers = [
      new GreenhouseFiller(),
      new LeverFiller(),
      new AshbyFiller(),
      new WorkableFiller(),
      new GenericFormFiller(),
    ];
    this.cleanupStaleSessions();
  }

  setWindowBounds(bounds?: WindowBounds): void {
    this.options.windowBounds = bounds;
  }

  private getBrowserSessionsRoot(): string {
    return path.join(process.env.KAARJOO_APP_DATA_DIR || os.tmpdir(), 'browser-sessions');
  }

  /**
   * Deletes any Playwright session directory older than `maxAgeMs` (default 24 hours).
   */
  cleanupStaleSessions(maxAgeMs = 24 * 60 * 60 * 1000): number {
    const root = this.getBrowserSessionsRoot();
    if (!fs.existsSync(root)) return 0;
    const now = Date.now();
    let removed = 0;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const fullPath = path.join(root, entry.name);
      try {
        const stat = fs.statSync(fullPath);
        if (now - stat.mtimeMs > maxAgeMs) {
          fs.rmSync(fullPath, { recursive: true, force: true });
          removed++;
        }
      } catch {
        // ignore stale cleanup error
      }
    }
    return removed;
  }

  getOpenSessionCount(): number {
    return this.contexts.size;
  }

  async pruneDeadSessions(): Promise<number> {
    let pruned = 0;
    for (const [id, session] of Array.from(this.contexts.entries())) {
      const browserConnected = session.context.browser()?.isConnected() ?? true;
      if (session.page.isClosed() || !browserConnected) {
        await this.cleanupSession(id);
        pruned++;
      }
    }
    return pruned;
  }

  private registerCloseListeners(id: string, browserContext: BrowserContext, page: Page): void {
    const handleExternalClose = () => {
      if (this.closingIds.has(id) || this.submittingIds.has(id)) return;
      const session = this.contexts.get(id);
      if (!session) return;

      this.closingIds.add(id);
      this.contexts.delete(id);
      void session.context.close().catch(() => {});
      if (session.tempDir) {
        try {
          fs.rmSync(session.tempDir, { recursive: true, force: true });
        } catch {
          // ignore temp cleanup failure
        }
      }

      const record = this.applications.get(id);
      if (
        record &&
        record.status !== 'submitted' &&
        record.status !== 'cancelled' &&
        record.status !== 'withdrawn'
      ) {
        record.status = 'needs_user';
        record.stopReason = 'review_window_closed';
        record.stopMessage = 'You closed the browser window. Click Reopen to continue.';
        record.updatedAt = new Date().toISOString();
        this.options.onSessionClosed?.(record);
      }
      this.closingIds.delete(id);
    };

    browserContext.on('close', handleExternalClose);
    page.on('close', handleExternalClose);
  }

  async closeAllSessions(): Promise<number> {
    const ids = Array.from(this.contexts.keys());
    for (const id of ids) {
      await this.cleanupSession(id);
    }
    return ids.length;
  }

  getFiller(url: string, html?: string): AtsFiller {
    for (const filler of this.fillers) {
      if (filler.canHandle(url, html)) {
        return filler;
      }
    }
    return this.fillers[this.fillers.length - 1]; // Generic fallback
  }

  /**
   * Chooses the filler for the page that is open now: by URL first (boards.greenhouse.io,
   * jobs.lever.co, ...), then by the page's markup when the URL says nothing (custom domains).
   */
  private async getFillerForPage(page: Page, fallbackUrl: string): Promise<AtsFiller> {
    const url = page.url() && page.url() !== 'about:blank' ? page.url() : fallbackUrl;
    const byUrl = this.getFiller(url);
    if (byUrl.atsType !== 'generic') return byUrl;
    const html = await page.content().catch(() => undefined);
    return this.getFiller(url, html);
  }

  /**
   * Fills the application on the session's page.
   *
   * Aggregator boards (Himalayas, Remote OK, ...) give us their listing page, not the employer's
   * form. When the page is not an application form, this follows one clear "Apply" link or button
   * once, in the same tab of the user's visible review window, and re-detects the ATS there.
   * It never signs in, solves a CAPTCHA or passes a paywall: those stop with `needs_user`.
   */
  private async runFill(
    id: string,
    session: ActiveBrowserSession,
    record: ApplicationRecord,
    fillContext: FormFillerContext
  ): Promise<FillResult> {
    const page = session.page;
    let followed = false;

    for (;;) {
      const filler = await this.getFillerForPage(page, record.applyUrl);
      session.filler = filler;
      record.atsType = filler.atsType;

      // CAPTCHA and login walls are reported by the filler itself (never bypassed).
      const blocked =
        (await detectCaptchaInPage(page)).detected || (await detectLoginWall(page)).detected;
      const detectedFields = blocked ? [] : await filler.detectFields(page);

      if (blocked || looksLikeApplicationForm(detectedFields)) {
        const { mappedValues } = mapFields(detectedFields, fillContext);
        session.mappedValues = mappedValues;
        const result = await filler.fillForm(page, fillContext);
        if (result.mappedValues) session.mappedValues = result.mappedValues;
        session.suggestions = result.suggestions;
        return result;
      }

      if (followed) {
        if (looksLikeAuthUrl(page.url())) {
          return this.stopResult(page, 'login_wall', APPLY_LINK_MESSAGES.authTarget(hostOf(page.url())));
        }
        return this.stopResult(page, 'unrecognized_page', APPLY_LINK_MESSAGES.followedNoForm);
      }

      const target = await findApplyTarget(page);
      if (target.kind === 'none') {
        return this.stopResult(page, 'unrecognized_page', APPLY_LINK_MESSAGES.noApplyLink);
      }
      if (target.kind === 'ambiguous') {
        return this.stopResult(page, 'unrecognized_page', APPLY_LINK_MESSAGES.ambiguous(target.labels));
      }
      if (target.kind === 'link' && looksLikeAuthUrl(target.href)) {
        return this.stopResult(page, 'login_wall', APPLY_LINK_MESSAGES.authTarget(hostOf(target.href)));
      }

      await this.followApplyTarget(page, target);
      followed = true;
      record.timeline.push({
        id: `tl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        status: 'filling',
        timestamp: new Date().toISOString(),
        title: `Followed the listing's "${target.label}" button to ${hostOf(page.url())}`,
      });
      await this.attachFieldWatchers(id, page);
    }
  }

  /**
   * Opens the Apply target in the same tab. Links are loaded directly (so `target="_blank"` does not
   * spawn a second window); a button is clicked, and if the site opens a popup anyway, its URL is
   * loaded in the review tab and the popup is closed.
   */
  private async followApplyTarget(page: Page, target: Exclude<ApplyTarget, { kind: 'none' | 'ambiguous' }>): Promise<void> {
    if (target.kind === 'link') {
      await page.goto(target.href, { waitUntil: 'load', timeout: 30000 });
      return;
    }

    const context = page.context();
    const before = page.url();
    const popupPromise = context.waitForEvent('page', { timeout: 5000 }).catch(() => null);
    await page.locator(`[${APPLY_CANDIDATE_ATTR}="${target.index}"]`).first().click({ timeout: 5000 });

    const popup = await Promise.race([
      popupPromise,
      page.waitForURL((u) => u.toString() !== before, { timeout: 5000 }).then(() => null).catch(() => null),
    ]);
    if (popup) {
      await popup.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
      const popupUrl = popup.url();
      await popup.close().catch(() => {});
      if (popupUrl && popupUrl !== 'about:blank') {
        await page.goto(popupUrl, { waitUntil: 'load', timeout: 30000 });
        return;
      }
    }
    // Same-tab navigation or an in-page form (modal): wait for the page to settle.
    await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
  }

  private async stopResult(
    page: Page,
    stopReason: FillResult['stopReason'],
    stopMessage: string
  ): Promise<FillResult> {
    let screenshot = '';
    try {
      const buffer = await page.screenshot({ fullPage: true, type: 'jpeg', quality: 75 });
      screenshot = `data:image/jpeg;base64,${buffer.toString('base64')}`;
    } catch {
      // A missing screenshot never blocks the stop result.
    }
    return {
      success: false,
      status: 'needs_user',
      stopReason,
      stopMessage,
      filledFields: [],
      reviewChecklist: [],
      screenshotBeforeSubmit: screenshot,
      missingRequiredFields: [],
    };
  }

  queueApplication(params: {
    id?: string;
    job: JobPosting;
    profile: UserProfile;
    tailoredResumePath?: string;
    coverLetterText?: string;
    coverLetterPath?: string;
    mode?: ApplicationMode;
    answers?: Record<string, string>;
    academicDocuments?: Record<string, string>;
  }): ApplicationRecord {
    const id = params.id || `app_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    const record: ApplicationRecord = {
      id,
      jobId: params.job.id,
      jobTitle: params.job.title,
      company: params.job.company,
      applyUrl: params.job.applyUrl || params.job.canonicalUrl,
      atsType: params.job.atsType || 'generic',
      mode: params.mode || 'review',
      status: 'queued',
      profileId: params.profile.id,
      tailoredResumePath: params.tailoredResumePath,
      coverLetterText: params.coverLetterText,
      filledFields: [],
      reviewChecklist: [],
      stopReason: 'none',
      timeline: [],
      createdAt: now,
      updatedAt: now,
    };

    this.applications.set(id, record);
    if (params.job.descriptionMarkdown) this.jobDescriptions.set(id, params.job.descriptionMarkdown);
    if (params.coverLetterPath) this.coverLetterPaths.set(id, params.coverLetterPath);
    if (params.academicDocuments) this.academicDocuments.set(id, params.academicDocuments);
    return record;
  }

  getApplication(id: string): ApplicationRecord | undefined {
    return this.applications.get(id);
  }

  getAllApplications(): ApplicationRecord[] {
    return Array.from(this.applications.values());
  }

  executeApplication(
    id: string,
    contextParams: {
      profile: UserProfile;
      tailoredResumePath?: string;
      coverLetterText?: string;
      coverLetterPath?: string;
      answers?: Record<string, string>;
      academicDocuments?: Record<string, string>;
    }
  ): Promise<ApplicationRecord> {
    const running = this.fillsInFlight.get(id);
    if (running) return running;
    const run = this.executeApplicationNow(id, contextParams).finally(() => this.fillsInFlight.delete(id));
    this.fillsInFlight.set(id, run);
    return run;
  }

  /** Whether the form of this application is being filled right now. */
  isFilling(id: string): boolean {
    return this.fillsInFlight.has(id);
  }

  private async executeApplicationNow(
    id: string,
    contextParams: {
      profile: UserProfile;
      tailoredResumePath?: string;
      coverLetterText?: string;
      coverLetterPath?: string;
      answers?: Record<string, string>;
      academicDocuments?: Record<string, string>;
    }
  ): Promise<ApplicationRecord> {
    const record = this.applications.get(id);
    if (!record) {
      throw new Error(`Application with ID ${id} not found`);
    }
    if (contextParams.coverLetterPath) this.coverLetterPaths.set(id, contextParams.coverLetterPath);
    if (contextParams.academicDocuments) this.academicDocuments.set(id, contextParams.academicDocuments);

    // B5: Clear any previous stop reason/message on new fill attempt
    record.status = 'filling';
    record.stopReason = 'none';
    record.stopMessage = undefined;
    record.updatedAt = new Date().toISOString();

    // B4: Prune dead sessions before checking existing session or concurrency limits
    await this.pruneDeadSessions();

    // B3: Reuse existing live session (bring window to front & re-run fill) instead of relaunching
    const existingSession = this.contexts.get(id);
    if (existingSession) {
      const alive =
        !existingSession.page.isClosed() &&
        existingSession.context.browser()?.isConnected() !== false;
      if (alive) {
        try {
          await existingSession.page.bringToFront().catch(() => {});
          const fillContext: FormFillerContext = {
            profile: contextParams.profile,
            tailoredResumePath: contextParams.tailoredResumePath || record.tailoredResumePath,
            coverLetterText: contextParams.coverLetterText || record.coverLetterText,
            coverLetterPath: this.coverLetterPaths.get(id),
            academicDocuments: this.academicDocuments.get(id),
            answers: contextParams.answers,
            company: record.company,
            jobTitle: record.jobTitle,
            jobDescription: this.jobDescriptions.get(id),
            assistant: this.options.answerAssistant,
            mode: record.mode,
            userEditedSelectors: existingSession.userEditedSelectors,
          };
          existingSession.fillContext = fillContext;

          const result: FillResult = await this.runFill(id, existingSession, record, fillContext);
          record.status = result.status;
          record.stopReason = result.stopReason;
          record.stopMessage = result.stopMessage;
          record.filledFields = result.filledFields;
          record.reviewChecklist = result.reviewChecklist;
          record.screenshotBeforeSubmit = result.screenshotBeforeSubmit;
          record.screenshotConfirmation = result.screenshotConfirmation;
          record.updatedAt = new Date().toISOString();

          if (result.status === 'submitted') {
            record.submittedAt = new Date().toISOString();
            await this.cleanupSession(id);
          } else if (result.status !== 'needs_review' && result.status !== 'needs_user') {
            await this.cleanupSession(id);
          }
          return record;
        } catch {
          await this.cleanupSession(id);
        }
      } else {
        await this.cleanupSession(id);
      }
    }

    const browserExe = this.options.browserExecutablePath || this.getBrowserPath();
    if (!browserExe) {
      record.status = 'failed';
      record.stopReason = 'unrecognized_page';
      record.stopMessage = 'No system browser (Chrome/Edge) found to execute application automation.';
      record.updatedAt = new Date().toISOString();
      return record;
    }

    // B2: One review window at a time; never return failed because of the limit — queue instead
    const maxContexts = this.options.maxConcurrentContexts ?? (record.mode === 'review' ? 1 : 2);
    if (this.contexts.size >= maxContexts && !this.contexts.has(id)) {
      record.status = 'ready_to_fill';
      record.stopReason = 'none';
      record.stopMessage = undefined;
      record.updatedAt = new Date().toISOString();
      return record;
    }

    const safeSessionId = id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const tempDir = path.join(this.getBrowserSessionsRoot(), safeSessionId);
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    // Protect Windows OS account from failed-logon lockouts (ported from flash-rive fix)
    seedChromiumProfile(tempDir);

    const headless = this.options.headless ?? (record.mode === 'review' ? false : true);
    const launchArgs: string[] = [];
    if (!headless && this.options.windowBounds) {
      const b = this.options.windowBounds;
      launchArgs.push(`--window-position=${Math.round(b.x)},${Math.round(b.y)}`);
      launchArgs.push(`--window-size=${Math.round(b.width)},${Math.round(b.height)}`);
    }

    let browserContext: BrowserContext | null = null;
    try {
      try {
        browserContext = await chromium.launchPersistentContext(tempDir, {
          executablePath: browserExe,
          headless,
          args: launchArgs,
          viewport: { width: 1280, height: 900 },
        });
      } catch (launchErr: any) {
        record.status = 'failed';
        record.stopReason = 'browser_launch_failed';
        record.stopMessage = `Failed to launch Chrome/Edge browser: ${sanitizeAutomationError(launchErr)}`;
        record.updatedAt = new Date().toISOString();
        await this.cleanupSession(id);
        return record;
      }

      const page = await browserContext.newPage();
      const userEditedSelectors = new Set<string>();
      const fillContext: FormFillerContext = {
        profile: contextParams.profile,
        tailoredResumePath: contextParams.tailoredResumePath || record.tailoredResumePath,
        coverLetterText: contextParams.coverLetterText || record.coverLetterText,
        coverLetterPath: this.coverLetterPaths.get(id),
        academicDocuments: this.academicDocuments.get(id),
        answers: contextParams.answers,
        company: record.company,
        jobTitle: record.jobTitle,
        jobDescription: this.jobDescriptions.get(id),
        assistant: this.options.answerAssistant,
        mode: record.mode,
        userEditedSelectors,
      };
      this.contexts.set(id, {
        context: browserContext,
        page,
        tempDir,
        userEditedSelectors,
        fillContext,
      });
      this.registerCloseListeners(id, browserContext, page);

      // Navigate to apply URL
      await page.goto(record.applyUrl, { waitUntil: 'load', timeout: 30000 });
      await this.attachFieldWatchers(id, page);

      const session = this.contexts.get(id);
      if (!session) throw new Error('The browser window was closed before form filling completed.');
      const result: FillResult = await this.runFill(id, session, record, fillContext);

      record.status = result.status;
      record.stopReason = result.stopReason;
      record.stopMessage = result.stopMessage;
      record.filledFields = result.filledFields;
      record.reviewChecklist = result.reviewChecklist;
      record.screenshotBeforeSubmit = result.screenshotBeforeSubmit;
      record.screenshotConfirmation = result.screenshotConfirmation;
      record.updatedAt = new Date().toISOString();

      if (result.status === 'submitted') {
        record.submittedAt = new Date().toISOString();
        await this.cleanupSession(id);
      } else if (result.status === 'needs_user') {
        await page.bringToFront().catch(() => {});
      } else if (result.status === 'needs_review') {
        // Keep context alive for user review or confirmation
      } else {
        await this.cleanupSession(id);
      }

      return record;
    } catch (err: any) {
      record.status = 'failed';
      record.stopReason = 'unrecognized_page';
      record.stopMessage = sanitizeAutomationError(err);
      record.updatedAt = new Date().toISOString();
      await this.cleanupSession(id);
      return record;
    }
  }

  /**
   * Watches the applicant's own edits in the review window. The page marks whatever was changed
   * (an input, a Yes/No button, the dropdown an option was picked in) with data-kaarjoo-edited;
   * the engine then maps those marks to questions, so it works for every selector style.
   */
  private async attachFieldWatchers(appId: string, page: Page): Promise<void> {
    try {
      await page.exposeFunction('__kaarjooFieldChanged', async () => {
        const session = this.contexts.get(appId);
        const record = this.applications.get(appId);
        if (!session || !record) return;
        const filler = session.filler ?? this.getFiller(record.applyUrl);
        const fields = await filler.detectFields(session.page);
        const edited = await session.page
          .evaluate(
            (groups) =>
              groups
                .filter((g) =>
                  g.selectors.some((sel) => {
                    try {
                      const el = document.querySelector(sel);
                      return !!el && (el.getAttribute('data-kaarjoo-edited') === '1' || !!el.closest('[data-kaarjoo-edited]'));
                    } catch {
                      return false;
                    }
                  })
                )
                .map((g) => g.selector),
            fields.map((f) => ({
              selector: f.selector,
              selectors: [f.selector, ...((f.options ?? []).map((o) => o.selector).filter(Boolean) as string[])],
            }))
          )
          .catch(() => [] as string[]);
        for (const sel of edited) session.userEditedSelectors.add(sel);
        const { reviewChecklist } = await filler.readBackChecklist(
          session.page,
          fields,
          session.mappedValues,
          undefined,
          session.userEditedSelectors,
          session.suggestions
        );
        record.reviewChecklist = reviewChecklist;
        record.updatedAt = new Date().toISOString();
        this.options.onFieldChanged?.(appId, reviewChecklist);
      });
    } catch {
      // Already exposed on this page
    }

    await ensurePageNameShim(page);
    await page
      .evaluate(() => {
        if ((window as any).__kaarjooWatcherAttached) return;
        (window as any).__kaarjooWatcherAttached = true;
        let lastCombobox: Element | null = null;
        const mark = (el: Element | null) => {
          if (el) el.setAttribute('data-kaarjoo-edited', '1');
        };
        const notify = () => (window as any).__kaarjooFieldChanged?.();
        const onInput = (ev: Event) => {
          if ((window as any).__kaarjooFilling) return;
          const target = ev.target as HTMLElement | null;
          if (!target || !/^(input|textarea|select)$/i.test(target.tagName)) return;
          mark(target);
          notify();
        };
        document.addEventListener('input', onInput, true);
        document.addEventListener('change', onInput, true);
        document.addEventListener(
          'focusin',
          (ev) => {
            const t = ev.target as Element | null;
            if (t && t.getAttribute('role') === 'combobox') lastCombobox = t;
          },
          true
        );
        document.addEventListener(
          'click',
          (ev) => {
            if ((window as any).__kaarjooFilling) return;
            const target = ev.target as Element | null;
            if (!target) return;
            const button = target.closest('button[data-option]');
            if (button) {
              mark(button);
              setTimeout(notify, 50);
              return;
            }
            if (target.closest('[role="option"]') && lastCombobox) {
              mark(lastCombobox);
              setTimeout(notify, 80);
            }
          },
          true
        );
      })
      .catch(() => {});
  }

  /**
   * Fills specific questions in the open review window with answers the applicant gave in the
   * app (e.g. from the "Kaarjoo needs answers" card). A question with options only accepts one
   * of its own options. Returns the refreshed checklist.
   */
  async answerFields(
    id: string,
    answers: Array<{ fieldId: string; label?: string; value: string }>
  ): Promise<{
    reviewChecklist: ReviewChecklistItem[];
    missingRequiredFields: string[];
    results: Array<{ fieldId: string; ok: boolean; error?: string }>;
  }> {
    const record = this.applications.get(id);
    const session = this.contexts.get(id);
    if (!record) throw new Error(`Application ${id} not found`);
    if (!session || session.page.isClosed()) throw new Error(`Active browser session for application ${id} expired or closed`);

    const page = session.page;
    const filler = session.filler ?? this.getFiller(record.applyUrl);
    const fields = await filler.detectFields(page);
    const results: Array<{ fieldId: string; ok: boolean; error?: string }> = [];
    session.mappedValues = session.mappedValues ?? new Map();

    await page.evaluate(() => {
      (window as any).__kaarjooFilling = true;
    }).catch(() => {});
    try {
      const wanted = fields.filter((f) => answers.some((a) => a.fieldId === f.id || (a.label && a.label === f.label)));
      await readComboboxOptions(page, wanted);
      for (const answer of answers) {
        const field = fields.find((f) => f.id === answer.fieldId) ?? fields.find((f) => answer.label !== undefined && f.label === answer.label);
        if (!field) {
          results.push({ fieldId: answer.fieldId, ok: false, error: 'This question is no longer on the form' });
          continue;
        }
        const mapping = resolveMapping(field, { value: answer.value, confidence: 1, source: 'user', category: 'screening' });
        if (!mapping) {
          results.push({ fieldId: answer.fieldId, ok: false, error: `"${answer.value}" is not one of the choices` });
          continue;
        }
        try {
          await filler.fillOneField(page, field, mapping);
          session.mappedValues.set(field.selector, mapping);
          results.push({ fieldId: answer.fieldId, ok: true });
        } catch (err) {
          results.push({ fieldId: answer.fieldId, ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      }
    } finally {
      await page.evaluate(() => {
        (window as any).__kaarjooFilling = false;
      }).catch(() => {});
    }

    const { reviewChecklist, missingRequiredFields } = await filler.readBackChecklist(
      page,
      fields,
      session.mappedValues,
      undefined,
      session.userEditedSelectors,
      session.suggestions
    );
    record.reviewChecklist = reviewChecklist;
    record.updatedAt = new Date().toISOString();
    this.options.onFieldChanged?.(id, reviewChecklist);
    return { reviewChecklist, missingRequiredFields, results };
  }

  async resumeApplication(
    id: string,
    contextParams?: {
      profile?: UserProfile;
      tailoredResumePath?: string;
      coverLetterText?: string;
      answers?: Record<string, string>;
    }
  ): Promise<ApplicationRecord> {
    const record = this.applications.get(id);
    const session = this.contexts.get(id);
    if (!record || !session) {
      throw new Error(`No active browser session to resume for application ${id}`);
    }

    const captcha = await detectCaptchaInPage(session.page);
    if (captcha.detected) {
      await session.page.bringToFront().catch(() => {});
      record.status = 'needs_user';
      record.stopReason = 'captcha_detected';
      record.stopMessage = 'CAPTCHA is still present. Please complete it in the browser window.';
      record.updatedAt = new Date().toISOString();
      return record;
    }

    const loginWall = await detectLoginWall(session.page);
    if (loginWall.detected) {
      await session.page.bringToFront().catch(() => {});
      record.status = 'needs_user';
      record.stopReason = 'login_wall';
      record.stopMessage = `Login wall still present: ${loginWall.reason}`;
      record.updatedAt = new Date().toISOString();
      return record;
    }

    const fillContext: FormFillerContext = {
      profile: contextParams?.profile ?? session.fillContext!.profile,
      tailoredResumePath:
        contextParams?.tailoredResumePath ?? session.fillContext?.tailoredResumePath ?? record.tailoredResumePath,
      coverLetterText:
        contextParams?.coverLetterText ?? session.fillContext?.coverLetterText ?? record.coverLetterText,
      // New answers win; answers the first fill had (such as the academic ones) stay.
      answers: contextParams?.answers ? { ...(session.fillContext?.answers ?? {}), ...contextParams.answers } : session.fillContext?.answers,
      academicDocuments: this.academicDocuments.get(id),
      mode: record.mode,
      userEditedSelectors: session.userEditedSelectors,
    };
    session.fillContext = fillContext;
    await this.attachFieldWatchers(id, session.page);

    const result = await this.runFill(id, session, record, fillContext);
    record.status = result.status;
    record.stopReason = result.stopReason;
    record.stopMessage = result.stopMessage;
    record.filledFields = result.filledFields;
    record.reviewChecklist = result.reviewChecklist;
    record.screenshotBeforeSubmit = result.screenshotBeforeSubmit;
    record.updatedAt = new Date().toISOString();
    return record;
  }

  async submitReviewedApplication(
    id: string,
    rehydrate?: {
      submitAttemptId?: string;
      profile?: UserProfile;
      job?: JobPosting;
      tailoredResumePath?: string;
      coverLetterText?: string;
      acceptedMismatchIds?: string[];
    }
  ): Promise<ApplicationRecord & { refilled?: boolean; submitStatus?: 'verified' | 'unverified' | 'failed' }> {
    const attemptId = rehydrate?.submitAttemptId;
    if (attemptId && this.completedAttemptIds.has(attemptId)) {
      throw new Error(`Submit attempt ${attemptId} already completed (idempotent guard)`);
    }
    if (this.fillsInFlight.has(id)) {
      throw new Error('The form is still being filled. Wait until Kaarjoo shows it is ready, then submit.');
    }
    if (this.submittingIds.has(id)) {
      throw new Error(`Application ${id} submission is already in flight`);
    }

    let record = this.applications.get(id);
    let session = this.contexts.get(id);
    if (session && session.page.isClosed()) {
      await this.cleanupSession(id);
      session = undefined;
    }

    // P0-5: Rehydrate must NEVER auto-submit without user reviewing the newly filled form!
    if ((!record || !session) && rehydrate?.profile && rehydrate?.job) {
      record = this.queueApplication({
        id,
        job: rehydrate.job,
        profile: rehydrate.profile,
        mode: 'review',
        tailoredResumePath: rehydrate.tailoredResumePath,
        coverLetterText: rehydrate.coverLetterText,
      });
      record = await this.executeApplication(id, {
        profile: rehydrate.profile,
        tailoredResumePath: rehydrate.tailoredResumePath,
        coverLetterText: rehydrate.coverLetterText,
      });
      return { ...record, refilled: true };
    }

    if (!record) {
      throw new Error(`Application ${id} not found`);
    }

    if (record.status !== 'needs_review') {
      throw new Error(`Application ${id} is not in 'needs_review' state (current: ${record.status})`);
    }

    if (!session) {
      throw new Error(`Active browser session for application ${id} expired or closed`);
    }

    const filler = session.filler ?? this.getFiller(record.applyUrl);

    // Re-read all fields from live DOM before submitting
    const fields = await filler.detectFields(session.page);
    const { reviewChecklist, missingRequiredFields } = await filler.readBackChecklist(
      session.page,
      fields,
      session.mappedValues,
      undefined,
      session.userEditedSelectors
    );
    record.reviewChecklist = reviewChecklist;

    const acceptedSet = new Set(rehydrate?.acceptedMismatchIds ?? []);
    const blockingItems = reviewChecklist.filter(
      (item) =>
        item.status === 'empty_required' ||
        item.status === 'failed' ||
        (item.status === 'mismatch' && !item.acceptedMismatch && !acceptedSet.has(item.id))
    );

    if (blockingItems.length > 0 || missingRequiredFields.length > 0) {
      const labels = blockingItems.map((b) => b.label).join(', ') || missingRequiredFields.join(', ');
      throw new Error(`Cannot submit: blocking fields require review (${labels})`);
    }

    record.status = 'submitting';
    record.updatedAt = new Date().toISOString();

    this.submittingIds.add(id);
    let keepSessionOpen = false;
    let submitStatus: 'verified' | 'unverified' | 'failed' = 'failed';
    try {
      const submitResult = await filler.submitForm(session.page);
      submitStatus = submitResult.status;

      if (submitResult.submitButtonNotFound) {
        keepSessionOpen = true;
        await session.page.bringToFront().catch(() => {});
        record.status = 'needs_user';
        record.stopReason = 'unrecognized_page';
        record.stopMessage =
          'Submit button not found automatically. Please click Submit in the open Chrome window.';
      } else if (submitResult.success) {
        record.status = 'submitted';
        record.submittedAt = new Date().toISOString();
        record.screenshotConfirmation = submitResult.screenshotConfirmation;
        if (attemptId) this.completedAttemptIds.add(attemptId);
      } else {
        // Submit was clicked but no confirmation appeared: often the form refused it (a required
        // field, an upload still running, a CAPTCHA). The window stays open so the user can see
        // the page, fix it or confirm it was sent (2026-12-01: it was closed, hiding the reason).
        keepSessionOpen = true;
        await session.page.bringToFront().catch(() => {});
        const formErrors = await filler.readFormErrors(session.page);
        record.status = 'needs_user';
        record.stopReason = 'submit_unverified';
        record.screenshotConfirmation = submitResult.screenshotConfirmation;
        record.stopMessage = formErrors.length
          ? `Submit was clicked but no confirmation appeared. The form shows: ${formErrors.join(' | ')}`
          : 'Submit was clicked but no confirmation appeared. Check the open browser window.';
      }
    } finally {
      this.submittingIds.delete(id);
      if (!keepSessionOpen) {
        await this.cleanupSession(id);
      }
    }

    record.updatedAt = new Date().toISOString();
    return { ...record, submitStatus };
  }

  async cancelApplication(id: string): Promise<ApplicationRecord> {
    const record = this.applications.get(id);
    if (!record) {
      throw new Error(`Application ${id} not found`);
    }

    record.status = 'cancelled';
    record.updatedAt = new Date().toISOString();
    await this.cleanupSession(id);
    return record;
  }

  private async cleanupSession(id: string): Promise<void> {
    const session = this.contexts.get(id);
    if (session) {
      this.closingIds.add(id);
      this.contexts.delete(id);
      try {
        await session.context.close();
      } catch {
        // ignore
      }
      if (session.tempDir) {
        try {
          fs.rmSync(session.tempDir, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
      this.closingIds.delete(id);
    }
  }

  private getBrowserPath(): string | undefined {
    const browsers = discoverSystemBrowsers();
    const chrome = browsers.find((b) => b.name === 'chrome');
    if (chrome) return chrome.executablePath;
    const edge = browsers.find((b) => b.name === 'msedge');
    if (edge) return edge.executablePath;
    return browsers[0]?.executablePath;
  }
}

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).host || rawUrl;
  } catch {
    return rawUrl;
  }
}
