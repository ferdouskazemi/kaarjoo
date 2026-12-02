import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Sparkles, X } from 'lucide-react';
import { useResumeAiStore } from '../../stores/resumeAiStore.js';
import { useAppStore } from '../../stores/appStore.js';
import { formatNumber } from '../../utils/formatters.js';

const EASE = [0.22, 1, 0.36, 1] as const;

function useElapsed(startedAt: number | null, active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return startedAt ? Math.max(0, Math.round((now - startedAt) / 1000)) : 0;
}

/** A small résumé page with a scanning beam and orbiting sparks (Flash-Rive style, like the upload scanner). */
const ScanStage: React.FC<{ size?: 'sm' | 'md' }> = ({ size = 'md' }) => {
  const box = size === 'sm' ? 'w-12 h-12' : 'w-20 h-20';
  const page = size === 'sm' ? 'w-7 h-9 p-1.5 gap-1' : 'w-11 h-14 p-2 gap-1.5';
  return (
    <div className={`relative ${box} shrink-0 flex items-center justify-center`} aria-hidden="true">
      <motion.div
        animate={{ rotate: 360 }}
        transition={{ duration: 8, repeat: Infinity, ease: 'linear' }}
        className="absolute inset-0 rounded-full border border-dashed border-accent/40"
      />
      <motion.div
        animate={{ scale: [1, 1.14, 1], opacity: [0.25, 0.6, 0.25] }}
        transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute inset-2 rounded-full bg-accent/15"
      />
      <div className={`relative ${page} rounded-md bg-surface-2 border border-accent/50 flex flex-col justify-center overflow-hidden shadow-lg`}>
        <div className="h-1 w-3/4 rounded bg-accent/70" />
        <div className="h-0.5 w-full rounded bg-text-2/40" />
        <div className="h-0.5 w-5/6 rounded bg-text-2/40" />
        <div className="h-0.5 w-2/3 rounded bg-success/60" />
        <motion.div
          animate={{ y: ['-120%', '220%', '-120%'] }}
          transition={{ duration: 1.7, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-accent to-transparent shadow-[0_0_10px_var(--accent)]"
        />
      </div>
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="absolute w-1.5 h-1.5 rounded-full bg-accent"
          style={{ top: '50%', left: '50%' }}
          animate={{ rotate: 360 }}
          transition={{ duration: 3 + i, repeat: Infinity, ease: 'linear', delay: i * 0.4 }}
        >
          <span className="block w-1.5 h-1.5 rounded-full bg-accent" style={{ transform: `translateX(${size === 'sm' ? 20 : 34}px)` }} />
        </motion.span>
      ))}
    </div>
  );
};

