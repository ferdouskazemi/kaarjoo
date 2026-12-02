import React from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'motion/react';
import { ArrowRight, Radar, Sparkles } from 'lucide-react';
import { usePipelineStore } from '../../stores/pipelineStore.js';
import { useAppStore } from '../../stores/appStore.js';
import { formatNumber } from '../../utils/formatters.js';

/**
 * In the Application Queue while a search runs: one line with the count and a link to the Jobs
 * page, where the jobs appear one by one (owner, 2026-12-02: jobs belong on the Jobs page).
 */
export const LiveDiscoveryBanner: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { setCurrentView } = useAppStore();
  const { status, liveJobs } = usePipelineStore();
  const searching = status === 'discovering';
  const n = formatNumber(liveJobs.length, i18n.language);
  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      onClick={() => setCurrentView('jobs')}
      className="shrink-0 w-full rounded-2xl border border-accent/30 bg-accent-weak/40 px-4 py-3 flex items-center gap-3 text-start cursor-pointer hover:border-accent transition-colors"
    >
      <span className="relative w-8 h-8 shrink-0 rounded-xl bg-accent-weak text-accent-text grid place-items-center">
        {searching ? <Radar className="w-4 h-4" aria-hidden="true" /> : <Sparkles className="w-4 h-4" aria-hidden="true" />}
        {searching && <span className="absolute inset-0 rounded-xl border-2 border-accent/50 animate-ping" aria-hidden="true" />}
      </span>
      <span className="min-w-0 flex-1 text-sm text-text">
        {searching ? t('pipeline.live.bannerSearching', { count: liveJobs.length, n }) : t('pipeline.live.bannerDone', { count: liveJobs.length, n })}
      </span>
      <span className="inline-flex items-center gap-1 text-sm font-medium text-accent-text whitespace-nowrap">
        {t('pipeline.live.bannerOpen')}
        <ArrowRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
      </span>
    </motion.button>
  );
};
