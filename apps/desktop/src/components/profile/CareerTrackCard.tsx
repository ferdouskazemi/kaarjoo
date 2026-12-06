import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GraduationCap, Info } from 'lucide-react';
import { academicDegreeLevel, academicTargets, type SearchPriority } from '@kaarjoo/shared';
import { commands, type UserProfileDto } from '../../bindings.js';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card.js';
import { SegmentedControl } from '../ui/SegmentedControl.js';
import { AcademicProfileCard } from './AcademicProfileCard.js';
import { CredentialsCard } from './CredentialsCard.js';
import { BrowsePortalsCard } from './BrowsePortalsCard.js';
import { HomeDistanceSetting } from './HomeDistanceSetting.js';
import { effectiveCareerTrack } from '../../utils/careerTrack.js';

export type { CareerTrack } from '../../utils/careerTrack.js';
import type { CareerTrack } from '../../utils/careerTrack.js';

const PRIORITY_TONE: Record<SearchPriority, string> = {
  very_high: 'border-success/40 bg-success-weak/40 text-text',
  high: 'border-accent/40 bg-accent/10 text-text',
  check: 'border-warning/40 bg-warning-weak/40 text-text-2',
};

/**
 * Industry jobs, academic (faculty) jobs or both (ADR 0002). On the academic track Kaarjoo also
 * searches college and university postings, judges them by the discipline's minimum
 * qualifications, and shows the subjects it will search, worked out from the profile's degrees.
 * Saved at once.
 */
export const CareerTrackCard: React.FC<{ profile: UserProfileDto }> = ({ profile }) => {
  const { t } = useTranslation();
  const [track, setTrack] = useState<CareerTrack>('industry');
  // No choice saved: the track the desired titles point to, as the search uses it (2026-12-05).
  const [auto, setAuto] = useState(false);
  const [foreign, setForeign] = useState<'yes' | 'no' | ''>('');
  const [evaluated, setEvaluated] = useState<'yes' | 'no' | ''>('');

  useEffect(() => {
    commands.settingsGetAll().then((res) => {
      if (res.status !== 'ok') return;
      const map = res.data as Partial<Record<string, string>>;
      const effective = effectiveCareerTrack(map, profile.targetTitles ?? []);
      setTrack(effective.track);
      setAuto(!effective.chosen);
      const f = map['pref.academic.foreignDegree'];
      if (f === 'yes' || f === 'no') setForeign(f);
      const e = map['pref.academic.evaluationDone'];
      if (e === 'yes' || e === 'no') setEvaluated(e);
    });
  }, []);

  const degrees = useMemo(
    () => (profile.education ?? []).map((e) => ({ degree: e.degree, fieldOfStudy: e.fieldOfStudy, institution: e.institution })),
    [profile.education]
  );
  // Jobs count for career-technical subjects (years of work in the trade).
  const targets = useMemo(() => academicTargets(degrees, profile.experiences ?? []), [degrees, profile.experiences]);
  const hasGraduateDegree = degrees.some((d) => academicDegreeLevel(d.degree) >= 4);

  const save = (key: string, value: string) => void commands.settingsSet(key, value);
  const changeTrack = (next: CareerTrack) => {
    setTrack(next);
    setAuto(false);
    save('pref.careerTrack', next);
  };

  // One chip per subject, the best priority it has.
  const subjects = useMemo(() => {
    const seen = new Map<string, SearchPriority>();
    for (const target of targets) {
      const name = target.specialty && target.specialty.name !== target.discipline.name ? target.specialty.name : target.discipline.name;
      if (!seen.has(name)) seen.set(name, target.priority);
    }
    return [...seen.entries()].slice(0, 24);
  }, [targets]);

  return (
    <>
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="inline-flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-accent" aria-hidden="true" />
            {t('academic.track.title')}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-xs text-text-2 leading-relaxed">{t('academic.track.desc')}</p>
        <SegmentedControl
          value={track}
          onChange={changeTrack}
          ariaLabel={t('academic.track.title')}
          options={[
            { value: 'industry', label: t('academic.track.industry') },
            { value: 'academic', label: t('academic.track.academic') },
            { value: 'both', label: t('academic.track.both') },
          ]}
        />
        {auto && <p className="text-[11px] text-muted -mt-2">{t('academic.track.auto')}</p>}

        {track === 'industry' && hasGraduateDegree && (
          <div className="rounded-xl border border-accent/30 bg-accent/5 p-3 text-xs text-text-2 flex items-start gap-2">
            <Info className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
            <span>{t('academic.track.suggest')}</span>
          </div>
        )}

        {track !== 'industry' && (
          <>
            <div className="flex flex-col gap-2">
              <div className="text-xs font-medium text-muted">{t('academic.subjects.title')}</div>
              {subjects.length === 0 ? (
                <p className="text-xs text-text-2">{t('academic.subjects.none')}</p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {subjects.map(([name, priority]) => (
                      <span key={name} dir="ltr" className={`text-xs px-2.5 py-1 rounded-full border ${PRIORITY_TONE[priority]}`} title={t(`academic.priority.${priority}`)}>
                        {name}
                      </span>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] text-muted">
                    {(['very_high', 'high', 'check'] as SearchPriority[]).map((p) => (
                      <span key={p} className="inline-flex items-center gap-1.5">
                        <span className={`w-2.5 h-2.5 rounded-full border ${PRIORITY_TONE[p]}`} aria-hidden="true" />
                        {t(`academic.priority.${p}`)}
                      </span>
                    ))}
                  </div>
                  <p className="text-[11px] text-muted leading-relaxed">{t('academic.subjects.note')}</p>
                </>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-muted">{t('academic.foreign.question')}</label>
                <SegmentedControl
                  value={foreign || 'unset'}
                  onChange={(v) => {
                    const next = v === 'unset' ? '' : (v as 'yes' | 'no');
                    setForeign(next);
                    save('pref.academic.foreignDegree', next);
                  }}
                  ariaLabel={t('academic.foreign.question')}
                  options={[
                    { value: 'yes', label: t('common.yes') },
                    { value: 'no', label: t('common.no') },
                    { value: 'unset', label: t('academic.foreign.unset') },
                  ]}
                />
              </div>
              {foreign === 'yes' && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-muted">{t('academic.foreign.evaluation')}</label>
                  <SegmentedControl
                    value={evaluated || 'no'}
                    onChange={(v) => {
                      setEvaluated(v as 'yes' | 'no');
                      save('pref.academic.evaluationDone', v);
                    }}
                    ariaLabel={t('academic.foreign.evaluation')}
                    options={[
                      { value: 'yes', label: t('common.yes') },
                      { value: 'no', label: t('common.no') },
                    ]}
                  />
                </div>
              )}
            </div>
            {foreign === 'yes' && evaluated !== 'yes' && <p className="text-[11px] text-text-2 leading-relaxed">{t('academic.foreign.hint')}</p>}
            <HomeDistanceSetting />
          </>
        )}
      </CardContent>
    </Card>
    {track !== 'industry' && <AcademicProfileCard />}
    {track !== 'industry' && <CredentialsCard profile={profile} />}
    {track !== 'industry' && <BrowsePortalsCard />}
    </>
  );
};
