import React from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { Globe2, Loader2, MapPin } from 'lucide-react';
import type { ScanArrival } from '../../stores/searchScanStore.js';

/** Rows shown at once while a search runs (newest first). */
const MAX_ROWS = 60;

/**
 * Jobs a source just returned, at the top of the one job list while the search runs (owner,
 * 2026-12-05: "one list instead of two panels"). They are not scored or saved yet, so they show
 * "scoring…" and cannot be selected; once the search ends they are in the list itself.
 */
export const ArrivingJobs: React.FC<{ jobs: ScanArrival[] }> = ({ jobs }) => {
  const { t } = useTranslation();
  const rows = [...jobs].reverse().slice(0, MAX_ROWS);
  if (rows.length === 0) return null;
  return (
    <ul role="list" aria-label={t('jobs.arriving.label')} className="border-b border-border">
      <AnimatePresence initial={false}>
        {rows.map((job) => {
          const remote = job.remoteType === 'remote' && !/remote/i.test(job.location ?? '');
          return (
            <motion.li
              key={job.id}
              layout
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
              className="flex items-center gap-3 px-4 py-3 border-b border-border last:border-b-0 bg-accent-weak/30"
            >
              <span className="w-4 shrink-0" aria-hidden="true" />
              <span className="w-10 h-10 shrink-0 rounded-xl bg-surface-3 text-text-2 grid place-items-center text-sm font-semibold" aria-hidden="true">
                {(job.company || '?').trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-semibold text-text truncate" dir="auto">
                    {job.title}
                  </span>
                  <span className="shrink-0 rounded-full bg-accent-weak text-accent-text px-1.5 text-[10px] font-semibold">{t('jobs.arriving.new')}</span>
                </div>
                <div className="mt-0.5 flex items-center gap-x-2.5 text-xs text-muted min-w-0">
                  <span className="font-medium text-text-2 truncate max-w-[14rem]" dir="auto">
                    {job.company}
                  </span>
                  {job.location && (
                    <span className="inline-flex items-center gap-1 truncate max-w-[14rem]">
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
                </div>
              </div>
              <span className="shrink-0 inline-flex items-center gap-1 text-[11px] text-muted whitespace-nowrap">
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                {t('jobs.arriving.scoring')}
              </span>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ul>
  );
};
