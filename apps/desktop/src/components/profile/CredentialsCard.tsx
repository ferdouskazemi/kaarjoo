import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Plus, ShieldCheck, X } from 'lucide-react';
import {
  academicTargets,
  COMMON_GRADUATE_HOURS,
  graduateUnitsIn,
  NACES_MEMBERS,
  NACES_MEMBERS_URL,
  parseAcademicProfile,
  type AcademicProfile,
  type Coursework,
  type Credential,
} from '@kaarjoo/shared';
import { commands, type EducationItemDto, type UserProfileDto } from '../../bindings.js';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card.js';
import { Button } from '../ui/Button.js';
import { Input } from '../ui/Input.js';
import { formatNumber } from '../../utils/formatters.js';
import { updateAcademicProfile } from '../../utils/academic.js';

const degreeLabel = (e: EducationItemDto) => [e.degree, e.fieldOfStudy, e.institution].filter(Boolean).join(', ');
const selectClass = 'min-h-[34px] px-2 rounded-[var(--radius-md)] bg-surface border border-border text-xs text-text';

/**
 * Credentials and equivalency (ADR 0002, Phase 4): for each degree, whether it was earned outside
 * the US and where its evaluation stands; the graduate coursework from the transcripts; and the
 * graduate units counted per subject Kaarjoo searches. The equivalency request (Documents) uses
 * this coursework. Stored with the academic profile on this device.
 */
