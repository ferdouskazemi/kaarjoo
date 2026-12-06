import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Calculator, CalendarClock, CheckCircle2, CircleDot, FileText, GraduationCap, Info, MessageSquare, Users, Wallet } from 'lucide-react';
import { academicJobFit, disciplinesInTitle, distanceFromHome, equivalencyPlan, holderMatches, institutionTag, normalizePay, parseProfileDocuments, parseAcademicProfile, teachingYears, type AcademicGap, type AcademicProfile, type AcademicReason, type QualificationStatus } from '@kaarjoo/shared';
import type { UserProfileDto } from '../../bindings.js';

/** The parts of a job the academic check reads. */
export interface AcademicJobLike {
  id?: string;
  title: string;
  company: string;
  descriptionMarkdown?: string | null;
  location?: string | null;
  applyUrl?: string | null;
  canonicalUrl?: string | null;
}
import { formatNumber } from '../../utils/formatters.js';
import { AcademicDocumentsDialog, documentsReadyFor, draftKey, parseDrafts, placeholdersOf, type Drafts } from '../academic/AcademicDocumentsDialog.js';
import { Button } from '../ui/Button.js';
import { DepartmentContactsDialog } from '../academic/DepartmentContactsDialog.js';
import { InterviewCoachDialog } from '../academic/InterviewCoachDialog.js';
import { IncomePlannerDialog } from '../academic/IncomePlannerDialog.js';
import { useCollegeDirectory, useHomePlace } from '../../utils/academic.js';
import { InstitutionTag } from '../academic/InstitutionTag.js';

export interface AcademicFacts {
  foreignDegree?: boolean | null;
  evaluationDone?: boolean | null;
  /** From the academic profile (Phase 2). */
  teachingYears?: number;
  coursesTaught?: string[];
  /** Saved academic documents (Phase 3), to know which ones are ready. */
  drafts?: Drafts;
  /** Coursework and credentials (Phase 4), for the equivalency steps. */
  academic?: AcademicProfile | null;
  /** Certificates and licenses (from the résumé or uploaded), with their holder names. */
  credentials?: Array<{ name: string; holder?: string; confirmed?: boolean }>;
}

/** pref.academic.* settings as the facts the academic check uses. */
export function academicFactsFromSettings(settings?: Record<string, string> | null): AcademicFacts {
  const f = settings?.['pref.academic.foreignDegree'];
  const e = settings?.['pref.academic.evaluationDone'];
  const academic = settings?.['academic.profile'] ? parseAcademicProfile(settings['academic.profile']) : null;
  return {
    foreignDegree: f === 'yes' ? true : f === 'no' ? false : null,
    evaluationDone: e === 'yes' ? true : e === 'no' ? false : null,
    teachingYears: academic ? teachingYears(academic.teaching) : undefined,
    coursesTaught: academic ? [...academic.coursesTaught, ...academic.canTeach] : undefined,
    drafts: parseDrafts(settings?.['academic.documents']),
    academic,
    credentials: parseProfileDocuments(settings?.['profile.documents']).credentials,
  };
}

const STATUS_TONE: Record<QualificationStatus, string> = {
  meets: 'border-success/40 bg-success-weak/40',
  meets_combination: 'border-success/40 bg-success-weak/40',
  experience_needed: 'border-accent/40 bg-accent/10',
  equivalency: 'border-warning/40 bg-warning-weak/40',
  not_met: 'border-danger/40 bg-danger/10',
  unknown: 'border-border bg-surface',
};

/**
 * The academic side of a college or university posting (ADR 0002): appointment, pool or opening,
 * deadline, start term, pay, online or on-site, the discipline's minimum qualifications and how the
 * profile's degrees stand against them, foreign degree evaluation, equivalency, and the documents
 * to send. Every point the ad does not state is left out; the ad's own words are shown as evidence.
 */
/** The subject a posting is for ("Microbiology Instructor" -> "Microbiology"), for letters. */
const subjectOf = (title: string) => {
  const d = disciplinesInTitle(title)[0];
  return d ? d.specialty?.name ?? d.discipline.name : undefined;
};

