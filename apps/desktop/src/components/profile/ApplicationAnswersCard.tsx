import React from 'react';
import { useTranslation } from 'react-i18next';
import { cvAnswerFacts, type CvAnswerKey } from '@kaarjoo/shared';
import type { UserProfileDto } from '../../bindings.js';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card.js';
import { Badge } from '../ui/Badge.js';
import { Input } from '../ui/Input.js';
import { formatNumber } from '../../utils/formatters.js';

export type ContactKey = 'fullName' | 'email' | 'phone' | 'location' | 'linkedinUrl' | 'githubUrl' | 'portfolioUrl';
export type ContactDraft = Record<ContactKey, string>;

export const CONTACT_KEYS: ContactKey[] = ['fullName', 'email', 'phone', 'location', 'linkedinUrl', 'githubUrl', 'portfolioUrl'];

export function contactDraftFrom(contact: UserProfileDto['contact']): ContactDraft {
  return Object.fromEntries(CONTACT_KEYS.map((k) => [k, contact[k] ?? ''])) as ContactDraft;
}

const OPTIONAL_CONTACT = new Set<ContactKey>(['githubUrl', 'portfolioUrl']);
const LTR_CONTACT = new Set<ContactKey>(['email', 'phone', 'linkedinUrl', 'githubUrl', 'portfolioUrl']);

/** Résumé facts shown for checking; a correction is saved under the same key and sent instead. */
const CV_ROWS: Array<{ key: CvAnswerKey; ltr?: boolean }> = [
  { key: 'current_company' },
  { key: 'current_title' },
  { key: 'years_of_experience', ltr: true },
  { key: 'education_degree' },
  { key: 'education_school' },
  { key: 'education_field' },
  { key: 'education_end_year', ltr: true },
];

/** Questions only the applicant can answer; keys match the engine's saved-answer keys. */
export const OWN_QUESTIONS: Array<{ key: string; kind: 'yesno' | 'text'; ltr?: boolean; optional?: boolean }> = [
  { key: 'work_authorization', kind: 'yesno' },
  { key: 'visa_sponsorship', kind: 'yesno' },
  { key: 'us_person', kind: 'yesno' },
  { key: 'age_18', kind: 'yesno' },
  { key: 'relocation', kind: 'yesno' },
  { key: 'onsite', kind: 'yesno' },
  { key: 'travel', kind: 'yesno' },
  { key: 'security_clearance', kind: 'yesno' },
  { key: 'government_official', kind: 'yesno' },
  { key: 'government_relative', kind: 'yesno' },
  { key: 'employee_relative', kind: 'yesno' },
  { key: 'referral', kind: 'yesno' },
  { key: 'how_heard', kind: 'text' },
  { key: 'notice_period', kind: 'text' },
  { key: 'salary', kind: 'text', ltr: true },
  { key: 'preferred_name', kind: 'text', optional: true },
  { key: 'pronouns', kind: 'text', optional: true },
];

type RowStatus = 'fromCv' | 'edited' | 'missing' | 'optional' | 'answered';

const STATUS_TONE: Record<RowStatus, 'ok' | 'info' | 'warn' | 'neutral'> = {
  fromCv: 'ok',
  edited: 'info',
  missing: 'warn',
  optional: 'neutral',
  answered: 'ok',
};

function cvStatus(value: string, cvValue: string, optional = false): RowStatus {
  if (!value.trim()) return optional ? 'optional' : 'missing';
  return value.trim() === cvValue.trim() ? 'fromCv' : 'edited';
}

export interface ApplicationAnswersCardProps {
  profile: UserProfileDto;
  contact: ContactDraft;
  onContactChange: (key: ContactKey, value: string) => void;
  /** Saved answers (`pref.answers`): own answers and corrections to résumé facts. */
  answers: Record<string, string>;
  onAnswersChange: (update: (prev: Record<string, string>) => Record<string, string>) => void;
}

/**
 * "Application answers": everything Kaarjoo puts into job forms, on one page. Facts read from
 * the résumé are shown for checking (a change is what forms receive); questions only the
 * applicant can answer are marked. Nothing is guessed: an empty row is asked on the form.
 */
