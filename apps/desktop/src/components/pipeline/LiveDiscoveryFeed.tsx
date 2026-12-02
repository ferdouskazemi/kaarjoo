import React, { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { useQueryClient } from '@tanstack/react-query';
import { Clock, Globe2, MapPin, Radar, Sparkles, X } from 'lucide-react';
import { usePipelineStore, type LiveJob } from '../../stores/pipelineStore.js';
import { logoKey, useLogoStore } from '../../stores/logoStore.js';
import { useAppStore } from '../../stores/appStore.js';
import { CompanyAvatar } from '../jobs/CompanyAvatar.js';
import { MatchScore } from '../jobs/MatchScore.js';
import { Button } from '../ui/Button.js';
import { formatNumber, formatRelativeTime } from '../../utils/formatters.js';
import { GOOD_MATCH_SCORE } from '../../utils/jobSelection.js';

/** How long a just-found job keeps its highlight. */
const FRESH_MS = 2500;

/**
 * The jobs a search finds, appearing one by one as each job board answers, then their match
 * scores once the search is scored (owner, 2026-12-02: "show them one by one as they are found,
 * with a nice animation, instead of an empty queue").
 */
export const LiveDiscoveryFeed: React.FC<{ compact?: boolean; maxItems?: number; onJobsPage?: boolean }> = ({ compact = false, maxItems, onJobsPage = false }) => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { setCurrentView } = useAppStore();
  const { status, liveJobs, liveProgress, isRunning, dismissPipeline } = usePipelineStore();
  const logos = useLogoStore((s) => s.logos);
  const requestLogos = useLogoStore((s) => s.request);
  const n = (v: number) => formatNumber(v, i18n.language);

  const scored = liveProgress?.phase === 'done';
  // While searching: newest arrival first. Once scored: best match first.
  const rows = useMemo(() => {
    const list = scored ? [...liveJobs].sort((a, b) => (b.matchScore ?? -1) - (a.matchScore ?? -1)) : liveJobs;
    return maxItems ? list.slice(0, maxItems) : list.slice(0, 120);
  }, [liveJobs, scored, maxItems]);

  const logoTargets = rows.slice(0, 40).map((j) => j.company).join('|');
  useEffect(() => {
    requestLogos(rows.slice(0, 40).map((j) => ({ company: j.company, canonicalUrl: j.canonicalUrl, applyUrl: j.applyUrl, atsType: j.atsType, companyLogoUrl: j.companyLogoUrl })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logoTargets]);

  if (!liveProgress && liveJobs.length === 0) return null;

  const goodCount = liveJobs.filter((j) => (j.matchScore ?? 0) >= GOOD_MATCH_SCORE).length;
  const companies = new Set(liveJobs.map((j) => j.company.toLowerCase())).size;
  const phase = liveProgress?.phase ?? 'done';
  const pct =
    phase === 'searching'
      ? liveProgress && liveProgress.sourcesTotal > 0
        ? Math.round((liveProgress.sourcesDone / liveProgress.sourcesTotal) * 100)
        : 4
      : phase === 'scoring'
        ? liveProgress && liveProgress.scoreTotal > 0
          ? Math.round((liveProgress.scored / liveProgress.scoreTotal) * 100)
          : 10
        : 100;

  const title =
    phase === 'searching'
      ? t('pipeline.live.searchingTitle')
      : phase === 'scoring'
        ? t('pipeline.live.scoringTitle')
        : t('pipeline.live.doneTitle', { count: liveJobs.length, n: n(liveJobs.length), good: n(goodCount) });
  const detail =
    phase === 'searching'
      ? t('pipeline.live.searchingDetail', {
          done: n(liveProgress?.sourcesDone ?? 0),
          total: n(liveProgress?.sourcesTotal ?? 0),
          count: liveJobs.length,
          n: n(liveJobs.length),
        })
      : phase === 'scoring'
        ? t('pipeline.live.scoringDetail', { done: n(liveProgress?.scored ?? 0), total: n(liveProgress?.scoreTotal ?? liveJobs.length) })
        : t('pipeline.live.doneDetail', { count: companies, n: n(companies) });

  return (
    <section
      aria-label={t('pipeline.live.label')}
      aria-live="polite"
      className={`shrink-0 rounded-2xl border border-border bg-surface overflow-hidden ${compact ? '' : 'shadow-lg'}`}
    >
      <div className={`relative ${compact ? 'px-4 py-3' : 'px-5 py-4'} border-b border-border flex items-center gap-3`}>
        <span className="relative w-9 h-9 shrink-0 rounded-xl bg-accent-weak text-accent-text grid place-items-center">
          {phase === 'done' ? <Sparkles className="w-4.5 h-4.5" aria-hidden="true" /> : <Radar className="w-4.5 h-4.5" aria-hidden="true" />}
          {phase !== 'done' && <span className="absolute inset-0 rounded-xl border-2 border-accent/50 animate-ping" aria-hidden="true" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className={`${compact ? 'text-sm' : 'text-base'} font-semibold text-text truncate`}>{title}</div>
          <div className="text-xs text-text-2 truncate">{detail}</div>
        </div>
        {onJobsPage && phase === 'done' && !isRunning && (
          <button
            type="button"
            onClick={dismissPipeline}
            aria-label={t('common.dismiss')}
            className="p-1.5 rounded-full text-muted hover:text-text hover:bg-surface-2 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
        {!compact && !onJobsPage && phase === 'done' && !isRunning && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              void queryClient.invalidateQueries({ queryKey: ['jobs'] });
              setCurrentView('jobs');
            }}
          >
            <span>{t('pipeline.live.openList')}</span>
          </Button>
        )}
        <div className="absolute bottom-0 inset-x-0 h-0.5 bg-surface-3" aria-hidden="true">
          <motion.div className="h-full bg-accent" initial={false} animate={{ width: `${pct}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="p-4 flex flex-col gap-2.5" aria-hidden="true">
          {Array.from({ length: compact ? 3 : 5 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 animate-pulse">
              <div className="w-9 h-9 rounded-xl bg-surface-3" />
              <div className="flex-1 flex flex-col gap-1.5">
                <div className="h-3 rounded bg-surface-3" style={{ width: `${60 - i * 7}%` }} />
                <div className="h-2.5 rounded bg-surface-2" style={{ width: `${38 - i * 4}%` }} />
              </div>
            </div>
          ))}
          <p className="text-xs text-muted pt-1">{t('pipeline.live.waitingFirst')}</p>
        </div>
      ) : (
        <ul role="list" className={`${compact ? 'max-h-[300px]' : 'max-h-[60vh]'} overflow-y-auto divide-y divide-border`}>
          <AnimatePresence initial={false}>
            {rows.map((job) => (
              <LiveRow key={job.id} job={job} compact={compact} logo={logos[logoKey(job.company)]} lang={i18n.language} />
            ))}
          </AnimatePresence>
        </ul>
      )}
    </section>
  );
};

const LiveRow: React.FC<{ job: LiveJob; compact: boolean; logo: ReturnType<typeof useLogoStore.getState>['logos'][string] | undefined; lang: string }> = ({
  job,
  compact,
  logo,
  lang,
}) => {
  const { t } = useTranslation();
  const fresh = Date.now() - job.arrivedAt < FRESH_MS;
  const remote = job.remoteType === 'remote' && !/remote/i.test(job.location ?? '');
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: -14, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 30 }}
      className={`relative flex items-center gap-3 ${compact ? 'px-4 py-2.5' : 'px-5 py-3'}`}
    >
      {fresh && (
        <motion.span
          className="absolute inset-0 bg-accent-weak pointer-events-none"
          initial={{ opacity: 0.9 }}
          animate={{ opacity: 0 }}
          transition={{ duration: FRESH_MS / 1000 }}
          aria-hidden="true"
        />
      )}
      <CompanyAvatar name={job.company} logo={logo} size={compact ? 'sm' : 'md'} />
      <div className="relative min-w-0 flex-1">
        <div className="text-sm font-semibold text-text truncate">{job.title}</div>
        <div className="mt-0.5 flex items-center gap-x-2.5 gap-y-0.5 flex-wrap text-xs text-muted min-w-0">
          <span className="font-medium text-text-2 truncate max-w-[12rem]">{job.company}</span>
          {job.location && (
            <span className="inline-flex items-center gap-1 truncate max-w-[12rem]">
              <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
              {job.location}
            </span>
          )}
          {remote && (
            <span className="inline-flex items-center gap-1 text-accent-text">
              <Globe2 className="w-3 h-3" aria-hidden="true" />
              {t('jobs.remote')}
            </span>
          )}
          {!compact && job.postedAt && (
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3" aria-hidden="true" />
              {t('jobs.postedAgo', { when: formatRelativeTime(job.postedAt, lang) })}
            </span>
          )}
        </div>
      </div>
      <div className="relative">
        {typeof job.matchScore === 'number' ? (
          <MatchScore score={job.matchScore} />
        ) : (
          <span className="text-[11px] text-muted whitespace-nowrap">{t('pipeline.live.scoringSoon')}</span>
        )}
      </div>
    </motion.li>
  );
};
