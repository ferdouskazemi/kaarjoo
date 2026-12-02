import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, ChevronUp, ExternalLink, Loader2, Pause, RotateCcw, Send, SkipForward, X } from 'lucide-react';
import { commands } from '../../bindings.js';
import { useApplications } from '../../queries/index.js';
import { useAppStore } from '../../stores/appStore.js';
import { useApplicationStore } from '../../stores/applicationStore.js';
import { batchItemState, isBatchSettled, useBatchStore, type BatchItemState } from '../../stores/batchStore.js';
import { formatNumber } from '../../utils/formatters.js';
import { formatStopReason, formatUserFriendlyError } from '../../utils/errorMessages.js';
import { drawerVariants } from '../../styles/motion.js';
import { Button } from '../ui/Button.js';
import { CompanyAvatar } from './CompanyAvatar.js';
import { logoKey, useLogoStore } from '../../stores/logoStore.js';

const STATE_STYLES: Record<BatchItemState, string> = {
  waiting: 'bg-surface-3 text-muted',
  tailoring: 'bg-accent-weak text-accent-text',
  filling: 'bg-accent-weak text-accent-text',
  ready: 'bg-success-weak text-success',
  sent: 'bg-success-weak text-success',
  skipped: 'bg-warning-weak text-warning',
  skipped_by_user: 'bg-surface-3 text-text-2',
  removed: 'bg-surface-3 text-muted',
};

/**
 * Floating panel that follows one batch run: tailoring, then one review window at a time.
 * Filled forms wait for the user's Submit or Skip; anything that cannot be filled is
 * skipped with its reason and the next job opens automatically.
 */