/** A light beam sweeping down the profile while the AI reads it (sits over the profile column). */
export const ResumeAiScanBeam: React.FC = () => {
  const phase = useResumeAiStore((s) => s.phase);
  return (
    <AnimatePresence>
      {phase === 'scanning' && (
        <motion.div
          className="pointer-events-none absolute inset-0 overflow-hidden z-10"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          aria-hidden="true"
        >
          <motion.div
            className="absolute inset-x-0 h-28 bg-gradient-to-b from-transparent via-accent/10 to-transparent"
            animate={{ top: ['-15%', '105%'] }}
            transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
          >
            <div className="absolute inset-x-6 top-1/2 h-px bg-gradient-to-r from-transparent via-accent to-transparent shadow-[0_0_14px_var(--accent)]" />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/**
 * The card on the profile screen: scanning (with the step and time), then what the AI improved,
 * then it fades away.
 */
export const ResumeAiScanCard: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { phase, startedAt, step, changed, dismiss } = useResumeAiStore();
  const elapsed = useElapsed(startedAt, phase === 'scanning');
  const n = (v: number) => formatNumber(v, i18n.language);

  useEffect(() => {
    if (phase !== 'done' && phase !== 'failed') return;
    const id = setTimeout(dismiss, changed.length > 0 ? 15000 : 8000);
    return () => clearTimeout(id);
  }, [phase, changed.length, dismiss]);

  const parts = changed.map((c) => t(`profile.aiScan.part.${c}`, { defaultValue: c }));
  return (
    <AnimatePresence mode="wait">
      {phase === 'scanning' && (
        <motion.div
          key="scanning"
          role="status"
          initial={{ opacity: 0, y: -10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.98 }}
          transition={{ duration: 0.35, ease: EASE }}
          className="shrink-0 relative overflow-hidden fr-studio-panel p-4 flex items-center gap-4"
        >
          <ScanStage />
          <div className="min-w-0 flex-1">
            <span className="fr-eyebrow block">{t('profile.aiScan.eyebrow')}</span>
            <div className="text-sm font-semibold text-text mt-0.5">{t('profile.aiScan.scanningTitle')}</div>
            <div className="text-xs text-text-2 mt-1 leading-relaxed">
              {step ? t('profile.aiScan.step', { step: n(step.step), total: n(step.total) }) : t('profile.aiScan.loadingModel')}
              {' · '}
              {t('profile.aiScan.elapsed', { s: n(elapsed) })}
            </div>
            <div className="text-[11px] text-muted mt-1">{t('profile.aiScan.keepGoing')}</div>
          </div>
          <div className="absolute bottom-0 inset-x-0 h-0.5 overflow-hidden" aria-hidden="true">
            <motion.div
              className="h-full w-1/3 bg-gradient-to-r from-transparent via-accent to-transparent"
              animate={{ x: ['-100%', '300%'] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
            />
          </div>
        </motion.div>
      )}
      {phase === 'done' && (
        <motion.div
          key="done"
          role="status"
          initial={{ opacity: 0, y: -10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ type: 'spring', stiffness: 320, damping: 24 }}
          className={`shrink-0 relative overflow-hidden rounded-2xl border p-4 flex items-start gap-3 ${
            changed.length > 0 ? 'border-success/40 bg-success-weak/40' : 'border-border bg-surface'
          }`}
        >
          <motion.span
            initial={{ scale: 0.4, rotate: -30 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 400, damping: 14 }}
            className={`w-9 h-9 shrink-0 rounded-xl grid place-items-center ${changed.length > 0 ? 'bg-success text-bg' : 'bg-surface-3 text-text-2'}`}
          >
            {changed.length > 0 ? <Sparkles className="w-4.5 h-4.5" aria-hidden="true" /> : <CheckCircle2 className="w-4.5 h-4.5" aria-hidden="true" />}
          </motion.span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-text">
              {changed.length > 0 ? t('profile.aiScan.improvedTitle') : t('profile.aiScan.nothingTitle')}
            </div>
            <div className="text-xs text-text-2 mt-0.5">
              {changed.length > 0
                ? t('profile.aiScan.improvedDesc', { parts: new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(parts) })
                : t('profile.aiScan.nothingDesc')}
            </div>
          </div>
          <button type="button" onClick={dismiss} aria-label={t('common.dismiss')} className="p-1 rounded-full text-muted hover:text-text cursor-pointer">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
          {changed.length > 0 &&
            [0, 1, 2, 3, 4].map((i) => (
              <motion.span
                key={i}
                aria-hidden="true"
                className="absolute w-1 h-1 rounded-full bg-success"
                style={{ left: `${12 + i * 18}%`, top: '50%' }}
                initial={{ opacity: 1, y: 0, scale: 1 }}
                animate={{ opacity: 0, y: -28 - i * 4, scale: 0.4 }}
                transition={{ duration: 1.1, delay: i * 0.06, ease: 'easeOut' }}
              />
            ))}
        </motion.div>
      )}
      {phase === 'failed' && (
        <motion.div
          key="failed"
          role="status"
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          className="shrink-0 rounded-2xl border border-warning/40 bg-warning-weak/40 p-4 flex items-start gap-3"
        >
          <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1 text-xs text-text-2">
            <div className="text-sm font-semibold text-text">{t('profile.aiScan.failedTitle')}</div>
            {t('profile.aiScan.failedDesc')}
          </div>
          <button type="button" onClick={dismiss} aria-label={t('common.dismiss')} className="p-1 rounded-full text-muted hover:text-text cursor-pointer">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/** While the AI works and the user is elsewhere in the app: a small chip that opens the profile. */
export const ResumeAiChip: React.FC = () => {
  const { t } = useTranslation();
  const phase = useResumeAiStore((s) => s.phase);
  const changed = useResumeAiStore((s) => s.changed.length);
  const { currentView, setCurrentView } = useAppStore();
  const show = currentView !== 'profile' && (phase === 'scanning' || (phase === 'done' && changed > 0));
  return (
    <AnimatePresence>
      {show && (
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          onClick={() => setCurrentView('profile')}
          className="fixed bottom-5 start-24 z-40 min-h-[40px] ps-2 pe-4 rounded-full bg-surface-2 border border-border-strong shadow-xl flex items-center gap-2 text-sm text-text cursor-pointer hover:border-accent"
        >
          {phase === 'scanning' ? <ScanStage size="sm" /> : <Sparkles className="w-4 h-4 text-success ms-2" aria-hidden="true" />}
          <span className="whitespace-nowrap">{phase === 'scanning' ? t('profile.aiScan.chipScanning') : t('profile.aiScan.chipImproved')}</span>
        </motion.button>
      )}
    </AnimatePresence>
  );
};
