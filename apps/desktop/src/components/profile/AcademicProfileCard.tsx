import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, Check, FileText, Loader2, Plus, ScanText, X } from 'lucide-react';
import { emptyAcademicProfile, parseAcademicProfile, teachingYears, type AcademicProfile } from '@kaarjoo/shared';
import { commands } from '../../bindings.js';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card.js';
import { Button } from '../ui/Button.js';
import { Input } from '../ui/Input.js';
import { formatNumber } from '../../utils/formatters.js';
import { AcademicDocumentsDialog } from '../academic/AcademicDocumentsDialog.js';
import { updateAcademicProfile } from '../../utils/academic.js';

type TextListKey = 'coursesTaught' | 'canTeach' | 'researchInterests' | 'memberships' | 'service';
type ItemListKey = 'publications' | 'presentations' | 'grants' | 'awards';

const ITEM_SECTIONS: ItemListKey[] = ['publications', 'presentations', 'grants', 'awards'];
const TEXT_SECTIONS: TextListKey[] = ['coursesTaught', 'canTeach', 'researchInterests', 'memberships', 'service'];

/**
 * The academic profile (ADR 0002, Phase 2): publications, teaching and courses, research
 * interests, awards, memberships and references, read from the résumé by rules and corrected
 * here. Kaarjoo uses it for academic matching, documents and forms. Stored on this device only.
 */
