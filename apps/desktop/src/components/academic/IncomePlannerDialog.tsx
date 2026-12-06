import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Calculator, Info, X } from 'lucide-react';
import {
  DEFAULT_INCOME,
  DEFAULT_LOAD,
  DEFAULT_PAY_ASSUMPTIONS,
  PART_TIME_LOAD_RULES,
  estimateIncome,
  loadRuleStateOf,
  normalizePay,
  readAcademicPosting,
  type PlanItem,
} from '@kaarjoo/shared';
import { commands } from '../../bindings.js';
import { useSavedJobs, useSettings } from '../../queries/index.js';
import { formatNumber } from '../../utils/formatters.js';

interface IncomePlan {
  items: Record<string, { courses: number; perCourse?: number }>;
  unitsPerCourse: number;
  weeksPerTerm: number;
  fullLoadUnits: number;
  share: number;
  termsPerYear: number;
  termMonths: number;
}

const DEFAULT_PLAN: IncomePlan = {
  items: {},
  unitsPerCourse: DEFAULT_PAY_ASSUMPTIONS.unitsPerCourse,
  weeksPerTerm: DEFAULT_PAY_ASSUMPTIONS.weeksPerTerm,
  fullLoadUnits: DEFAULT_LOAD.fullLoadUnits,
  share: DEFAULT_LOAD.share,
  termsPerYear: DEFAULT_INCOME.termsPerYear,
  termMonths: DEFAULT_INCOME.termMonths,
};

export function parseIncomePlan(json?: string | null): IncomePlan {
  try {
    const v = JSON.parse(json ?? '{}') as Partial<IncomePlan>;
    const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : d);
    return {
      items: v.items && typeof v.items === 'object' ? v.items : {},
      unitsPerCourse: num(v.unitsPerCourse, DEFAULT_PLAN.unitsPerCourse),
      weeksPerTerm: num(v.weeksPerTerm, DEFAULT_PLAN.weeksPerTerm),
      fullLoadUnits: num(v.fullLoadUnits, DEFAULT_PLAN.fullLoadUnits),
      share: num(v.share, DEFAULT_PLAN.share),
      termsPerYear: num(v.termsPerYear, DEFAULT_PLAN.termsPerYear),
      termMonths: num(v.termMonths, DEFAULT_PLAN.termMonths),
    };
  } catch {
    return { ...DEFAULT_PLAN };
  }
}

/** Changes the stored plan from its latest saved version (read, change, write). */
async function updateIncomePlan(change: (p: IncomePlan) => IncomePlan): Promise<void> {
  const res = await commands.settingsGetAll();
  const current = parseIncomePlan(res.status === 'ok' ? (res.data as Record<string, string>)['academic.incomePlan'] : null);
  await commands.settingsSet('academic.incomePlan', JSON.stringify(change(current)));
}

const numberClass = 'w-20 min-h-[30px] px-2 rounded-[var(--radius-md)] bg-surface border border-border text-xs text-text tabular-nums focus:outline-none focus:border-accent';

/**
 * Income planner (ADR 0002, Phase 10): the saved academic jobs with their pay normalised per
 * course, the courses the user hopes to teach at each, and the term, monthly and yearly income
 * with each college's part-time load limit. All estimates, from assumptions the user can change.
 */