export const CredentialsCard: React.FC<{ profile: UserProfileDto }> = ({ profile }) => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const n = (v: number) => formatNumber(v, i18n.language);
  const [academic, setAcademic] = useState<AcademicProfile | null>(null);
  const [row, setRow] = useState({ course: '', units: '', unitType: 'semester' as Coursework['unitType'], level: 'graduate' as Coursework['level'], grade: '' });

  useEffect(() => {
    commands.settingsGetAll().then((res) => {
      if (res.status !== 'ok') return;
      setAcademic(parseAcademicProfile((res.data as Record<string, string>)['academic.profile']));
    });
  }, []);

  const save = async (change: (current: AcademicProfile) => AcademicProfile) => {
    const next = await updateAcademicProfile(change);
    setAcademic(next);
    const foreign = next.credentials.filter((c) => c.foreign);
    await Promise.all([
      // The career-track questions follow the per-degree answers.
      ...(next.credentials.length
        ? [
            commands.settingsSet('pref.academic.foreignDegree', foreign.length ? 'yes' : 'no'),
            commands.settingsSet('pref.academic.evaluationDone', foreign.length && foreign.every((c) => c.evaluation === 'received' || c.evaluation === 'not_needed') ? 'yes' : 'no'),
          ]
        : []),
    ]);
    void queryClient.invalidateQueries({ queryKey: ['settings'] });
  };

  const degrees = profile.education ?? [];
  const credFor = (label: string): Credential => academic?.credentials.find((c) => c.degree === label) ?? { degree: label, foreign: false, evaluation: 'not_started' };
  const setCred = (label: string, patch: Partial<Credential>) => {
    if (!academic) return;
    const updated = { ...credFor(label), ...patch };
    void save((cur) => ({ ...cur, credentials: [...cur.credentials.filter((c) => c.degree !== label), updated] }));
  };

  const addCourse = () => {
    if (!academic || !row.course.trim()) return;
    const units = Number(row.units.replace(',', '.'));
    const course: Coursework = {
      id: `cw_${Date.now()}`,
      course: row.course.trim(),
      units: Number.isFinite(units) && units > 0 ? units : 0,
      unitType: row.unitType,
      level: row.level,
      ...(row.grade.trim() ? { grade: row.grade.trim() } : {}),
    };
    setRow({ ...row, course: '', units: '', grade: '' });
    void save((cur) => ({ ...cur, coursework: [...cur.coursework, course] }));
  };

  // Graduate units for each discipline Kaarjoo searches.
  const perSubject = useMemo(() => {
    if (!academic) return [];
    const seen = new Set<string>();
    return academicTargets(degrees.map((e) => ({ degree: e.degree, fieldOfStudy: e.fieldOfStudy })))
      .filter((tg) => !seen.has(tg.discipline.id) && seen.add(tg.discipline.id))
      .map((tg) => ({ name: tg.discipline.name, units: graduateUnitsIn(academic.coursework, tg.discipline) }))
      .filter((x) => x.units > 0)
      .slice(0, 8);
  }, [academic, degrees]);

  if (!academic) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="inline-flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-accent" aria-hidden="true" />
            {t('academic.creds.title')}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-xs text-text-2 leading-relaxed">{t('academic.creds.desc')}</p>

        <div className="flex flex-col gap-3">
          {degrees.length === 0 && <p className="text-xs text-muted">{t('academic.creds.noDegrees')}</p>}
          {degrees.map((e) => {
            const label = degreeLabel(e);
            const c = credFor(label);
            return (
              <div key={e.id} className="rounded-lg border border-border bg-surface p-3 flex flex-col gap-2">
                <div className="text-sm text-text" dir="ltr">
                  {label}
                </div>
                <label className="text-xs text-text-2 inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={c.foreign} onChange={(ev) => setCred(label, { foreign: ev.target.checked })} className="accent-[var(--accent)]" />
                  {t('academic.creds.foreign')}
                </label>
                {c.foreign && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select value={c.evaluation} onChange={(ev) => setCred(label, { evaluation: ev.target.value as Credential['evaluation'] })} className={selectClass} aria-label={t('academic.creds.evaluation')}>
                      {(['not_started', 'ordered', 'received', 'not_needed'] as const).map((s) => (
                        <option key={s} value={s}>
                          {t(`academic.creds.status.${s}`)}
                        </option>
                      ))}
                    </select>
                    <select value={c.evaluator ?? ''} onChange={(ev) => setCred(label, { evaluator: ev.target.value || undefined })} className={selectClass} aria-label={t('academic.creds.evaluator')}>
                      <option value="">{t('academic.creds.evaluator')}</option>
                      {NACES_MEMBERS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <select value={c.reportType ?? ''} onChange={(ev) => setCred(label, { reportType: (ev.target.value || undefined) as Credential['reportType'] })} className={selectClass} aria-label={t('academic.creds.reportType')}>
                      <option value="">{t('academic.creds.reportType')}</option>
                      <option value="course_by_course">{t('academic.creds.report.course_by_course')}</option>
                      <option value="document">{t('academic.creds.report.document')}</option>
                    </select>
                    <label className="text-xs text-text-2 inline-flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={Boolean(c.translationNeeded)} onChange={(ev) => setCred(label, { translationNeeded: ev.target.checked })} className="accent-[var(--accent)]" />
                      {t('academic.creds.translation')}
                    </label>
                  </div>
                )}
              </div>
            );
          })}
          <a href={NACES_MEMBERS_URL} target="_blank" rel="noreferrer" className="text-xs text-accent-text inline-flex items-center gap-1 self-start hover:underline">
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            {t('academic.creds.nacesLink')}
          </a>
          <p className="text-[11px] text-muted leading-relaxed">{t('academic.creds.reportHint')}</p>
        </div>

        <div className="flex flex-col gap-2">
          <div className="text-xs font-medium text-muted">{t('academic.creds.coursework')}</div>
          {academic.coursework.length > 0 && (
            <table className="w-full text-xs" dir="ltr">
              <thead>
                <tr className="text-muted text-start">
                  <th className="text-start font-normal py-1">{t('academic.creds.col.course')}</th>
                  <th className="text-start font-normal">{t('academic.creds.col.units')}</th>
                  <th className="text-start font-normal">{t('academic.creds.col.level')}</th>
                  <th className="text-start font-normal">{t('academic.creds.col.grade')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {academic.coursework.map((c) => (
                  <tr key={c.id} className="border-t border-border text-text-2">
                    <td className="py-1">{c.course}</td>
                    <td>
                      {n(c.units)} {t(`academic.creds.unit.${c.unitType}`)}
                    </td>
                    <td>{t(`academic.creds.level.${c.level}`)}</td>
                    <td>{c.grade ?? ''}</td>
                    <td className="text-end">
                      <button type="button" onClick={() => void save((cur) => ({ ...cur, coursework: cur.coursework.filter((x) => x.id !== c.id) }))} aria-label={t('academic.profile.remove')} className="p-0.5 text-muted hover:text-danger cursor-pointer">
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-[12rem]">
              <Input value={row.course} onChange={(e) => setRow({ ...row, course: e.target.value })} placeholder={t('academic.creds.col.course')} aria-label={t('academic.creds.col.course')} dir="ltr" />
            </div>
            <div className="w-20">
              <Input value={row.units} onChange={(e) => setRow({ ...row, units: e.target.value })} placeholder={t('academic.creds.col.units')} aria-label={t('academic.creds.col.units')} inputMode="decimal" dir="ltr" />
            </div>
            <select value={row.unitType} onChange={(e) => setRow({ ...row, unitType: e.target.value as Coursework['unitType'] })} className={selectClass} aria-label={t('academic.creds.col.units')}>
              <option value="semester">{t('academic.creds.unit.semester')}</option>
              <option value="quarter">{t('academic.creds.unit.quarter')}</option>
            </select>
            <select value={row.level} onChange={(e) => setRow({ ...row, level: e.target.value as Coursework['level'] })} className={selectClass} aria-label={t('academic.creds.col.level')}>
              <option value="graduate">{t('academic.creds.level.graduate')}</option>
              <option value="upper">{t('academic.creds.level.upper')}</option>
              <option value="lower">{t('academic.creds.level.lower')}</option>
            </select>
            <div className="w-16">
              <Input value={row.grade} onChange={(e) => setRow({ ...row, grade: e.target.value })} placeholder={t('academic.creds.col.grade')} aria-label={t('academic.creds.col.grade')} dir="ltr" />
            </div>
            <Button variant="secondary" size="sm" onClick={addCourse}>
              <Plus className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
          {perSubject.length > 0 && (
            <ul className="flex flex-col gap-1">
              {perSubject.map((s) => (
                <li key={s.name} className="text-xs text-text-2">
                  {t('academic.creds.unitsIn', { units: n(s.units), subject: s.name })}
                  {s.units >= COMMON_GRADUATE_HOURS ? ` ✓` : ` · ${t('academic.creds.commonHours', { hours: n(COMMON_GRADUATE_HOURS) })}`}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
