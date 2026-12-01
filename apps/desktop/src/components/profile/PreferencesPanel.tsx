import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { commands, type UserProfileDto } from '../../bindings.js';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card.js';
import { Button } from '../ui/Button.js';
import { Badge } from '../ui/Badge.js';
import { Input } from '../ui/Input.js';
import { SegmentedControl } from '../ui/SegmentedControl.js';
import { Plus, X, Check } from 'lucide-react';
import { formatNumber } from '../../utils/formatters.js';

export interface PreferencesPanelProps {
  profile: UserProfileDto;
  onSaveProfile: (updated: UserProfileDto) => Promise<void>;
  onContinue: () => void;
}

/** Questions most application forms ask; keys match the engine's saved-answer keys. */
const COMMON_QUESTIONS: Array<{ key: string; kind: 'yesno' | 'text'; ltr?: boolean }> = [
  { key: 'work_authorization', kind: 'yesno' },
  { key: 'visa_sponsorship', kind: 'yesno' },
  { key: 'us_person', kind: 'yesno' },
  { key: 'age_18', kind: 'yesno' },
  { key: 'relocation', kind: 'yesno' },
  { key: 'onsite', kind: 'yesno' },
  { key: 'security_clearance', kind: 'yesno' },
  { key: 'government_official', kind: 'yesno' },
  { key: 'government_relative', kind: 'yesno' },
  { key: 'employee_relative', kind: 'yesno' },
  { key: 'referral', kind: 'yesno' },
  { key: 'how_heard', kind: 'text' },
  { key: 'notice_period', kind: 'text' },
  { key: 'salary', kind: 'text', ltr: true },
  { key: 'years_of_experience', kind: 'text', ltr: true },
  { key: 'pronouns', kind: 'text' },
];