export const BatchPanel: React.FC = () => {
  const { t, i18n } = useTranslation();
  const logos = useLogoStore((s) => s.logos);
  const queryClient = useQueryClient();
  const { phase, jobs, appIds, skippedByUser, error, minimized, stop, markSkipped, setMinimized, dismiss } = useBatchStore();
  const { data: applications = [], refetch } = useApplications();
  const { setCurrentView } = useAppStore();
  const { setActiveApplicationId } = useApplicationStore();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (phase === 'idle') return;
    const unlisteners: Array<() => void> = [];
    import('@tauri-apps/api/event')
      .then(async ({ listen }) => {
        unlisteners.push(await listen('app:application-updated', () => void refetch()));
        unlisteners.push(await listen('engine:application:sessionClosed', () => void refetch()));
      })
      .catch(() => {});
    const poll = setInterval(() => void refetch(), 4000);
    return () => {
      clearInterval(poll);
      for (const fn of unlisteners) fn();
    };
  }, [phase, refetch]);

  const rows = useMemo(() => {
    return jobs.map((job) => {
      const app = applications.find((a) => a.jobId === job.id && (appIds.length === 0 || appIds.includes(a.id)));
      const state = batchItemState(app?.status, {
        phase,
        skippedByUser: app ? skippedByUser.includes(app.id) : false,
      });
      return { job, app, state };
    });
  }, [jobs, applications, appIds, phase, skippedByUser]);

  if (phase === 'idle') return null;

  const counts = rows.reduce<Record<BatchItemState, number>>(
    (acc, r) => ({ ...acc, [r.state]: (acc[r.state] ?? 0) + 1 }),
    { waiting: 0, tailoring: 0, filling: 0, ready: 0, sent: 0, skipped: 0, skipped_by_user: 0, removed: 0 }
  );
  const settled = isBatchSettled(rows.map((r) => r.state));
  const total = rows.length;
  const finished = counts.sent + counts.skipped + counts.skipped_by_user + counts.removed;
  const pct = total ? Math.round(((finished + counts.ready * 0.9) / total) * 100) : 0;
  const n = (v: number) => formatNumber(v, i18n.language);

  const run = async (id: string, fn: () => Promise<{ status: 'ok' | 'error'; error?: string }>) => {
    setBusyId(id);
    setActionError(null);
    try {
      const res = await fn();
      if (res.status === 'error') throw new Error(res.error);
      await queryClient.invalidateQueries({ queryKey: ['applications'] });
    } catch (err) {
      setActionError(formatUserFriendlyError(err, t));
    } finally {
      setBusyId(null);
    }
  };

  const title =
    phase === 'preparing'
      ? t('batch.titlePreparing', { count: total, n: n(total) })
      : settled
      ? t('batch.titleDone')
      : t('batch.titleApplying', { count: total, n: n(total) });

  return (
    <motion.aside
      variants={drawerVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      role="region"
      aria-label={t('batch.panelLabel')}
      className="fixed bottom-6 end-6 z-50 w-[460px] max-w-[calc(100vw-3rem)] bg-surface border border-border-strong rounded-[20px] shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="p-5 pb-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-text truncate">{title}</h2>
          <div className="flex items-center gap-1 shrink-0">
            {!settled && phase !== 'stopped' && (
              <Button variant="ghost" size="sm" onClick={() => void stop()}>
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('batch.stop')}</span>
              </Button>
            )}
            <button
              type="button"
              onClick={() => setMinimized(!minimized)}
              aria-label={minimized ? t('batch.expand') : t('batch.minimize')}
              className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-[var(--radius-sm)] text-muted hover:text-text hover:bg-surface-2 cursor-pointer"
            >
              {minimized ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {(settled || phase === 'stopped' || error) && (
              <button
                type="button"
                onClick={dismiss}
                aria-label={t('batch.close')}
                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-[var(--radius-sm)] text-muted hover:text-text hover:bg-surface-2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="h-1.5 w-full rounded-full bg-surface-3 overflow-hidden">
          <motion.div
            className="h-full rounded-full bg-accent"
            initial={false}
            animate={{ width: `${Math.max(phase === 'preparing' ? 8 : 4, pct)}%` }}
            transition={{ type: 'spring', stiffness: 120, damping: 20 }}
          />
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-2">
          <span>{t('batch.countSent', { n: n(counts.sent) })}</span>
          <span>{t('batch.countReady', { n: n(counts.ready) })}</span>
          <span>{t('batch.countSkipped', { n: n(counts.skipped + counts.skipped_by_user) })}</span>
          <span>{t('batch.countWaiting', { n: n(counts.waiting + counts.tailoring + counts.filling) })}</span>
        </div>

        {phase === 'stopped' && !settled && <p className="text-xs text-warning">{t('batch.stoppedNote')}</p>}
        {(error || actionError) && <p className="text-xs text-danger">{actionError ?? formatUserFriendlyError(error, t)}</p>}
      </div>

      <AnimatePresence initial={false}>
        {!minimized && (
          <motion.ul
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="border-t border-border max-h-[50vh] overflow-y-auto px-3 py-2 flex flex-col gap-1.5"
          >
            {rows.map(({ job, app, state }) => (
              <li key={job.id} className="rounded-[var(--radius-md)] bg-surface-2/60 p-2.5 flex flex-col gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CompanyAvatar name={job.company} size="sm" logo={logos[logoKey(job.company)]} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-text truncate">{job.title}</div>
                    <div className="text-xs text-muted truncate">{job.company}</div>
                  </div>
                  <span className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${STATE_STYLES[state]}`}>
                    {(state === 'tailoring' || state === 'filling') && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                    {state === 'sent' && <Check className="w-3 h-3" aria-hidden="true" />}
                    {t(`batch.state.${state}`)}
                  </span>
                </div>

                {state === 'skipped' && app && (
                  <div className="flex items-start justify-between gap-2 text-xs text-text-2 ps-9">
                    <span className="line-clamp-2">{formatStopReason(app.stopReason ?? undefined, app.stopMessage ?? undefined, t)}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={busyId === app.id}
                      onClick={() => void run(app.id, () => commands.applicationsExecuteReview(app.id))}
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('batch.retry')}</span>
                    </Button>
                  </div>
                )}

                {state === 'ready' && app && (app.missingRequiredFields?.length ?? 0) > 0 && (
                  <div className="flex items-center justify-between gap-2 ps-9">
                    <span className="text-xs text-warning">
                      {t('batch.needsAnswers', {
                        count: app.missingRequiredFields!.length,
                        n: formatNumber(app.missingRequiredFields!.length, i18n.language),
                      })}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={busyId === app.id}
                        onClick={() => {
                          markSkipped(app.id);
                          void run(app.id, () => commands.applicationsSkipReview(app.id));
                        }}
                      >
                        <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('batch.skip')}</span>
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setActiveApplicationId(app.id);
                          setCurrentView('queue');
                          setMinimized(true);
                        }}
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('batch.answer')}</span>
                      </Button>
                    </div>
                  </div>
                )}

                {state === 'ready' && app && (app.missingRequiredFields?.length ?? 0) === 0 && (
                  <div className="flex items-center justify-between gap-2 ps-9">
                    <span className="text-xs text-text-2">{t('batch.readyHint')}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setActiveApplicationId(app.id);
                          setCurrentView('queue');
                          setMinimized(true);
                        }}
                        aria-label={t('batch.openReview')}
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={busyId === app.id}
                        onClick={() => {
                          markSkipped(app.id);
                          void run(app.id, () => commands.applicationsSkipReview(app.id));
                        }}
                      >
                        <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('batch.skip')}</span>
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={busyId === app.id}
                        onClick={() => void run(app.id, () => commands.applicationsSubmitReviewed(app.id))}
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('batch.submit')}</span>
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </motion.aside>
  );
};
