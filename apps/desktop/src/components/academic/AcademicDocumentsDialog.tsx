import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileDown, FileText, Loader2, RefreshCw, Save, X } from 'lucide-react';
import { readAcademicPosting, type AcademicDocumentKind } from '@kaarjoo/shared';
import { commands } from '../../bindings.js';
import { useProfile, useSettings } from '../../queries/index.js';
import { Button } from '../ui/Button.js';
import { academicCall } from '../../utils/academic.js';

export type AcademicDocKind =
  | 'academic_cv'
  | 'cover_letter'
  | 'letter_of_interest'
  | 'teaching_philosophy'
  | 'research_statement'
  | 'diversity_statement'
  | 'equivalency_statement'
  | 'references_list'
  | 'teaching_portfolio';

/** Which generated document answers which document an ad asks for. */
export const DOC_FOR_POSTING: Partial<Record<AcademicDocumentKind, AcademicDocKind>> = {
  cv: 'academic_cv',
  cover_letter: 'cover_letter',
  teaching_philosophy: 'teaching_philosophy',
  research_statement: 'research_statement',
  diversity_statement: 'diversity_statement',
  references: 'references_list',
  equivalency_form: 'equivalency_statement',
  syllabus: 'teaching_portfolio',
  teaching_demo: 'teaching_portfolio',
};

/** Documents written for one posting are kept per posting; the others once. */
const PER_JOB: AcademicDocKind[] = ['cover_letter', 'equivalency_statement', 'letter_of_interest'];
const GENERAL: AcademicDocKind[] = ['academic_cv', 'letter_of_interest', 'teaching_philosophy', 'research_statement', 'diversity_statement', 'references_list', 'teaching_portfolio'];

export interface DialogJob {
  id?: string;
  title: string;
  company: string;
  descriptionMarkdown?: string | null;
}

export const jobKeyOf = (job?: DialogJob | null) => (job ? job.id ?? `${job.company}|${job.title}` : '');
export const draftKey = (kind: AcademicDocKind, job?: DialogJob | null) => (job && PER_JOB.includes(kind) ? `${kind}:${jobKeyOf(job)}` : kind);
export const placeholdersOf = (markdown: string) => [...markdown.matchAll(/\[[^\]\n]{3,}\]/g)].map((m) => m[0]);

export type Drafts = Record<string, { markdown: string; updatedAt: string }>;
export function parseDrafts(json?: string | null): Drafts {
  try {
    const v = JSON.parse(json ?? '{}');
    return v && typeof v === 'object' ? (v as Drafts) : {};
  } catch {
    return {};
  }
}

/** The posting documents that have a saved draft with no prompt left. */
export function documentsReadyFor(drafts: Drafts, job?: DialogJob | null): AcademicDocumentKind[] {
  const ready: AcademicDocumentKind[] = [];
  for (const [postingKind, kind] of Object.entries(DOC_FOR_POSTING) as Array<[AcademicDocumentKind, AcademicDocKind]>) {
    const d = drafts[draftKey(kind, job)];
    if (d && placeholdersOf(d.markdown).length === 0) ready.push(postingKind);
  }
  return ready;
}

/**
 * Academic documents (ADR 0002, Phase 3): the documents a posting asks for (or the general
 * ones), written from the profile's facts with [prompts] where only the applicant can write,
 * edited here, saved on the device and exported as PDF. Nothing is sent anywhere.
 */
