import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Award, BadgeCheck, BarChart3, BookOpen, Briefcase, FileText, Image as ImageIcon, Mail, PenLine, ScrollText, Trash2, Trophy } from 'lucide-react';
import { credentialExpired, holderMatches, parseProfileDocuments, type CredentialItem, type DocumentKind, type ProfileDocuments } from '@kaarjoo/shared';
import { commands } from '../../bindings.js';
import { useProfile, useSettings } from '../../queries/index.js';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card.js';

/** Changes the stored documents from their latest saved version (read, change, write). */
export async function updateProfileDocuments(change: (d: ProfileDocuments) => ProfileDocuments): Promise<void> {
  const res = await commands.settingsGetAll();
  const current = parseProfileDocuments(res.status === 'ok' ? (res.data as Record<string, string>)['profile.documents'] : null);
  await commands.settingsSet('profile.documents', JSON.stringify(change(current)));
}

const KIND_ICON: Record<DocumentKind, React.ComponentType<{ className?: string }>> = {
  resume: FileText,
  certificate: Award,
  license: BadgeCheck,
  transcript: ScrollText,
  evaluation: ScrollText,
  employment: Briefcase,
  publication: BookOpen,
  award: Trophy,
  recommendation: Mail,
  teaching_statement: PenLine,
  research_statement: PenLine,
  diversity_statement: PenLine,
  teaching_evaluation: BarChart3,
  photo: ImageIcon,
  other: FileText,
};

/**
 * Certificates, licenses, transcripts, evaluations and the photo the user uploaded (owner,
 * 2026-12-03), with what was read from each. A certificate in someone else's name is flagged and
 * left out of matching until the user confirms it is theirs.
 */
export const ProfileDocumentsCard: React.FC = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const { data: profile } = useProfile();
  const docs = useMemo(() => parseProfileDocuments(settings?.['profile.documents']), [settings]);
  const fullName = profile?.contact?.fullName ?? '';

  const save = async (change: (d: ProfileDocuments) => ProfileDocuments) => {
    await updateProfileDocuments(change);
    await queryClient.invalidateQueries({ queryKey: ['settings'] });
  };
  const removeCredential = (id: string) => void save((d) => ({ ...d, credentials: d.credentials.filter((c) => c.id !== id) }));
  const confirmCredential = (id: string) => void save((d) => ({ ...d, credentials: d.credentials.map((c) => (c.id === id ? { ...c, confirmed: true } : c)) }));
  const removeDocument = (id: string) =>
    void save((d) => ({
      ...d,
      documents: d.documents.filter((x) => x.id !== id),
      credentials: d.credentials.filter((c) => c.documentId !== id),
      photo: d.photo?.documentId === id ? undefined : d.photo,
    }));

  if (docs.credentials.length === 0 && docs.documents.filter((d) => d.kind !== 'resume').length === 0 && !docs.photo) return null;

  const credentialRow = (c: CredentialItem) => {
    const mismatch = !c.confirmed && holderMatches(c.holder, fullName) === false;
    const expired = credentialExpired(c);
    return (
      <li key={c.id} className={`rounded-lg border p-2.5 flex items-start justify-between gap-3 ${mismatch ? 'border-warning/50 bg-warning-weak/30' : 'border-border bg-surface'}`}>
        <div className="min-w-0 flex flex-col gap-0.5">
          <div className="text-sm text-text font-medium inline-flex items-center gap-2 flex-wrap">
            <span dir="auto">{c.name}</span>
            <span className="text-[10px] rounded-full bg-surface-3 text-text-2 px-1.5">{t(`profile.docs.credKind.${c.kind}`)}</span>
            {expired && <span className="text-[10px] rounded-full bg-danger/15 text-danger px-1.5">{t('profile.docs.expired')}</span>}
          </div>
          <div className="text-xs text-muted" dir="auto">
            {[c.issuer, c.issued && t('profile.docs.issued', { date: c.issued }), c.expires && t('profile.docs.expires', { date: c.expires }), c.credentialId && `#${c.credentialId}`].filter(Boolean).join(' · ')}
          </div>
          {mismatch && (
            <div className="text-xs text-warning inline-flex items-center gap-1.5 flex-wrap">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              {t('profile.docs.holderMismatch', { holder: c.holder, name: fullName })}
              <button type="button" onClick={() => confirmCredential(c.id)} className="underline cursor-pointer hover:text-text">
                {t('profile.docs.itsMine')}
              </button>
            </div>
          )}
        </div>
        <button type="button" onClick={() => removeCredential(c.id)} aria-label={t('common.removeItem', { name: c.name })} className="p-1 rounded-full text-muted hover:text-danger cursor-pointer shrink-0">
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </li>
    );
  };

  const files = docs.documents.filter((d) => d.kind !== 'resume');
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="inline-flex items-center gap-2">
            <Award className="w-4 h-4 text-accent" aria-hidden="true" />
            {t('profile.docs.title')}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {docs.photo?.dataUrl && (
          <div className="flex items-center gap-3">
            <img src={docs.photo.dataUrl} alt={t('profile.docs.photoAlt')} className="w-16 h-20 rounded-lg object-cover border border-border" />
            <p className="text-xs text-muted leading-relaxed">{t('profile.docs.photoNote')}</p>
          </div>
        )}
        {docs.credentials.length > 0 && (
          <section className="flex flex-col gap-2" aria-label={t('profile.docs.credentials')}>
            <h4 className="text-xs font-semibold text-muted">{t('profile.docs.credentials')}</h4>
            <ul className="flex flex-col gap-2">{docs.credentials.map(credentialRow)}</ul>
          </section>
        )}
        {files.length > 0 && (
          <section className="flex flex-col gap-2" aria-label={t('profile.docs.files')}>
            <h4 className="text-xs font-semibold text-muted">{t('profile.docs.files')}</h4>
            <ul className="flex flex-col gap-1.5">
              {files.map((d) => {
                const Icon = KIND_ICON[d.kind];
                return (
                  <li key={d.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <Icon className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                      <span className="text-[10px] rounded-full bg-surface-3 text-text-2 px-1.5 shrink-0">{t(`profile.docs.kind.${d.kind}`)}</span>
                      <span className="truncate text-text-2" dir="auto">
                        {d.fileName}
                      </span>
                      {d.summary && (
                        <span className="truncate text-muted" dir="auto">
                          — {d.summary}
                        </span>
                      )}
                      {d.factsSkipped && (
                        <span className="inline-flex items-center gap-1 text-warning shrink-0" title={t('profile.docs.factsSkipped')}>
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          <span className="sr-only">{t('profile.docs.factsSkipped')}</span>
                        </span>
                      )}
                    </span>
                    <button type="button" onClick={() => removeDocument(d.id)} aria-label={t('common.removeItem', { name: d.fileName })} className="p-1 rounded-full text-muted hover:text-danger cursor-pointer shrink-0">
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        <p className="text-[11px] text-muted leading-relaxed">
          {t('profile.docs.factsAdded')} {t('profile.docs.privacy')}
        </p>
      </CardContent>
    </Card>
  );
};
