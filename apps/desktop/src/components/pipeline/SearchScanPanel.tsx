import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { Building2, ChevronDown, ChevronUp, Globe2, GraduationCap, Landmark, Radar, Sparkles } from 'lucide-react';
import { useCollegeDirectory, useHomePlace } from '../../utils/academic.js';
import { formatNumber, formatRelativeTime } from '../../utils/formatters.js';
import { sourcesByKind, type ScanSource } from '../../utils/searchScan.js';
import { ensureSearchScanListening, useSearchScanStore } from '../../stores/searchScanStore.js';
import { ScanGlobe } from './ScanGlobe.js';
import { playTick, startScanSound, stopScanSound } from '../../utils/sound.js';

/** How long the finished search stays tall before the bar shrinks. */
const SHRINK_AFTER_MS = 2500;
/** Sources listed by name; the rest are counted. */
const MAX_CHIPS = 18;

/** How long the search counters take to count up (owner, 2026-12-06: slower, about 6 s, with sound). */
const COUNT_MS = 6000;

/**
 * A number that counts up to its value (at once for reduced motion); with `tick`, a quiet tick
 * sounds as the number changes.
 */
function useCountUp(target: number, ms = 1100, tick = false): number {
  const [value, setValue] = useState(0);
  const from = useRef(0);
  const tickRef = useRef(tick);
  tickRef.current = tick;
  useEffect(() => {
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || typeof requestAnimationFrame !== 'function') {
      setValue(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const begin = from.current;
    let frame = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = Math.round(begin + (target - begin) * eased);
      if (v !== from.current && tickRef.current) playTick();
      setValue(v);
      from.current = v;
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, ms]);
  return value;
}

const KIND_ICON = { academic: GraduationCap, university: Landmark, company: Building2, board: Globe2 } as const;

const GLOBE_MASK = { maskImage: 'radial-gradient(circle at 50% 50%, black 58%, transparent 76%)', WebkitMaskImage: 'radial-gradient(circle at 50% 50%, black 58%, transparent 76%)' };

/**
 * The search bar at the top of the Jobs page (owner, 2026-12-05): tall while a search runs (the
 * globe of the US colleges in the list, the sources this search asks lighting up as each answers,
 * the employers they return), then a thin bar with a small still globe and the last search's
 * summary, which "Details" opens again. Everything comes from the engine's events through the
 * search store: nothing is shown as checked that was not.
 */
export const SearchScanPanel: React.FC<{ searching: boolean; goodMatches?: number; children?: React.ReactNode }> = ({ searching, goodMatches, children }) => {
  const { t, i18n } = useTranslation();
  const { data: directory } = useCollegeDirectory();
  const home = useHomePlace();
  const { scan, hits, collegesFound, finishedAt } = useSearchScanStore();
  const n = (v: number) => formatNumber(v, i18n.language);
  useEffect(() => ensureSearchScanListening(), []);

  // Tall while searching; a moment after the results are out, thin unless "Details" was opened.
  const [expanded, setExpanded] = useState(searching);
  const opened = useRef(false);
  useEffect(() => {
    if (searching) {
      opened.current = false;
      setExpanded(true);
      return;
    }
    if (opened.current) return;
    const timer = setTimeout(() => setExpanded(false), SHRINK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [searching]);
  const toggle = () => {
    opened.current = !expanded;
    setExpanded(!expanded);
  };

  const hasLast = scan.sources.length > 0 || scan.jobs > 0;
  const slow = scan.sources.filter((s) => s.status === 'partial').length;
  const failed = scan.sources.filter((s) => s.status === 'failed').length;
  const pct =
    scan.phase === 'planning'
      ? 6
      : scan.phase === 'asking'
        ? scan.sourcesTotal
          ? 8 + Math.round((scan.sourcesDone / scan.sourcesTotal) * 72)
          : 8
        : scan.phase === 'scoring'
          ? 80 + Math.round((scan.scored / Math.max(1, scan.scoreTotal)) * 19)
          : 100;

  return (
    <motion.section
      layout
      aria-label={t('search.scan.label')}
      transition={{ type: 'spring', stiffness: 260, damping: 30 }}
      className="relative shrink-0 rounded-2xl border border-border bg-surface overflow-hidden shadow-lg"
    >
      {expanded ? (
        <FullView searching={searching} onHide={toggle} />
      ) : (
        <div className="flex items-center gap-3 px-4 py-2.5">
          <div className="relative w-14 h-14 shrink-0">
            <ScanGlobe colleges={directory?.colleges ?? []} hits={hits} home={home} active={false} className="absolute inset-0 w-full h-full" style={GLOBE_MASK} />
          </div>
          <div className="min-w-0 flex-1" aria-live="polite">
            <div className="text-sm font-semibold text-text truncate">
              {hasLast ? (
                <>
                  {t('search.scan.compactTitle', { count: scan.jobs, n: n(scan.jobs), employers: n(scan.employers.length) })}
                  {typeof goodMatches === 'number' && goodMatches > 0 && <span className="text-success"> · {t('search.scan.compactGood', { count: goodMatches, n: n(goodMatches) })}</span>}
                </>
              ) : (
                t('search.scan.noneYet')
              )}
            </div>
            <div className="text-xs text-muted truncate">
              {hasLast
                ? t('search.scan.compactDetail', {
                    when: finishedAt ? formatRelativeTime(finishedAt, i18n.language) : '',
                    sources: n(scan.sourcesTotal),
                    colleges: n(collegesFound),
                  })
                : t('search.scan.noneYetDetail', { colleges: n(directory?.colleges.length ?? 0) })}
            </div>
          </div>
          {slow > 0 && <span className="shrink-0 rounded-full bg-warning-weak text-warning px-2 py-0.5 text-[11px] font-medium">{t('search.scan.slowCount', { count: slow, n: n(slow) })}</span>}
          {failed > 0 && <span className="shrink-0 rounded-full bg-danger-weak text-danger px-2 py-0.5 text-[11px] font-medium">{t('search.scan.failedCount', { count: failed, n: n(failed) })}</span>}
          {hasLast && (
            <button type="button" onClick={toggle} className="shrink-0 inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs text-text-2 hover:text-text hover:border-border-strong cursor-pointer">
              {t('search.scan.details')}
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
      {/* What the search just did (new jobs, slow sites), inside the same bar. */}
      {children && <div className="border-t border-border px-4 py-2.5">{children}</div>}
      {searching && (
        <div className="absolute bottom-0 inset-x-0 h-0.5 bg-surface-3" aria-hidden="true">
          <motion.div className="h-full bg-accent" initial={false} animate={{ width: `${pct}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
        </div>
      )}
    </motion.section>
  );
};

/** The tall view: the moving globe, the counts, the sources and what each returned. */
const FullView: React.FC<{ searching: boolean; onHide: () => void }> = ({ searching, onHide }) => {
  const { t, i18n } = useTranslation();
  const { data: directory } = useCollegeDirectory();
  const home = useHomePlace();
  const { scan, hits, collegesFound } = useSearchScanStore();
  const n = (v: number) => formatNumber(v, i18n.language);
  // The counters count slowly, with quiet ticks, while a search runs; opened later, at once and silent.
  const collegeTotal = useCountUp(directory?.colleges.length ?? 0, searching ? COUNT_MS : 1100, searching);
  const boardsTotal = useCountUp(scan.companyBoards ?? 0, searching ? COUNT_MS : 1100, searching);
  const asked = useCountUp(scan.sourcesTotal, searching ? COUNT_MS : 1100, searching);
  const employers = useCountUp(scan.employers.length, searching ? 1800 : 600, searching);
  const jobsFound = useCountUp(scan.jobs, searching ? 1800 : 600, searching);
  const kinds = sourcesByKind(scan.sources);
  const phase = searching ? scan.phase : 'done';

  // The scan's very quiet sonar while the search asks its sources and scores the jobs.
  useEffect(() => {
    if (!searching) return;
    startScanSound();
    return () => stopScanSound();
  }, [searching]);

  // The stage word ("Asking", "Scoring") stands out: larger and in the stage's own colour.
  const titleText =
    phase === 'planning'
      ? t('search.scan.planningTitle')
      : phase === 'asking'
        ? t('search.scan.askingTitle', { count: scan.sourcesTotal, n: n(scan.sourcesTotal) })
        : phase === 'scoring'
          ? t('search.scan.scoringTitle', { done: n(scan.scored), total: n(scan.scoreTotal) })
          : t('search.scan.doneTitle', { count: scan.jobs, n: n(scan.jobs), employers: n(scan.employers.length) });
  const title = withStageWord(titleText, phase);

  const chips = scan.sources.slice(0, MAX_CHIPS);
  const more = scan.sources.length - chips.length;

  return (
    <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,260px)_minmax(0,1fr)] items-center">
      <div className="w-full max-w-[260px] mx-auto flex flex-col items-center">
        <div className="relative w-full aspect-square">
          <ScanGlobe colleges={directory?.colleges ?? []} hits={hits} home={home} active={searching} className="absolute inset-0 w-full h-full" style={GLOBE_MASK} />
        </div>
        <div className="-mt-3 text-center">
          <div className="text-xl font-semibold text-text tabular-nums">{n(collegeTotal)}</div>
          <div className="text-[11px] text-muted leading-tight px-4">{t('search.scan.collegesInList')}</div>
        </div>
      </div>

      <div className="min-w-0 flex flex-col gap-3">
        <div className="flex items-start gap-2.5">
          <span className="relative w-8 h-8 shrink-0 rounded-xl bg-accent-weak text-accent-text grid place-items-center">
            {phase === 'done' ? <Sparkles className="w-4 h-4" aria-hidden="true" /> : <Radar className="w-4 h-4" aria-hidden="true" />}
            {phase !== 'done' && <span className="absolute inset-0 rounded-xl border-2 border-accent/50 animate-ping" aria-hidden="true" />}
          </span>
          <div className="min-w-0 flex-1" aria-live="polite">
            <div className="text-base font-semibold text-text">{title}</div>
            {phase === 'asking' && <div className="text-xs text-text-2">{t('search.scan.sourcesProgress', { done: n(scan.sourcesDone), total: n(scan.sourcesTotal) })}</div>}
          </div>
          {!searching && (
            <button type="button" onClick={onHide} className="shrink-0 inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs text-text-2 hover:text-text hover:border-border-strong cursor-pointer">
              {t('search.scan.hideDetails')}
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <dl className="grid grid-cols-3 gap-2">
          <Stat label={t('search.scan.sourcesAsked')} value={n(asked)} />
          <Stat label={t('search.scan.employersFound')} value={n(employers)} />
          <Stat label={t('search.scan.jobsFound')} value={n(jobsFound)} />
        </dl>

        {(kinds.academic > 0 || kinds.university > 0) && (
          <p className="text-xs text-text-2">
            {t('search.scan.academicLine', { boards: n(kinds.academic), sites: n(kinds.university) })}
            {collegesFound > 0 && <> {t('search.scan.collegesFound', { count: collegesFound, n: n(collegesFound) })}</>}
          </p>
        )}
        {kinds.company > 0 && scan.companyBoards ? <p className="text-xs text-text-2">{t('search.scan.companyLine', { total: n(boardsTotal), asked: n(kinds.company) })}</p> : null}

        {chips.length > 0 && (
          <ul role="list" className="flex flex-wrap gap-1.5">
            <AnimatePresence initial={false}>
              {chips.map((s, i) => (
                <SourceChip key={s.id} source={s} index={i} n={n} />
              ))}
            </AnimatePresence>
            {more > 0 && <li className="text-xs text-muted self-center px-1">{t('search.scan.more', { n: n(more) })}</li>}
          </ul>
        )}

        <p className="text-[11px] text-muted leading-relaxed">{t('search.scan.coverage')}</p>
      </div>
    </div>
  );
};

/** Each stage's colour: getting ready amber, asking the brand colour, scoring violet, finished green. */
const STAGE_CLASS: Record<string, string> = {
  planning: 'text-warning',
  asking: 'text-accent-text',
  scoring: 'text-violet-500',
  done: 'text-success',
};

/**
 * A title whose stage word is marked in the translation ("<stage>Asking</stage> 43 sources for
 * jobs"), with that word shown as a StageWord. A title without the mark is shown as it is.
 */
export function withStageWord(text: string, phase: string): React.ReactNode {
  const m = /^(.*?)<stage>(.*?)<\/stage>(.*)$/s.exec(text);
  if (!m) return text;
  return (
    <>
      {m[1]}
      <StageWord phase={phase}>{m[2]}</StageWord>
      {m[3]}
    </>
  );
}

/** The stage word in a title: larger, bold, coloured, and it fades in when the stage changes. */
const StageWord: React.FC<{ phase: string; children?: React.ReactNode }> = ({ phase, children }) => (
  <motion.span
    key={phase}
    initial={{ opacity: 0, y: 3 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.35 }}
    className={`inline-block text-xl font-bold tracking-tight align-baseline ${STAGE_CLASS[phase] ?? 'text-accent-text'}`}
  >
    {children}
  </motion.span>
);

const Stat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-xl bg-surface-2 px-3 py-2 min-w-0">
    <dd className="text-lg font-semibold text-text tabular-nums leading-tight">{value}</dd>
    <dt className="text-[11px] text-muted leading-tight truncate">{label}</dt>
  </div>
);

const SourceChip: React.FC<{ source: ScanSource; index: number; n: (v: number) => string }> = ({ source, index, n }) => {
  const { t } = useTranslation();
  const Icon = KIND_ICON[source.kind];
  const dot =
    source.status === 'waiting' ? 'bg-muted animate-pulse' : source.status === 'ok' ? 'bg-success' : source.status === 'partial' ? 'bg-warning' : 'bg-danger';
  const note =
    source.status === 'waiting'
      ? t('search.scan.status.waiting')
      : source.status === 'ok'
        ? t('search.scan.status.ok', { count: source.jobs, n: n(source.jobs) })
        : source.status === 'partial'
          ? t('search.scan.status.partial', { count: source.jobs, n: n(source.jobs) })
          : t('search.scan.status.failed');
  return (
    <motion.li
      layout
      initial={{ opacity: 0, scale: 0.9, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ delay: Math.min(index, 12) * 0.04, type: 'spring', stiffness: 420, damping: 28 }}
      className="inline-flex items-center gap-1.5 max-w-full rounded-full border border-border bg-surface-2 ps-2 pe-2.5 py-1 text-xs"
      title={t(`search.scan.kind.${source.kind}`)}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} aria-hidden="true" />
      <Icon className="w-3 h-3 text-muted shrink-0" aria-hidden="true" />
      {/* An English name in the Persian layout keeps its own direction, so it is cut at its end. */}
      <span dir="auto" className="truncate max-w-[13rem] text-text">{source.name}</span>
      {source.institutions && source.institutions > 1 ? <span className="text-muted whitespace-nowrap">· {t('search.scan.campuses', { count: source.institutions, n: n(source.institutions) })}</span> : null}
      <span className="text-muted whitespace-nowrap">· {note}</span>
    </motion.li>
  );
};