export const ApplicationAnswersCard: React.FC<ApplicationAnswersCardProps> = ({
  profile,
  contact,
  onContactChange,
  answers,
  onAnswersChange,
}) => {
  const { t, i18n } = useTranslation();
  const facts = cvAnswerFacts(profile);
  const original = contactDraftFrom(profile.contact);
  const firstName = (contact.fullName || '').trim().split(/\s+/)[0] ?? '';

  const cvValue = (key: CvAnswerKey) => facts.values[key] ?? '';
  const cvShown = (key: CvAnswerKey) => answers[key] ?? cvValue(key);
  const setCv = (key: CvAnswerKey, value: string) =>
    onAnswersChange((prev) => {
      const next = { ...prev };
      if (value.trim() === cvValue(key).trim() && cvValue(key)) delete next[key];
      else next[key] = value;
      return next;
    });
  const setAnswer = (key: string, value: string) => onAnswersChange((prev) => ({ ...prev, [key]: value }));

  const contactRows = CONTACT_KEYS.map((key) => ({
    key,
    status: cvStatus(contact[key], original[key], OPTIONAL_CONTACT.has(key)),
  }));
  const cvRows = CV_ROWS.map((row) => ({ ...row, status: cvStatus(cvShown(row.key), cvValue(row.key)) }));
  const ownRows = OWN_QUESTIONS.map((q) => {
    const answered = Boolean((answers[q.key] ?? '').trim());
    const status: RowStatus = answered ? 'answered' : q.optional ? 'optional' : 'missing';
    return { ...q, status };
  });
  const counted = [...contactRows, ...cvRows, ...ownRows].filter((r) => r.status !== 'optional');
  const ready = counted.filter((r) => r.status !== 'missing').length;
  const total = counted.length;
  const pct = total ? Math.round((ready / total) * 100) : 0;

  const badge = (status: RowStatus) => (
    <Badge tone={STATUS_TONE[status]} className="shrink-0">
      {t(`applicationAnswers.badge.${status}`)}
    </Badge>
  );

  const rowClass = 'flex flex-col gap-1.5 border-b border-border pb-3 last:border-b-0 last:pb-0';

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('applicationAnswers.title')}</CardTitle>
        <Badge tone={ready === total ? 'ok' : 'warn'}>
          {t('applicationAnswers.progress', { ready: formatNumber(ready, i18n.language), total: formatNumber(total, i18n.language) })}
        </Badge>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <p className="text-xs text-text-2">{t('applicationAnswers.desc')}</p>
        <div
          className="h-2 w-full rounded-full bg-surface-3 overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={ready}
          aria-label={t('applicationAnswers.progress', { ready: formatNumber(ready, i18n.language), total: formatNumber(total, i18n.language) })}
        >
          <div className={`h-full rounded-full ${ready === total ? 'bg-success' : 'bg-warning'}`} style={{ width: `${pct}%` }} />
        </div>

        <section className="flex flex-col gap-3" aria-labelledby="answers-from-cv">
          <h3 id="answers-from-cv" className="text-sm font-semibold text-text flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-success" aria-hidden="true" />
            {t('applicationAnswers.fromCvSection')}
          </h3>
          {contactRows.map(({ key, status }) => (
            <div key={key} className={rowClass} data-testid={`answer-row-${key}`}>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={`contact-${key}`} className="text-sm text-text">
                  {t(`applicationAnswers.contact.${key}`)}
                </label>
                {badge(status)}
              </div>
              <Input
                id={`contact-${key}`}
                dir={LTR_CONTACT.has(key) ? 'ltr' : undefined}
                value={contact[key]}
                onChange={(e) => onContactChange(key, e.target.value)}
              />
            </div>
          ))}
          {cvRows.map(({ key, ltr, status }) => {
            const fromCv = cvValue(key);
            let hint: string;
            if (key === 'years_of_experience' && facts.years) {
              hint = t('applicationAnswers.hint.years', { count: facts.years.jobs, jobs: formatNumber(facts.years.jobs, i18n.language), since: facts.years.since });
            } else if (!fromCv) {
              hint = t('applicationAnswers.hint.notOnCv');
            } else if (key === 'education_degree') {
              hint = t('applicationAnswers.hint.degree');
            } else {
              hint = '';
            }
            return (
              <div key={key} className={rowClass} data-testid={`answer-row-${key}`}>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={`cv-${key}`} className="text-sm text-text">
                    {t(`applicationAnswers.cv.${key}`)}
                  </label>
                  {badge(status)}
                </div>
                <Input
                  id={`cv-${key}`}
                  dir={ltr ? 'ltr' : undefined}
                  value={cvShown(key)}
                  onChange={(e) => setCv(key, e.target.value)}
                  onBlur={(e) => {
                    // An emptied correction goes back to the résumé value.
                    if (!e.target.value.trim() && fromCv) setCv(key, fromCv);
                  }}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {hint ? <span className="text-xs text-text-2">{hint}</span> : <span />}
                  {status === 'edited' && fromCv ? (
                    <button type="button" className="text-xs text-accent-text underline cursor-pointer" onClick={() => setCv(key, fromCv)}>
                      {t('applicationAnswers.useCvValue', { value: fromCv })}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </section>

        <section className="flex flex-col gap-3" aria-labelledby="answers-only-you">
          <h3 id="answers-only-you" className="text-sm font-semibold text-text flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-warning" aria-hidden="true" />
            {t('applicationAnswers.onlyYouSection')}
          </h3>
          {ownRows.map((q) => (
            <div
              key={q.key}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3 last:border-b-0 last:pb-0"
              data-testid={`answer-row-${q.key}`}
            >
              <div className="flex items-center gap-2">
                <span className="text-sm text-text">{t(`commonAnswers.q.${q.key}`)}</span>
                {badge(q.status)}
              </div>
              {q.kind === 'yesno' ? (
                <div className="flex gap-1.5 shrink-0" role="radiogroup" aria-label={t(`commonAnswers.q.${q.key}`)}>
                  {(['Yes', 'No'] as const).map((v) => {
                    const on = answers[q.key] === v;
                    return (
                      <button
                        key={v}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setAnswer(q.key, on ? '' : v)}
                        className={`min-h-[32px] min-w-[64px] px-3 rounded-full border text-xs cursor-pointer transition-colors ${
                          on ? 'bg-accent-weak border-accent text-accent-text' : 'bg-surface border-border text-text-2 hover:border-border-strong'
                        }`}
                      >
                        {v === 'Yes' ? t('common.yes') : t('common.no')}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <Input
                  className="sm:max-w-[220px]"
                  dir={q.ltr ? 'ltr' : undefined}
                  value={answers[q.key] ?? ''}
                  onChange={(e) => setAnswer(q.key, e.target.value)}
                  placeholder={
                    q.key === 'preferred_name' && firstName
                      ? firstName
                      : t(`commonAnswers.placeholder.${q.key}`, { defaultValue: '' })
                  }
                  aria-label={t(`commonAnswers.q.${q.key}`)}
                />
              )}
            </div>
          ))}
        </section>
      </CardContent>
    </Card>
  );
};
