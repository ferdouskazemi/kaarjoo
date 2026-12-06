import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { usePipelineStore } from '../../stores/pipelineStore.js';
import { useAppStore } from '../../stores/appStore.js';
import { commands } from '../../bindings.js';
import { drawerVariants, pillVariants, staggerDelay } from '../../styles/motion.js';
import { formatNumber } from '../../utils/formatters.js';
import { formatStopReason, formatUserFriendlyError } from '../../utils/errorMessages.js';
import { Button } from '../ui/Button.js';
import { LiveDiscoveryFeed } from './LiveDiscoveryFeed.js';
import { Badge } from '../ui/Badge.js';
import { AlertTriangle, Check, Pause, X } from 'lucide-react';

export const ActivityPill: React.FC = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { setCurrentView, demoMode, currentView } = useAppStore();
  const {
    isVisible,
    isRunning,
    status,
    steps,
    discoveredJobs,
    liveJobs,
    currentItemIndex,
    totalItems,
    errorMessage,
    startApplyStage,
    cancelPipeline,
    dismissPipeline,
    removeJob,
  } = usePipelineStore();

  const [drawerOpen, setDrawerOpen] = useState(false);

  // Auto-hide done pill after 8s when drawer is closed
  useEffect(() => {
    if (status !== 'completed' || drawerOpen) return;
    const timer = setTimeout(() => {
      dismissPipeline();
    }, 8000);
    return () => clearTimeout(timer);
  }, [status, drawerOpen, dismissPipeline]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const hasError = status === 'error' || Boolean(errorMessage);
  const showPill = isVisible && (isRunning || hasError || status === 'completed' || discoveredJobs.length > 0);
  // On the Jobs page the search bar and the list already show a search: no second "View list".
  const searchOnly = status === 'discovering' || status === 'discovered';
  if (currentView === 'jobs' && searchOnly && !hasError && !drawerOpen) return null;

  if (!showPill && !drawerOpen) return null;

  const total = Math.max(1, totalItems || discoveredJobs.length || 1);
  const doneCount = discoveredJobs.filter((j) => j.itemStatus === 'done').length;
  const pct =
    status === 'completed'
      ? 100
      : Math.min(95, Math.round(((doneCount || currentItemIndex) / total) * 100));

  const fmt = (n: number) => formatNumber(n, i18n.language);
  const formatList = (items: string[]) =>
    new Intl.ListFormat(i18n.language, { style: 'short', type: 'unit' }).format(items);

  const pillLabel = hasError
    ? t('pipeline.activity.pillActionNeeded')
    : status === 'completed'
    ? t('pipeline.activity.pillReady', { n: fmt(doneCount || discoveredJobs.length) })
    : status === 'discovered'
    ? t('pipeline.activity.pillDiscovered', { n: fmt(discoveredJobs.length) })
    : status === 'discovering'
    ? liveJobs.length > 0
      ? t('pipeline.activity.pillDiscoveringCount', { count: liveJobs.length, n: fmt(liveJobs.length) })
      : t('pipeline.activity.pillDiscovering')
    : t('pipeline.activity.pillPreparing', {
        current: fmt(Math.min(currentItemIndex + 1, total)),
        total: fmt(total),
      });

  return (
    <>
      {/* Scrim & 440px Drawer */}
      <AnimatePresence>
        {drawerOpen && (
          <div className="fixed inset-0 z-40">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawerOpen(false)}
              className="absolute inset-0 bg-bg/60 backdrop-blur-[1px]"
            />
            <motion.aside
              variants={drawerVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              role="dialog"
              aria-label={t('pipeline.activity.drawerLabel')}
              className="absolute bottom-6 end-6 w-[580px] max-w-[calc(100vw-3rem)] bg-surface border border-border-strong rounded-[20px] shadow-2xl p-6 flex flex-col gap-5 z-50"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-text">{t('pipeline.activity.drawerTitle')}</h2>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label={t('pipeline.activity.closeDrawer')}
                  className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-[var(--radius-sm)] text-muted hover:text-text hover:bg-surface-2 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* 3 plain steps */}
              <div className="flex flex-col gap-1.5 text-sm">
                {[
                  { key: 'discover', label: t('pipeline.activity.stepDiscover'), state: steps.discover },
                  { key: 'tailor', label: t('pipeline.activity.stepTailor'), state: steps.tailor },
                  { key: 'prefill', label: t('pipeline.activity.stepPrefill'), state: steps.prefill },
                ].map((s, idx) => (
                  <div key={s.key} className="flex items-center gap-3">
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        s.state === 'done'
                          ? 'bg-success text-bg'
                          : s.state === 'running'
                          ? 'border-2 border-accent text-accent-text'
                          : 'border border-border-strong text-muted'
                      }`}
                    >
                      {s.state === 'done' ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                    </span>
                    <span className={s.state === 'pending' ? 'text-muted' : 'text-text font-medium'}>
                      {s.label}
                    </span>
                  </div>
                ))}
              </div>

              {errorMessage && (
                <div className="p-3 rounded-[var(--radius-md)] bg-warning-weak border border-warning/30 flex items-start gap-2.5 text-sm text-text">
                  <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{t('pipeline.activity.attentionTitle')}</div>
                    <p className="text-xs text-text-2 mt-0.5 line-clamp-3">
                      {formatUserFriendlyError(errorMessage, t)}
                    </p>
                  </div>
                </div>
              )}

              {/* While searching: the jobs found so far, live. */}
              {(status === 'discovering' || status === 'discovered') && <LiveDiscoveryFeed compact maxItems={8} />}

              {/* Per-job rows sorted by score + company spread */}
              {status !== 'discovering' && status !== 'discovered' && discoveredJobs.length > 0 && (
                <div className="flex flex-col gap-2">
                  {(() => {
                    const uniqueCompanies = Array.from(
                      new Set(discoveredJobs.map((j) => j.company).filter(Boolean))
                    );
                    if (uniqueCompanies.length === 0) return null;
                    return (
                      <div className="text-xs text-muted flex items-center justify-between gap-2 px-1">
                        <span>
                          {t('pipeline.activity.acrossOrgs', {
                            count: uniqueCompanies.length,
                            n: fmt(uniqueCompanies.length),
                          })}{' '}
                          <span className="text-text-2">
                            {formatList(uniqueCompanies.slice(0, 4))}
                            {uniqueCompanies.length > 4 ? ` +${fmt(uniqueCompanies.length - 4)}` : ''}
                          </span>
                        </span>
                      </div>
                    );
                  })()}
                  <div className="flex flex-col gap-2.5 max-h-[380px] overflow-y-auto pr-1">
                  {[...discoveredJobs]
                    .sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0))
                    .map((job, idx) => (
                    <motion.div
                      key={job.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: staggerDelay(idx) }}
                      className="p-2.5 rounded-[var(--radius-md)] bg-surface-2 flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-text truncate">{job.title}</div>
                            <div className="text-xs text-muted truncate">{job.company}</div>
                          </div>
                        </div>
                        <Badge
                          tone={
                            job.itemStatus === 'done'
                              ? 'ok'
                              : job.itemStatus === 'error'
                              ? 'bad'
                              : job.itemStatus === 'pending'
                              ? 'neutral'
                              : 'info'
                          }
                        >
                          {job.itemStatus === 'done'
                            ? t('pipeline.activity.statusReady')
                            : job.itemStatus === 'error'
                            ? t('pipeline.activity.statusNeedsYou')
                            : job.itemStatus === 'pending'
                            ? t('pipeline.activity.statusWaiting')
                            : t('pipeline.activity.statusPreparing')}
                        </Badge>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-surface-3 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            job.itemStatus === 'done'
                              ? 'bg-success w-full'
                              : job.itemStatus === 'error'
                              ? 'bg-danger w-full'
                              : job.itemStatus === 'pending'
                              ? 'bg-accent w-0'
                              : 'bg-accent w-2/3'
                          }`}
                        />
                      </div>
                      {job.itemStatus === 'error' && (
                        <div className="flex items-center justify-between gap-2 text-xs text-danger pt-1">
                          <span className="truncate">
                            {job.errorText || job.stopReason
                              ? formatStopReason(job.stopReason, job.errorText, t)
                              : t('queue.needsAttention')}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                void startApplyStage({
                                  demoMode,
                                  lang: i18n.language,
                                  selectedJobIds: [job.id],
                                  onInvalidate: async () => {
                                    await queryClient.invalidateQueries();
                                  },
                                  onNavigateQueue: () => {
                                    setDrawerOpen(false);
                                    setCurrentView('queue');
                                  },
                                });
                              }}
                            >
                              <span>{t('queue.retryShort', { defaultValue: 'Retry' })}</span>
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => removeJob(job.id)}
                            >
                              <span>{t('queue.removeShort', { defaultValue: 'Remove' })}</span>
                            </Button>
                          </div>
                        </div>
                      )}
                    </motion.div>
                  ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
                {isRunning ? (
                  <Button variant="secondary" size="sm" onClick={cancelPipeline}>
                    <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('pipeline.activity.pause')}</span>
                  </Button>
                ) : (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        dismissPipeline();
                        setDrawerOpen(false);
                      }}
                    >
                      <span>{t('pipeline.activity.dismiss')}</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        void commands.applicationsCloseAll?.().then(() => queryClient.invalidateQueries());
                      }}
                    >
                      <span>{t('queue.closeAllWindows', { defaultValue: 'Close all browser windows' })}</span>
                    </Button>
                  </div>
                )}

                {status === 'discovered' && discoveredJobs.length > 0 ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      // Choosing and applying happens on the Jobs page (multi-select + batch run).
                      setDrawerOpen(false);
                      dismissPipeline();
                      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
                      setCurrentView('jobs');
                    }}
                  >
                    <span>{t('pipeline.activity.viewJobs', { count: discoveredJobs.length, n: fmt(discoveredJobs.length) })}</span>
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setDrawerOpen(false);
                      // Jobs being found are watched on the Jobs page; applications in the queue.
                      setCurrentView(status === 'discovering' ? 'jobs' : 'queue');
                    }}
                  >
                    <span>{status === 'discovering' ? t('pipeline.live.watch') : t('pipeline.activity.openApplications')}</span>
                  </Button>
                )}
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Floating Activity Pill */}
      <AnimatePresence>
        {showPill && !drawerOpen && (
          <motion.button
            type="button"
            variants={pillVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            onClick={() => {
              if (status === 'completed' && !hasError) {
                setCurrentView('queue');
                dismissPipeline();
              } else if (status === 'discovered' && !hasError) {
                dismissPipeline();
                void queryClient.invalidateQueries({ queryKey: ['jobs'] });
                setCurrentView('jobs');
              } else {
                setDrawerOpen(true);
              }
            }}
            className="fixed bottom-5 end-6 z-40 min-h-[44px] px-5 py-2.5 rounded-full bg-surface-2 border border-border-strong shadow-xl flex items-center gap-3 text-sm font-medium text-text hover:border-accent transition-colors cursor-pointer"
          >
            {hasError ? (
              <span className="w-2.5 h-2.5 rounded-full bg-warning animate-pulse shrink-0" />
            ) : status === 'completed' ? (
              <span className="w-5 h-5 rounded-full bg-success text-bg flex items-center justify-center shrink-0">
                <Check className="w-3 h-3" aria-hidden="true" />
              </span>
            ) : (
              <span
                className="w-5 h-5 rounded-full shrink-0 grid place-items-center"
                style={{
                  background: `conic-gradient(var(--accent) ${pct}%, var(--surface-3) 0)`,
                }}
              >
                <span className="w-3 h-3 rounded-full bg-surface-2" />
              </span>
            )}
            <span className="whitespace-nowrap">{pillLabel}</span>
          </motion.button>
        )}
      </AnimatePresence>
    </>
  );
};