export const PreferencesPanel: React.FC<PreferencesPanelProps> = ({
  profile,
  onSaveProfile,
  onContinue,
}) => {
  const { t, i18n } = useTranslation();
  const [targetTitles, setTargetTitles] = useState<string[]>(profile.targetTitles ?? []);
  const [newTitle, setNewTitle] = useState('');
  const [locations, setLocations] = useState(profile.contact.location || 'Remote');
  const [remotePref, setRemotePref] = useState<'remote' | 'hybrid' | 'on-site'>(
    profile.contact.location && !/remote/i.test(profile.contact.location) ? 'on-site' : 'remote'
  );
  const [salaryFloor, setSalaryFloor] = useState('');
  const [workAuth, setWorkAuth] = useState('');
  const [noticePeriod, setNoticePeriod] = useState('2 weeks');
  const [linkedinUrl, setLinkedinUrl] = useState(profile.contact.linkedinUrl ?? '');
  const [githubUrl, setGithubUrl] = useState(profile.contact.githubUrl ?? '');
  const [answerBank, setAnswerBank] = useState<Array<{ question: string; answer: string }>>([
    { question: 'Notice period', answer: '2 weeks' },
  ]);
  const [savedBanner, setSavedBanner] = useState(false);
  // Answers to questions most application forms ask; filled in automatically on every form.
  const [commonAnswers, setCommonAnswers] = useState<Record<string, string>>({});

  useEffect(() => {
    commands.settingsGetAll().then((res) => {
      if (res.status !== 'ok') return;
      const map = res.data as Partial<Record<string, string>>;
      if (map['pref.locations']) {
        setLocations(map['pref.locations']);
      } else if (profile.contact.location) {
        setLocations(profile.contact.location);
      }
      if (map['pref.remote']) setRemotePref((map['pref.remote'] as any) || 'remote');
      if (map['pref.desiredTitles'] && (!profile.targetTitles || profile.targetTitles.length === 0)) {
        try {
          const parsed = JSON.parse(map['pref.desiredTitles']);
          if (Array.isArray(parsed) && parsed.length > 0) setTargetTitles(parsed);
        } catch {
          // ignore
        }
      }
      if (map['pref.salaryFloor']) setSalaryFloor(map['pref.salaryFloor']);
      if (map['pref.workAuth']) setWorkAuth(map['pref.workAuth']);
      if (map['pref.noticePeriod']) setNoticePeriod(map['pref.noticePeriod']);
      if (map['pref.answers']) {
        try {
          const parsed = JSON.parse(map['pref.answers']);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) setCommonAnswers(parsed);
        } catch {
          // ignore
        }
      }
      if (map['pref.answerBank']) {
        try {
          const parsed = JSON.parse(map['pref.answerBank']);
          if (Array.isArray(parsed)) setAnswerBank(parsed);
        } catch {
          // ignore
        }
      }
    });
  }, [profile.contact.location, profile.targetTitles]);

  const addTitle = () => {
    const trimmed = newTitle.trim();
    if (!trimmed || targetTitles.includes(trimmed)) return;
    setTargetTitles([...targetTitles, trimmed]);
    setNewTitle('');
  };

  const effectiveTitles = (() => {
    const pending = newTitle.trim();
    if (pending && !targetTitles.includes(pending)) {
      return [...targetTitles, pending];
    }
    return targetTitles;
  })();

  const handleSaveAll = async () => {
    const nextTitles = effectiveTitles;
    if (nextTitles !== targetTitles) {
      setTargetTitles(nextTitles);
      setNewTitle('');
    }
    await Promise.all([
      commands.settingsSet('pref.locations', locations),
      commands.settingsSet('pref.remote', remotePref),
      commands.settingsSet('pref.desiredTitles', JSON.stringify(nextTitles)),
      commands.settingsSet('pref.salaryFloor', salaryFloor),
      commands.settingsSet('pref.workAuth', workAuth),
      commands.settingsSet('pref.noticePeriod', noticePeriod),
      commands.settingsSet('pref.answerBank', JSON.stringify(answerBank)),
      commands.settingsSet(
        'pref.answers',
        JSON.stringify(Object.fromEntries(Object.entries(commonAnswers).filter(([, v]) => v.trim() !== '')))
      ),
      onSaveProfile({
        ...profile,
        targetTitles: nextTitles,
        contact: {
          ...profile.contact,
          linkedinUrl: linkedinUrl.trim() || null,
          githubUrl: githubUrl.trim() || null,
        },
      }),
    ]);
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 2500);
  };

  return (
    <div className="flex flex-col gap-4 max-w-4xl mx-auto w-full p-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('preferences.title')}</CardTitle>
          <Badge tone={targetTitles.length > 0 ? 'ok' : 'bad'}>
            {targetTitles.length > 0
              ? t('preferences.targetRolesCount', {
                  count: targetTitles.length,
                  n: formatNumber(targetTitles.length, i18n.language),
                })
              : t('preferences.addAtLeastOne')}
          </Badge>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-muted">{t('preferences.targetTitles')}</label>
            <div className="flex flex-wrap gap-2">
              {targetTitles.map((title) => (
                <Badge key={title} tone="info" className="gap-1.5">
                  <span>{title}</span>
                  <button
                    type="button"
                    aria-label={t('preferences.removeTitle', { title })}
                    onClick={() => setTargetTitles(targetTitles.filter((x) => x !== title))}
                    className="cursor-pointer hover:text-text"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </Badge>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTitle();
                  }
                }}
                placeholder={t('preferences.titlePlaceholder')}
                aria-label={t('preferences.addTitle')}
              />
              <Button variant="secondary" size="sm" onClick={addTitle}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{t('preferences.add')}</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted">{t('preferences.locations')}</label>
              <Input value={locations} onChange={(e) => setLocations(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted">{t('preferences.remotePreference')}</label>
              <SegmentedControl
                value={remotePref}
                onChange={setRemotePref}
                ariaLabel={t('preferences.remotePreference')}
                options={[
                  { value: 'remote', label: t('preferences.remote') },
                  { value: 'hybrid', label: t('preferences.hybrid') },
                  { value: 'on-site', label: t('preferences.onSite') },
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted">{t('preferences.minSalary')}</label>
              <Input
                dir="ltr"
                value={salaryFloor}
                onChange={(e) => setSalaryFloor(e.target.value)}
                placeholder={t('preferences.salaryPlaceholder')}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted">{t('preferences.workAuth')}</label>
              <Input
                value={workAuth}
                onChange={(e) => setWorkAuth(e.target.value)}
                placeholder={t('preferences.workAuthPlaceholder')}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted">{t('preferences.linkedinUrl')}</label>
              <Input
                dir="ltr"
                value={linkedinUrl}
                onChange={(e) => setLinkedinUrl(e.target.value)}
                placeholder="https://linkedin.com/in/..."
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted">{t('preferences.githubUrl')}</label>
              <Input
                dir="ltr"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
                placeholder="https://github.com/..."
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('commonAnswers.title')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-xs text-text-2">{t('commonAnswers.desc')}</p>
          {COMMON_QUESTIONS.map((q) => (
            <div key={q.key} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3 last:border-b-0 last:pb-0">
              <span className="text-sm text-text">{t(`commonAnswers.q.${q.key}`)}</span>
              {q.kind === 'yesno' ? (
                <div className="flex gap-1.5 shrink-0" role="radiogroup" aria-label={t(`commonAnswers.q.${q.key}`)}>
                  {(['Yes', 'No'] as const).map((v) => {
                    const on = commonAnswers[q.key] === v;
                    return (
                      <button
                        key={v}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setCommonAnswers((prev) => ({ ...prev, [q.key]: on ? '' : v }))}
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
                  value={commonAnswers[q.key] ?? ''}
                  onChange={(e) => setCommonAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                  placeholder={t(`commonAnswers.placeholder.${q.key}`, { defaultValue: '' })}
                  aria-label={t(`commonAnswers.q.${q.key}`)}
                />
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('preferences.answerBank')}</CardTitle>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setAnswerBank([...answerBank, { question: '', answer: '' }])}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t('preferences.addQa')}</span>
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {answerBank.map((row, idx) => (
            <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Input
                value={row.question}
                onChange={(e) => {
                  const next = [...answerBank];
                  next[idx] = { ...next[idx], question: e.target.value };
                  setAnswerBank(next);
                }}
                placeholder={t('preferences.questionPlaceholder')}
              />
              <Input
                value={row.answer}
                onChange={(e) => {
                  const next = [...answerBank];
                  next[idx] = { ...next[idx], answer: e.target.value };
                  setAnswerBank(next);
                }}
                placeholder={t('preferences.answerPlaceholder')}
              />
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <Button variant="secondary" size="md" onClick={() => void handleSaveAll()}>
          {savedBanner ? <Check className="w-4 h-4 text-success" aria-hidden="true" /> : null}
          <span>{savedBanner ? t('common.saved') : t('common.save')}</span>
        </Button>
        <Button
          variant="primary"
          size="md"
          disabled={effectiveTitles.length === 0}
          disabledReason={t('preferences.needTitleReason')}
          onClick={() => {
            void handleSaveAll().then(onContinue);
          }}
        >
          <span>{t('preferences.continue')}</span>
        </Button>
      </div>
    </div>
  );
};