export const IncomePlannerDialog: React.FC<{ onClose: () => void; focusJobId?: string }> = ({ onClose, focusJobId }) => {
  const { t, i18n } = useTranslation();
  const n = (v: number) => formatNumber(v, i18n.language);
  const money = (v: number) => `$${n(Math.round(v))}`;
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const { data: savedJobs = [] } = useSavedJobs();
  const plan = useMemo(() => parseIncomePlan(settings?.['academic.incomePlan']), [settings]);
  const [filter, setFilter] = useState('');

  const save = async (change: (p: IncomePlan) => IncomePlan) => {
    await updateIncomePlan(change);
    await queryClient.invalidateQueries({ queryKey: ['settings'] });
  };

  const rows = useMemo(() => {
    const assumptions = { unitsPerCourse: plan.unitsPerCourse, weeksPerTerm: plan.weeksPerTerm, weeklyHoursPerUnit: 1 };
    return savedJobs
      .map((j) => {
        const posting = readAcademicPosting(j.title, j.descriptionMarkdown || '', j.company);
        if (!posting.role.isAcademic) return null;
        const normalized = normalizePay(posting.pay, assumptions);
        return { job: j, pay: posting.pay, perCourseFromAd: normalized?.perCourse?.min, estimated: normalized?.estimated ?? false, state: loadRuleStateOf(j.location) };
      })
      .filter((r): r is NonNullable<typeof r> => !!r)
      .sort((a, b) => Number(b.job.id === focusJobId) - Number(a.job.id === focusJobId) || Number(!!b.perCourseFromAd) - Number(!!a.perCourseFromAd) || a.job.company.localeCompare(b.job.company));
  }, [savedJobs, plan.unitsPerCourse, plan.weeksPerTerm, focusJobId]);

  const shown = rows.filter((r) => !filter.trim() || `${r.job.title} ${r.job.company}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const items: PlanItem[] = rows.map((r) => {
    const saved = plan.items[r.job.id];
    return { id: r.job.id, title: r.job.title, institution: r.job.company, courses: saved?.courses ?? 0, perCourse: saved?.perCourse ?? r.perCourseFromAd ?? 0 };
  });
  const estimate = estimateIncome(items, { termsPerYear: plan.termsPerYear, termMonths: plan.termMonths }, { fullLoadUnits: plan.fullLoadUnits, share: plan.share }, plan.unitsPerCourse);
  const californiaJobs = rows.some((r) => r.state === 'CA');

  const setting = (key: keyof Omit<IncomePlan, 'items'>, label: string, step: number, scale = 1) => (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] text-muted">{label}</span>
      <input
        type="number"
        min={step}
        step={step}
        value={Math.round(plan[key] * scale * 100) / 100}
        onChange={(e) => {
          const v = Number(e.target.value) / scale;
          if (v > 0) void save((p) => ({ ...p, [key]: v }));
        }}
        className={numberClass}
        dir="ltr"
      />
    </label>
  );

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={t('academic.income.title')} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-5xl h-[85vh] rounded-2xl border border-border-strong bg-surface-2 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-text">
            <Calculator className="w-4 h-4 text-accent" aria-hidden="true" />
            {t('academic.income.title')}
          </div>
          <button type="button" onClick={onClose} aria-label={t('common.close')} className="p-1.5 rounded-full text-muted hover:text-text cursor-pointer">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-3 px-5 py-3 border-b border-border">
          {setting('unitsPerCourse', t('academic.income.unitsPerCourse'), 0.5)}
          {setting('weeksPerTerm', t('academic.income.weeksPerTerm'), 0.5)}
          {setting('termMonths', t('academic.income.termMonths'), 0.5)}
          {setting('termsPerYear', t('academic.income.termsPerYear'), 1)}
          {setting('fullLoadUnits', t('academic.income.fullLoadUnits'), 1)}
          {setting('share', t('academic.income.share'), 1, 100)}
        </div>

        <div className="flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="px-5 py-2 border-b border-border">
              <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('academic.income.filter')} aria-label={t('academic.income.filter')} className="w-full min-h-[32px] px-2.5 rounded-[var(--radius-md)] bg-surface border border-border text-xs text-text focus:outline-none focus:border-accent" />
            </div>
            {rows.length === 0 ? (
              <div className="flex-1 flex items-center justify-center p-8 text-sm text-muted text-center">{t('academic.income.empty')}</div>
            ) : (
              <div className="flex-1 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-surface-2">
                    <tr className="text-muted">
                      <th className="text-start font-normal px-5 py-2">{t('academic.income.col.position')}</th>
                      <th className="text-start font-normal">{t('academic.income.col.adPay')}</th>
                      <th className="text-start font-normal">{t('academic.income.col.perCourse')}</th>
                      <th className="text-start font-normal pe-5">{t('academic.income.col.courses')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => {
                      const saved = plan.items[r.job.id];
                      return (
                        <tr key={r.job.id} className={`border-t border-border ${r.job.id === focusJobId ? 'bg-accent/5' : ''}`}>
                          <td className="px-5 py-2">
                            <div className="text-text" dir="ltr">
                              {r.job.title}
                            </div>
                            <div className="text-muted" dir="ltr">
                              {r.job.company}
                            </div>
                          </td>
                          <td className="pe-3 text-text-2">
                            {r.pay ? `$${n(r.pay.amount)}${r.pay.max ? `–$${n(r.pay.max)}` : ''} ${t(`academic.pay.${r.pay.unit}`)}` : <span className="text-muted">{t('academic.income.noPay')}</span>}
                            {r.estimated && <div className="text-[10px] text-muted">{t('academic.income.estimated')}</div>}
                          </td>
                          <td className="pe-3">
                            <input
                              type="number"
                              min={0}
                              step={50}
                              value={saved?.perCourse ?? r.perCourseFromAd ?? ''}
                              placeholder={t('academic.income.enterPay')}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                void save((p) => ({ ...p, items: { ...p.items, [r.job.id]: { courses: p.items[r.job.id]?.courses ?? 0, perCourse: v > 0 ? v : undefined } } }));
                              }}
                              aria-label={t('academic.income.col.perCourse')}
                              className={numberClass}
                              dir="ltr"
                            />
                          </td>
                          <td className="pe-5">
                            <input
                              type="number"
                              min={0}
                              max={10}
                              step={1}
                              value={saved?.courses ?? 0}
                              onChange={(e) => {
                                const v = Math.max(0, Math.min(10, Math.round(Number(e.target.value) || 0)));
                                void save((p) => ({ ...p, items: { ...p.items, [r.job.id]: { ...p.items[r.job.id], courses: v } } }));
                              }}
                              aria-label={t('academic.income.col.courses')}
                              className={numberClass}
                              dir="ltr"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <aside className="w-80 shrink-0 border-s border-border p-4 flex flex-col gap-3 overflow-y-auto" aria-label={t('academic.income.summary')}>
            <h3 className="text-xs font-semibold text-text">{t('academic.income.summary')}</h3>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <dt className="text-muted">{t('academic.income.courses')}</dt>
              <dd className="text-text font-medium tabular-nums">{n(estimate.courses)}</dd>
              <dt className="text-muted">{t('academic.income.perTerm')}</dt>
              <dd className="text-text font-semibold tabular-nums">{money(estimate.perTerm)}</dd>
              <dt className="text-muted">{t('academic.income.perMonthDuringTerm')}</dt>
              <dd className="text-text font-medium tabular-nums">{money(estimate.perMonthDuringTerm)}</dd>
              <dt className="text-muted">{t('academic.income.perYear')}</dt>
              <dd className="text-text font-medium tabular-nums">{money(estimate.perYear)}</dd>
              <dt className="text-muted">{t('academic.income.perMonthAveraged')}</dt>
              <dd className="text-text font-medium tabular-nums">{money(estimate.perMonthAveraged)}</dd>
            </dl>
            {estimate.byInstitution.length > 0 && (
              <ul className="flex flex-col gap-2">
                {estimate.byInstitution.map((g) => (
                  <li key={g.institution} className={`rounded-lg border p-2 text-xs ${g.load.over ? 'border-warning/50 bg-warning-weak/40' : 'border-border bg-surface'}`}>
                    <div className="text-text" dir="ltr">
                      {g.institution}
                    </div>
                    <div className="text-muted">{t('academic.income.load', { units: n(g.units), max: n(g.load.maxUnits), amount: money(g.perTerm) })}</div>
                    {g.load.over && (
                      <div className="text-warning inline-flex items-center gap-1 mt-0.5">
                        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                        {t('academic.income.overLoad')}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {californiaJobs && (
              <p className="text-[11px] text-text-2 leading-relaxed inline-flex gap-1.5">
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t('academic.income.californiaRule', { share: n(Math.round(PART_TIME_LOAD_RULES.CA.share * 100)) })}</span>
              </p>
            )}
            <p className="text-[11px] text-muted leading-relaxed">{t('academic.income.disclaimer')}</p>
          </aside>
        </div>
      </div>
    </div>
  );
};