export const AcademicProfileCard: React.FC = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const n = (v: number) => formatNumber(v, i18n.language);
  const [profile, setProfile] = useState<AcademicProfile | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [docsOpen, setDocsOpen] = useState(false);

  useEffect(() => {
    commands.settingsGetAll().then((res) => {
      if (res.status !== 'ok') return;
      const json = (res.data as Record<string, string>)['academic.profile'];
      setProfile(json ? parseAcademicProfile(json) : null);
    });
  }, []);

  const readFromResume = async () => {
    setReading(true);
    setError(null);
    try {
      const res = await commands.academicExtractProfile();
      if (res.status === 'error') throw new Error(res.error);
      setProfile(parseAcademicProfile(res.data));
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setReading(false);
    }
  };

  const save = async (change: (current: AcademicProfile) => AcademicProfile) => {
    setProfile(await updateAcademicProfile(change));
    void queryClient.invalidateQueries({ queryKey: ['settings'] });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const years = useMemo(() => (profile ? teachingYears(profile.teaching) : 0), [profile]);
  const p = profile ?? emptyAcademicProfile();

  const removeItem = (key: ItemListKey, id: string) => void save((cur) => ({ ...cur, [key]: (cur[key] as Array<{ id: string }>).filter((x) => x.id !== id) }) as AcademicProfile);
  const addItem = (key: ItemListKey) => {
    const text = draft.trim();
    if (!text) return;
    const year = /\b(19|20)\d{2}\b/.exec(text)?.[0];
    const item = { id: `${key}_user_${Date.now()}`, text, ...(year ? { year: Number(year) } : {}), ...(key === 'publications' ? { kind: 'other' as const } : {}) };
    setDraft('');
    void save((cur) => ({ ...cur, [key]: [...(cur[key] as unknown[]), item] }) as AcademicProfile);
  };
  const removeText = (key: TextListKey, value: string) => void save((cur) => ({ ...cur, [key]: cur[key].filter((x) => x !== value) }));
  const addText = (key: TextListKey) => {
    const text = draft.trim();
    if (!text || p[key].includes(text)) return;
    setDraft('');
    void save((cur) => ({ ...cur, [key]: cur[key].includes(text) ? cur[key] : [...cur[key], text] }));
  };

  const counts: Array<[string, number]> = [
    ['publications', p.publications.length],
    ['presentations', p.presentations.length],
    ['grants', p.grants.length],
    ['teaching', p.teaching.length],
    ['coursesTaught', p.coursesTaught.length],
    ['references', p.references.length],
  ];

  const sectionHeader = (key: string, count: number) => (
    <button
      type="button"
      onClick={() => {
        setOpen(open === key ? null : key);
        setDraft('');
      }}
      aria-expanded={open === key}
      className="w-full flex items-center justify-between py-2 text-sm text-text cursor-pointer hover:text-accent"
    >
      <span>{t(`academic.profile.section.${key}`)}</span>
      <span className="text-xs text-muted tabular-nums">{n(count)}</span>
    </button>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="inline-flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-accent" aria-hidden="true" />
            {t('academic.profile.title')}
          </span>
        </CardTitle>
        {saved && (
          <span className="text-xs text-success inline-flex items-center gap-1">
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            {t('academic.profile.saved')}
          </span>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-xs text-text-2 leading-relaxed">{t('academic.profile.desc')}</p>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="secondary" size="sm" onClick={readFromResume} disabled={reading}>
            {reading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <ScanText className="w-4 h-4" aria-hidden="true" />}
            <span>{profile ? t('academic.profile.readAgain') : t('academic.profile.read')}</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setDocsOpen(true)}>
            <FileText className="w-4 h-4" aria-hidden="true" />
            <span>{t('academic.docs.open')}</span>
          </Button>
          {profile && years > 0 && <span className="text-xs text-text-2">{t('academic.profile.teachingYears', { years: n(years) })}</span>}
        </div>
        {docsOpen && <AcademicDocumentsDialog onClose={() => setDocsOpen(false)} />}
        {error && (
          <p role="alert" className="text-xs text-danger">
            {t('academic.profile.readFailed')}
          </p>
        )}
        {!profile && !reading && <p className="text-xs text-muted">{t('academic.profile.empty')}</p>}

        {profile && (
          <>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {counts.map(([key, count]) => (
                <div key={key} className="rounded-lg border border-border bg-surface p-2 text-center">
                  <div className="text-lg font-semibold text-text tabular-nums">{n(count)}</div>
                  <div className="text-[11px] text-muted leading-tight">{t(`academic.profile.section.${key}`)}</div>
                </div>
              ))}
            </div>

            <div className="divide-y divide-border">
              <div>
                {sectionHeader('teaching', p.teaching.length)}
                {open === 'teaching' && (
                  <ul className="pb-3 flex flex-col gap-1.5">
                    {p.teaching.length === 0 && <li className="text-xs text-muted">{t('academic.profile.none')}</li>}
                    {p.teaching.map((tch) => (
                      <li key={tch.id} className="text-xs text-text-2 flex items-start justify-between gap-2" dir="ltr">
                        <span>
                          <span className="text-text">{[tch.role, tch.institution].filter(Boolean).join(' · ') || '—'}</span>
                          {(tch.start || tch.current) && <span className="text-muted"> · {tch.start ?? ''}–{tch.current ? t('academic.profile.present') : tch.end ?? ''}</span>}
                          {tch.courses.length > 0 && <span className="block text-muted">{tch.courses.join('; ')}</span>}
                        </span>
                        <button type="button" onClick={() => void save((cur) => ({ ...cur, teaching: cur.teaching.filter((x) => x.id !== tch.id) }))} aria-label={t('academic.profile.remove')} className="p-0.5 text-muted hover:text-danger cursor-pointer">
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {ITEM_SECTIONS.map((key) => (
                <div key={key}>
                  {sectionHeader(key, (p[key] as unknown[]).length)}
                  {open === key && (
                    <div className="pb-3 flex flex-col gap-2">
                      <ul className="flex flex-col gap-1.5">
                        {(p[key] as Array<{ id: string; text: string }>).map((item) => (
                          <li key={item.id} className="text-xs text-text-2 flex items-start justify-between gap-2" dir="ltr">
                            <span>{item.text}</span>
                            <button type="button" onClick={() => removeItem(key, item.id)} aria-label={t('academic.profile.remove')} className="p-0.5 text-muted hover:text-danger cursor-pointer">
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                      <div className="flex items-center gap-2">
                        <Input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addItem(key)} placeholder={t('academic.profile.addPlaceholder')} aria-label={t('academic.profile.add')} dir="ltr" />
                        <Button variant="secondary" size="sm" onClick={() => addItem(key)}>
                          <Plus className="w-4 h-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {TEXT_SECTIONS.map((key) => (
                <div key={key}>
                  {sectionHeader(key, p[key].length)}
                  {open === key && (
                    <div className="pb-3 flex flex-col gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        {p[key].map((value) => (
                          <span key={value} className="text-xs px-2.5 py-0.5 rounded-full border border-border bg-surface text-text-2 inline-flex items-center gap-1" dir="ltr">
                            {value}
                            <button type="button" onClick={() => removeText(key, value)} aria-label={t('academic.profile.remove')} className="text-muted hover:text-danger cursor-pointer">
                              <X className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center gap-2">
                        <Input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addText(key)} placeholder={t('academic.profile.addPlaceholder')} aria-label={t('academic.profile.add')} dir="ltr" />
                        <Button variant="secondary" size="sm" onClick={() => addText(key)}>
                          <Plus className="w-4 h-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              <div>
                {sectionHeader('references', p.references.length)}
                {open === 'references' && (
                  <ul className="pb-3 flex flex-col gap-1.5">
                    {p.references.length === 0 && <li className="text-xs text-muted">{t('academic.profile.none')}</li>}
                    {p.references.map((r) => (
                      <li key={r.id} className="text-xs text-text-2 flex items-start justify-between gap-2" dir="ltr">
                        <span>
                          <span className="text-text">{r.name}</span>
                          {[r.title, r.institution, r.email, r.phone].filter(Boolean).length > 0 && <span className="text-muted"> · {[r.title, r.institution, r.email, r.phone].filter(Boolean).join(' · ')}</span>}
                        </span>
                        <button type="button" onClick={() => void save((cur) => ({ ...cur, references: cur.references.filter((x) => x.id !== r.id) }))} aria-label={t('academic.profile.remove')} className="p-0.5 text-muted hover:text-danger cursor-pointer">
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
};