export const AcademicPanel: React.FC<{ job: AcademicJobLike; profile?: UserProfileDto | null; facts?: AcademicFacts }> = ({ job, profile, facts }) => {
  const { t, i18n } = useTranslation();
  const n = (v: number) => formatNumber(v, i18n.language);
  const [docsOpen, setDocsOpen] = useState(false);
  const [netOpen, setNetOpen] = useState(false);
  const [coachOpen, setCoachOpen] = useState(false);
  const [incomeOpen, setIncomeOpen] = useState(false);
  // Phase 5B: the institution behind the posting, and its distance from home.
  const { data: directory } = useCollegeDirectory();
  const home = useHomePlace();
  const college = useMemo(
    () => directory?.forJob({ company: job.company, location: job.location, urls: [job.applyUrl, job.canonicalUrl] }),
    [directory, job.company, job.location, job.applyUrl, job.canonicalUrl]
  );
  const place = college ?? directory?.placeOf(job.location) ?? null;
  const away = place && home ? distanceFromHome(home, place, home.speedMph) : null;
  const ready = useMemo(() => documentsReadyFor(facts?.drafts ?? {}, job), [facts?.drafts, job]);
  const fit = useMemo(
    () =>
      academicJobFit(
        { title: job.title, description: job.descriptionMarkdown, company: job.company },
        {
          degrees: (profile?.education ?? []).map((e) => ({ degree: e.degree, fieldOfStudy: e.fieldOfStudy, institution: e.institution })),
          foreignDegree: facts?.foreignDegree ?? null,
          evaluationDone: facts?.evaluationDone ?? null,
          teachingYears: facts?.teachingYears,
          coursesTaught: facts?.coursesTaught,
          documentsReady: ready,
          // Years of work in a career-technical field, and licenses held in the person's own name.
          work: profile?.experiences ?? [],
          licenses: (facts?.credentials ?? []).filter((c) => c.confirmed || holderMatches(c.holder, profile?.contact?.fullName) !== false).map((c) => c.name),
        }
      ),
    [job.title, job.descriptionMarkdown, job.company, profile?.education, profile?.experiences, profile?.contact?.fullName, facts?.foreignDegree, facts?.evaluationDone, facts?.teachingYears, facts?.coursesTaught, facts?.credentials, ready]
  );
  const { posting } = fit;
  if (!posting.role.isAcademic) return null;

  const reasonText = (r: AcademicReason) => {
    switch (r.code) {
      case 'specialty':
        return t(`academic.reason.specialty.${r.fit}`, { specialty: r.specialty });
      case 'doctorate_bonus':
        return t('academic.reason.doctorate');
      case 'teaching_experience':
        return t('academic.reason.teaching_experience', { years: n(r.years) });
      case 'taught_course':
        return t('academic.reason.taught_course', { course: r.course });
      case 'field_experience':
        return t('academic.reason.field_experience', { years: n(r.years), discipline: r.discipline });
      default:
        return t(`academic.reason.${r.code}`, r as unknown as Record<string, string>);
    }
  };
  const gapText = (g: AcademicGap) => {
    switch (g.code) {
      case 'document':
        return t('academic.gap.document', { doc: t(`academic.doc.${g.kind}`) });
      case 'license':
        return t('academic.gap.license', { license: g.license });
      case 'degree_level':
        return t('academic.gap.degree_level', { level: g.level });
      default:
        return t(`academic.gap.${g.code}`);
    }
  };

  const chips = [
    ...posting.role.appointments.map((a) => t(`academic.appointment.${a}`)),
    ...(posting.modality ? [t(`academic.modality.${posting.modality}`)] : []),
    ...posting.schedule.map((s) => t(`academic.schedule.${s}`)),
  ];
  const pay = posting.pay;
  const payText = pay
    ? `$${n(pay.amount)}${pay.max ? `–$${n(pay.max)}` : ''} ${t(`academic.pay.${pay.unit}`)}`
    : null;
  // Phase 10: the ad's pay per course (or per month for a salary), with the assumption shown.
  const normalized = normalizePay(pay);
  const range = (r: { min: number; max: number }) => `$${n(r.min)}${r.max !== r.min ? `–$${n(r.max)}` : ''}`;
  const payEstimate =
    pay && normalized?.perCourse && pay.unit !== 'course'
      ? t('academic.income.perCourseEstimate', { amount: range(normalized.perCourse) })
      : pay && normalized?.perMonth && pay.unit === 'year'
        ? t('academic.income.perMonthEstimate', { amount: range(normalized.perMonth) })
        : null;

  return (
    <section className="rounded-xl border border-accent/30 bg-accent/5 p-5 flex flex-col gap-4" aria-label={t('academic.panel.title')}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <h4 className="text-sm font-semibold text-text inline-flex items-center gap-2">
          <GraduationCap className="w-4 h-4 text-accent" aria-hidden="true" />
          {t('academic.panel.title')}
        </h4>
        {fit.discipline && (
          <div className="text-end">
            <div className="text-xs text-muted">{t('academic.panel.subjectFit')}</div>
            <div className="text-lg font-bold text-text tabular-nums">{n(fit.subjectFit)}%</div>
          </div>
        )}
      </div>

      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <span key={c} className="text-xs px-2.5 py-0.5 rounded-full border border-border bg-surface text-text-2">
              {c}
            </span>
          ))}
        </div>
      )}

      {posting.role.isPool && (
        <div className="rounded-lg border border-warning/40 bg-warning-weak/40 p-3 text-xs text-text-2 flex items-start gap-2">
          <Info className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {t('academic.panel.poolNote')}
            {posting.pool?.expires && <> {t('academic.panel.poolExpires', { date: posting.pool.expires })}</>}
          </span>
        </div>
      )}

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        {fit.discipline && (
          <div>
            <dt className="text-muted">{t('academic.panel.discipline')}</dt>
            <dd className="text-text font-medium" dir="ltr">
              {fit.discipline.name}
              {fit.specialty && fit.specialty.name !== fit.discipline.name ? ` · ${fit.specialty.name}` : ''}
            </dd>
          </div>
        )}
        {posting.deadline && (
          <div>
            <dt className="text-muted inline-flex items-center gap-1">
              <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
              {t(`academic.deadline.${posting.deadline.kind}`)}
            </dt>
            <dd className="text-text font-medium">{posting.deadline.date ?? '—'}</dd>
          </div>
        )}
        {posting.startTerm && (
          <div>
            <dt className="text-muted">{t('academic.panel.startTerm')}</dt>
            <dd className="text-text font-medium" dir="ltr">
              {posting.startTerm}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-muted">{t('academic.panel.institution')}</dt>
          <dd className="text-text font-medium flex flex-col items-start gap-1">
            <InstitutionTag tag={institutionTag(job.company, college)} />
            {college && (
              <span className="text-muted font-normal text-xs" dir="ltr">
                {college.name} · {college.city}, {college.state}
              </span>
            )}
            {away && <div className="text-[11px] font-normal text-muted">{t('academic.home.distanceLong', { miles: n(Math.round(away.miles)), minutes: n(away.minutes) })}</div>}
          </dd>
        </div>
        {payText && (
          <div>
            <dt className="text-muted inline-flex items-center gap-1">
              <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
              {t('academic.panel.pay')}
            </dt>
            <dd className="text-text font-medium">
              {payText}
              {payEstimate && <div className="text-[11px] font-normal text-muted">{payEstimate}</div>}
              {job.id && (
                <button type="button" onClick={() => setIncomeOpen(true)} className="text-[11px] font-normal text-accent hover:underline cursor-pointer inline-flex items-center gap-1">
                  <Calculator className="w-3 h-3" aria-hidden="true" />
                  {t('academic.income.open')}
                </button>
              )}
            </dd>
          </div>
        )}
      </dl>

      {fit.qualification && (
        <div className={`rounded-lg border p-3 flex flex-col gap-1.5 ${STATUS_TONE[fit.qualification.status]}`}>
          <div className="text-xs font-semibold text-text">{t(`academic.status.${fit.qualification.status}`)}</div>
          <ul className="flex flex-col gap-1">
            {fit.reasons.map((r, i) => (
              <li key={i} className="text-xs text-text-2 flex items-start gap-1.5">
                <CircleDot className="w-3 h-3 mt-0.5 shrink-0 text-accent" aria-hidden="true" />
                <span>{reasonText(r)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {posting.minimumQualifications && (
        <div className="flex flex-col gap-1">
          <div className="text-xs font-medium text-muted">{t('academic.panel.minQuals')}</div>
          <blockquote className="text-xs text-text-2 border-s-2 border-border ps-3 leading-relaxed" dir="ltr">
            {posting.minimumQualifications.evidence}
          </blockquote>
        </div>
      )}

      {(posting.foreignDegree || posting.equivalency) && (
        <div className="flex flex-col gap-2">
          {posting.foreignDegree && (
            <div className="text-xs text-text-2 flex items-start gap-2">
              <Info className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
              <span>{posting.foreignDegree.naces ? t('academic.panel.foreignNaces') : t('academic.panel.foreign')}</span>
            </div>
          )}
          {posting.equivalency && (
            <div className="text-xs text-text-2 flex items-start gap-2">
              <Info className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
              <span>{t('academic.panel.equivalency')}</span>
            </div>
          )}
        </div>
      )}

      {fit.discipline && (fit.qualification?.status === 'equivalency' || (posting.equivalency?.offered && fit.qualification?.status !== 'meets' && fit.qualification?.status !== 'meets_combination')) && (() => {
        const request = facts?.drafts?.[draftKey('equivalency_statement', job)];
        const plan = equivalencyPlan(facts?.academic ?? { coursework: [], credentials: [] }, fit.discipline, {
          foreignDegree: facts?.foreignDegree ?? null,
          evaluationDone: facts?.evaluationDone ?? null,
          requestReady: Boolean(request && placeholdersOf(request.markdown).length === 0),
        });
        return (
          <div className="rounded-lg border border-warning/40 bg-warning-weak/30 p-3 flex flex-col gap-1.5">
            <div className="text-xs font-semibold text-text">{t('academic.equiv.title')}</div>
            <ol className="flex flex-col gap-1">
              {plan.steps.map((s) => (
                <li key={s.code} className="text-xs text-text-2 flex items-center gap-1.5">
                  {s.status === 'done' ? <CheckCircle2 className="w-3.5 h-3.5 text-success" aria-hidden="true" /> : <CircleDot className={`w-3.5 h-3.5 ${s.status === 'in_progress' ? 'text-accent' : 'text-muted'}`} aria-hidden="true" />}
                  <span>{t(`academic.equiv.step.${s.code}`)}</span>
                  {s.status === 'in_progress' && <span className="text-muted">· {t('academic.equiv.inProgress')}</span>}
                </li>
              ))}
            </ol>
            <div className="text-[11px] text-muted">{t('academic.equiv.units', { units: n(plan.graduateUnits), subject: fit.discipline.name })}</div>
          </div>
        );
      })()}

      {posting.documents.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="text-xs font-medium text-muted inline-flex items-center gap-1">
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            {t('academic.panel.documents')}
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1">
            {posting.documents.map((d) => (
              <li key={d.kind} className="text-xs text-text-2 flex items-center gap-1.5" title={d.evidence}>
                <span className={`w-1.5 h-1.5 rounded-full ${d.need === 'required' ? 'bg-danger' : d.need === 'optional' ? 'bg-muted' : 'bg-accent'}`} aria-hidden="true" />
                <span>{t(`academic.doc.${d.kind}`)}</span>
                <span className="text-muted">· {t(`academic.need.${d.need}`)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {fit.gaps.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <div className="text-xs font-medium text-muted inline-flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 text-warning" aria-hidden="true" />
            {t('academic.panel.todo')}
          </div>
          <ul className="flex flex-col gap-1">
            {fit.gaps.map((g, i) => (
              <li key={i} className="text-xs text-text-2">
                • {gapText(g)}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        fit.qualification && (
          <div className="text-xs text-success inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            {t('academic.panel.nothingMissing')}
          </div>
        )
      )}

      <div className="flex justify-end gap-2 flex-wrap">
        <Button variant="ghost" size="sm" onClick={() => setCoachOpen(true)}>
          <MessageSquare className="w-4 h-4" aria-hidden="true" />
          <span>{t('academic.coach.open')}</span>
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setNetOpen(true)}>
          <Users className="w-4 h-4" aria-hidden="true" />
          <span>{t('academic.net.open')}</span>
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setDocsOpen(true)}>
          <FileText className="w-4 h-4" aria-hidden="true" />
          <span>{t('academic.docs.prepare')}</span>
        </Button>
      </div>

      <p className="text-[11px] text-muted leading-relaxed">{t('academic.panel.disclaimer')}</p>
      {docsOpen && <AcademicDocumentsDialog job={job} onClose={() => setDocsOpen(false)} />}
      {incomeOpen && <IncomePlannerDialog focusJobId={job.id} onClose={() => setIncomeOpen(false)} />}
      {coachOpen && <InterviewCoachDialog job={job} institutionType={college?.kind} onClose={() => setCoachOpen(false)} />}
      {netOpen && <DepartmentContactsDialog institution={job.company} subject={subjectOf(job.title)} onClose={() => setNetOpen(false)} />}
    </section>
  );
};