export const AcademicDocumentsDialog: React.FC<{ job?: DialogJob | null; onClose: () => void }> = ({ job, onClose }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: profile } = useProfile();
  const { data: settings } = useSettings();
  const drafts = useMemo(() => parseDrafts(settings?.['academic.documents']), [settings]);

  const asked = useMemo(() => (job ? readAcademicPosting(job.title, job.descriptionMarkdown ?? '', job.company).documents : []), [job]);
  const kinds = useMemo(() => {
    const fromAd = asked.map((d) => DOC_FOR_POSTING[d.kind]).filter(Boolean) as AcademicDocKind[];
    const base = job ? ['cover_letter', ...fromAd, 'academic_cv', 'teaching_philosophy', 'references_list'] : GENERAL;
    return [...new Set(base)] as AcademicDocKind[];
  }, [asked, job]);
  const uploads = asked.filter((d) => !DOC_FOR_POSTING[d.kind]);

  const [kind, setKind] = useState<AcademicDocKind>(kinds[0]);
  const [markdown, setMarkdown] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  const generate = async (k: AcademicDocKind) => {
    setBusy(true);
    setStatus(null);
    try {
      const doc = await academicCall<{ markdown: string }>('academic.documents.generate', {
        kind: k,
        profile: profile ?? {},
        academic: settings?.['academic.profile'] ?? null,
        job: job ? { title: job.title, company: job.company, description: job.descriptionMarkdown ?? '' } : null,
        foreignDegree: settings?.['pref.academic.foreignDegree'] === 'yes' ? true : settings?.['pref.academic.foreignDegree'] === 'no' ? false : null,
      });
      setMarkdown(doc.markdown);
    } catch (err) {
      setStatus({ tone: 'bad', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  // A saved draft opens as saved; otherwise a fresh one is written.
  useEffect(() => {
    const saved = drafts[draftKey(kind, job)];
    if (saved) setMarkdown(saved.markdown);
    else void generate(kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  const saveDraft = async () => {
    const next: Drafts = { ...drafts, [draftKey(kind, job)]: { markdown, updatedAt: new Date().toISOString() } };
    await commands.settingsSet('academic.documents', JSON.stringify(next));
    void queryClient.invalidateQueries({ queryKey: ['settings'] });
    setStatus({ tone: 'ok', text: t('academic.docs.saved') });
  };

  const exportPdf = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const title = t(`academic.docs.kind.${kind}`);
      const { html } = await academicCall<{ html: string }>('academic.documents.render', { markdown, title });
      const name = `${kind}${job ? `-${job.company}` : ''}`.replace(/[^\w.-]+/g, '-').slice(0, 80);
      const res = await commands.documentsExportPdf(html, `${name}.pdf`);
      if (res.status === 'error') throw new Error(res.error);
      await saveDraft();
      setStatus({ tone: 'ok', text: t('academic.docs.exported', { path: res.data }) });
    } catch (err) {
      setStatus({ tone: 'bad', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const prompts = placeholdersOf(markdown);

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={t('academic.docs.title')} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-5xl h-[85vh] rounded-2xl border border-border-strong bg-surface-2 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-text">{t('academic.docs.title')}</div>
            {job && (
              <div className="text-xs text-muted truncate" dir="ltr">
                {job.title} · {job.company}
              </div>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label={t('common.close')} className="p-1.5 rounded-full text-muted hover:text-text cursor-pointer">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 min-h-0 flex">
          <nav className="w-56 shrink-0 border-e border-border p-3 flex flex-col gap-1 overflow-y-auto" aria-label={t('academic.docs.title')}>
            {kinds.map((k) => {
              const saved = drafts[draftKey(k, job)];
              const done = saved && placeholdersOf(saved.markdown).length === 0;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  aria-current={k === kind}
                  className={`text-start text-sm px-3 py-2 rounded-lg flex items-center justify-between gap-2 cursor-pointer ${k === kind ? 'bg-accent/15 text-text' : 'text-text-2 hover:bg-surface-3'}`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t(`academic.docs.kind.${k}`)}</span>
                  </span>
                  {done ? <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" aria-label={t('academic.docs.ready')} /> : saved ? <span className="w-1.5 h-1.5 rounded-full bg-warning shrink-0" aria-hidden="true" /> : null}
                </button>
              );
            })}
            {uploads.length > 0 && (
              <div className="mt-3 pt-3 border-t border-border">
                <div className="text-[11px] text-muted mb-1">{t('academic.docs.uploadYourself')}</div>
                <ul className="flex flex-col gap-1">
                  {uploads.map((d) => (
                    <li key={d.kind} className="text-xs text-text-2">
                      • {t(`academic.doc.${d.kind}`)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </nav>
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-border flex-wrap">
              <div className={`text-xs inline-flex items-center gap-1.5 ${prompts.length ? 'text-warning' : 'text-success'}`}>
                {prompts.length ? <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" /> : <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                {prompts.length ? t('academic.docs.promptsLeft', { count: prompts.length }) : t('academic.docs.noPrompts')}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={() => void generate(kind)} disabled={busy}>
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>{t('academic.docs.regenerate')}</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void saveDraft()} disabled={busy || !markdown}>
                  <Save className="w-4 h-4" aria-hidden="true" />
                  <span>{t('academic.docs.save')}</span>
                </Button>
                <Button variant="primary" size="sm" onClick={() => void exportPdf()} disabled={busy || !markdown}>
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <FileDown className="w-4 h-4" aria-hidden="true" />}
                  <span>{t('academic.docs.exportPdf')}</span>
                </Button>
              </div>
            </div>
            <textarea
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              dir="ltr"
              spellCheck
              aria-label={t(`academic.docs.kind.${kind}`)}
              className="flex-1 min-h-0 w-full resize-none bg-surface p-4 font-mono text-[13px] leading-relaxed text-text focus:outline-none"
            />
            <div className="px-4 py-2 border-t border-border text-[11px] text-muted leading-relaxed">
              {status ? <span className={status.tone === 'ok' ? 'text-success' : 'text-danger'}>{status.text}</span> : t('academic.docs.hint')}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
