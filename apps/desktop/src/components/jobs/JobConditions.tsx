import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, CircleHelp, ListChecks, XCircle } from 'lucide-react';
import { yearsOfExperience, type CandidateFacts, type JobCondition, type UserProfile } from '@kaarjoo/shared';
import { formatNumber } from '../../utils/formatters.js';

/** What the profile and the "Application answers" say about the conditions ads ask for. */
export function candidateFactsFrom(profile: Partial<UserProfile> | null | undefined, answersJson?: string | null): CandidateFacts {
  let answers: Record<string, string> = {};
  try {
    answers = answersJson ? (JSON.parse(answersJson) as Record<string, string>) : {};
  } catch {
    answers = {};
  }
  const yesNo = (v?: string) => (v === 'Yes' ? true : v === 'No' ? false : null);
  const years = yearsOfExperience(profile?.experiences ?? []);
  return {
    years: years ? Math.round((years.months / 12) * 10) / 10 : null,
    degrees: (profile?.education ?? []).map((e) => e.degree).filter(Boolean),
    needsSponsorship: yesNo(answers.visa_sponsorship),
    usAuthorized: yesNo(answers.work_authorization),
    workAuthorization: profile?.workAuthorization ?? [],
    languages: (profile?.languages ?? []).map((l) => l.language),
  };
}

const ICON = { met: CheckCircle2, unmet: XCircle, unknown: CircleHelp } as const;
const TONE = {
  met: 'border-success/30 bg-success-weak/50 text-success',
  unmet: 'border-danger/30 bg-danger-weak/50 text-danger',
  unknown: 'border-border bg-surface-2 text-text-2',
} as const;

export function conditionLabel(c: JobCondition, t: (k: string, o?: Record<string, unknown>) => string, lang: string): string {
  switch (c.kind) {
    case 'visa':
      return c.value ? t('jobs.conditions.visaOffered') : t('jobs.conditions.visaNotOffered');
    case 'authorization':
      return t('jobs.conditions.authorization', { country: String(c.value) });
    case 'experience':
      return t('jobs.conditions.experience', { n: formatNumber(Number(c.value), lang) });
    case 'degree':
      return t('jobs.conditions.degree', { degree: String(c.value) });
    case 'clearance':
      return t('jobs.conditions.clearance');
    case 'language':
      return t('jobs.conditions.language', { language: String(c.value).replace(/^\w/, (m) => m.toUpperCase()) });
    default:
      return '';
  }
}

/**
 * The ad's conditions with a tick, a cross or a question mark for the candidate. Shown beside
 * the match score, never folded into it.
 */
export const JobConditions: React.FC<{ conditions: JobCondition[] }> = ({ conditions }) => {
  const { t, i18n } = useTranslation();
  if (conditions.length === 0) return null;
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-950/40 p-5 flex flex-col gap-3" aria-label={t('jobs.conditions.title')}>
      <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
        <ListChecks className="w-4 h-4 text-sky-400" aria-hidden="true" />
        {t('jobs.conditions.title')}
      </h4>
      <ul className="flex flex-col gap-2">
        {conditions.map((c, i) => {
          const Icon = ICON[c.status];
          return (
            <li key={`${c.kind}-${i}`} className={`rounded-lg border px-3 py-2 flex items-start gap-2.5 ${TONE[c.status]}`} title={c.evidence}>
              <Icon className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold">
                  {conditionLabel(c, t, i18n.language)}
                  <span className="font-normal opacity-80"> · {t(`jobs.conditions.status.${c.status}`)}</span>
                </div>
                <div className="text-[11px] opacity-80 line-clamp-2 mt-0.5" dir="auto">
                  “{c.evidence}”
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] text-slate-500">{t('jobs.conditions.note')}</p>
    </section>
  );
};
