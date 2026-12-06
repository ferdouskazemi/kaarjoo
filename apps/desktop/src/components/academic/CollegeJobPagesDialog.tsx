import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, GraduationCap, X } from 'lucide-react';
import { institutionTag, loadCollegeCareers, READABLE_CAREER_SYSTEMS, type CollegeCareers } from '@kaarjoo/shared';
import { useCollegeDirectory } from '../../utils/academic.js';
import { formatNumber } from '../../utils/formatters.js';
import { InstitutionTag } from './InstitutionTag.js';

/** Rows shown at once; more on request (the list has about 4,000 colleges). */
const PAGE = 150;

type Status = 'read' | 'open' | 'none';

/**
 * Every US college in the list with a link to its own job page (owner, 2026-12-05: "consider every
 * university in America"). The app reads the hiring systems that allow it (Workday, Oracle) in its
 * searches; for every other college the person opens the job page themselves, since those systems
 * forbid automated reading. Pages come from the one-time college pass.
 */
export const CollegeJobPagesDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t, i18n } = useTranslation();
  const n = (v: number) => formatNumber(v, i18n.language);
  const { data: directory } = useCollegeDirectory();
  const { data: careers } = useQuery<CollegeCareers>({ queryKey: ['collegeCareers'], queryFn: loadCollegeCareers, staleTime: Infinity, gcTime: Infinity });
  const [text, setText] = useState('');
  const [state, setState] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState<'' | Status>('');
  const [shown, setShown] = useState(PAGE);

  const rows = useMemo(() => {
    if (!directory) return [];
    return directory.colleges
      .filter((c) => !c.districtOffice)
      .map((c) => {
        const page = careers?.forCollege(c.id);
        const s: Status = page ? (READABLE_CAREER_SYSTEMS.has(page.system) ? 'read' : 'open') : 'none';
        return { c, page, status: s, tag: institutionTag(c.name, c) };
      })
      .sort((a, b) => a.c.name.localeCompare(b.c.name));
  }, [directory, careers]);
  const states = useMemo(() => [...new Set(rows.map((r) => r.c.state))].sort(), [rows]);
  const filtered = useMemo(() => {
    const q = text.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!q || `${r.c.name} ${r.c.city}`.toLowerCase().includes(q)) &&
        (!state || r.c.state === state) &&
        (!kind || r.tag === kind) &&
        (!status || r.status === status)
    );
  }, [rows, text, state, kind, status]);
  const counts = useMemo(() => ({ all: rows.length, read: rows.filter((r) => r.status === 'read').length, open: rows.filter((r) => r.status === 'open').length }), [rows]);

  const select = 'min-h-[32px] px-2 rounded-[var(--radius-md)] bg-surface border border-border text-xs text-text focus:outline-none focus:border-accent';
  return (
    <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={t('academic.jobPages.title')} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-4xl h-[85vh] rounded-2xl border border-border-strong bg-surface-2 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-text">
            <GraduationCap className="w-4 h-4 text-accent" aria-hidden="true" />
            {t('academic.jobPages.title')}
          </div>
          <button type="button" onClick={onClose} aria-label={t('common.close')} className="p-1.5 rounded-full text-muted hover:text-text cursor-pointer">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-border flex flex-col gap-2">
          <p className="text-xs text-text-2">{t('academic.jobPages.summary', { all: n(counts.all), read: n(counts.read), open: n(counts.open) })}</p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setShown(PAGE);
              }}
              placeholder={t('academic.jobPages.filter')}
              aria-label={t('academic.jobPages.filter')}
              className={`${select} flex-1 min-w-[12rem]`}
            />
            <select value={state} onChange={(e) => (setState(e.target.value), setShown(PAGE))} aria-label={t('academic.jobPages.state')} className={select}>
              <option value="">{t('academic.jobPages.allStates')}</option>
              {states.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select value={kind} onChange={(e) => (setKind(e.target.value), setShown(PAGE))} aria-label={t('academic.jobPages.kind')} className={select}>
              <option value="">{t('academic.jobPages.allKinds')}</option>
              {(['community_college', 'college', 'university', 'research_university', 'institute'] as const).map((k) => (
                <option key={k} value={k}>
                  {t(`academic.tag.${k}`)}
                </option>
              ))}
            </select>
            <select value={status} onChange={(e) => (setStatus(e.target.value as '' | Status), setShown(PAGE))} aria-label={t('academic.jobPages.statusLabel')} className={select}>
              <option value="">{t('academic.jobPages.anyStatus')}</option>
              <option value="read">{t('academic.jobPages.status.read')}</option>
              <option value="open">{t('academic.jobPages.status.open')}</option>
              <option value="none">{t('academic.jobPages.status.none')}</option>
            </select>
          </div>
          <p className="text-[11px] text-muted">{t('academic.jobPages.count', { count: filtered.length, n: n(filtered.length) })}</p>
        </div>

        <ul role="list" className="flex-1 min-h-0 overflow-y-auto divide-y divide-border">
          {filtered.slice(0, shown).map(({ c, page, status: s, tag }) => {
            const href = page?.url ?? (c.domains[0] ? `https://${c.domains[0]}` : undefined);
            return (
              <li key={c.id} className="flex items-center gap-3 px-5 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-medium text-text truncate">{c.name}</span>
                    <InstitutionTag tag={tag} />
                  </div>
                  <div className="text-xs text-muted truncate">
                    {c.city}, {c.state} · {t(`academic.jobPages.status.${s}`)}
                  </div>
                </div>
                {href && (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 shrink-0 rounded-full border border-border px-2.5 py-1 text-xs text-accent-text hover:border-accent"
                  >
                    {page ? t('academic.jobPages.openJobs') : t('academic.jobPages.openSite')}
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                )}
              </li>
            );
          })}
          {filtered.length > shown && (
            <li className="px-5 py-3 text-center">
              <button type="button" onClick={() => setShown((v) => v + PAGE)} className="text-xs text-accent-text hover:underline cursor-pointer">
                {t('academic.jobPages.more', { n: n(Math.min(PAGE, filtered.length - shown)) })}
              </button>
            </li>
          )}
        </ul>
        <p className="px-5 py-2 border-t border-border text-[11px] text-muted leading-relaxed">{t('academic.jobPages.note')}</p>
      </div>
    </div>
  );
};
