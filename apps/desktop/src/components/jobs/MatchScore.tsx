import React from 'react';
import { useTranslation } from 'react-i18next';
import { GOOD_MATCH_SCORE } from '../../utils/jobSelection.js';
import { formatNumber } from '../../utils/formatters.js';

export type MatchTier = 'great' | 'good' | 'fair' | 'none';

export function matchTier(score?: number): MatchTier {
  if (typeof score !== 'number') return 'none';
  if (score >= 80) return 'great';
  if (score >= GOOD_MATCH_SCORE) return 'good';
  return 'fair';
}

const TIER_STYLE: Record<MatchTier, { ring: string; text: string }> = {
  great: { ring: 'stroke-[var(--success)]', text: 'text-success' },
  good: { ring: 'stroke-[var(--warning)]', text: 'text-warning' },
  fair: { ring: 'stroke-[var(--muted)]', text: 'text-text-2' },
  none: { ring: 'stroke-transparent', text: 'text-muted' },
};

/**
 * The match score as a small ring with the number inside and a one-word label under it
 * ("Great", "Good", "Fair"), so the best jobs stand out while scrolling.
 */
export const MatchScore: React.FC<{ score?: number }> = ({ score }) => {
  const { t, i18n } = useTranslation();
  const tier = matchTier(score);
  const style = TIER_STYLE[tier];
  const r = 17;
  const circumference = 2 * Math.PI * r;
  const filled = typeof score === 'number' ? Math.max(0, Math.min(100, score)) / 100 : 0;
  const label = tier === 'none' ? t('jobs.notScoredYet') : t(`jobs.matchTier.${tier}`);
  return (
    <div className="shrink-0 flex flex-col items-center gap-0.5 w-14" title={`${t('jobs.matchScore')}: ${label}`}>
      <div className="relative w-11 h-11">
        <svg viewBox="0 0 40 40" className="w-11 h-11 -rotate-90" aria-hidden="true">
          <circle cx="20" cy="20" r={r} fill="none" strokeWidth="3.5" className="stroke-[var(--surface-3)]" />
          <circle
            cx="20"
            cy="20"
            r={r}
            fill="none"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={`${filled * circumference} ${circumference}`}
            className={style.ring}
          />
        </svg>
        <span className={`absolute inset-0 flex items-center justify-center text-xs font-bold tabular-nums ${style.text}`}>
          {typeof score === 'number' ? `${formatNumber(score, i18n.language)}%` : '—'}
        </span>
      </div>
      <span className={`text-[10px] leading-none font-medium ${style.text}`}>{tier === 'none' ? '' : label}</span>
    </div>
  );
};
