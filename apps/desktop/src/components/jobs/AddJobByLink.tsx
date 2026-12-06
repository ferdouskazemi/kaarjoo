import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { ClipboardPaste, Link2, Loader2, Plus, X } from 'lucide-react';
import { guessPastedJob, PASTED_JOB_MIN_CHARS, type PastedJobGuess } from '@kaarjoo/shared';
import { commands, type JobPostingDto } from '../../bindings.js';
import { Button } from '../ui/Button.js';

/** The engine's import failures, as the reason shown to the user. */
export function importErrorKey(message: string): string {
  const code = /IMPORT_(BAD_URL|BLOCKED|NOT_A_JOB|UNREACHABLE)/.exec(message)?.[1];
  return code ? `jobs.addByLink.error.${code.toLowerCase()}` : 'jobs.addByLink.error.unreachable';
}

/** A pasted job's failure: too little text, a bad link, or another error. */
export function pasteErrorKey(message: string): string {
  if (/IMPORT_NOT_A_JOB/.test(message)) return 'jobs.addByLink.tooShort';
  if (/IMPORT_BAD_URL/.test(message)) return 'jobs.addByLink.error.bad_url';
  return 'jobs.addByLink.error.paste';
}

type Mode = 'link' | 'paste';

const FIELD =
  'w-full min-w-0 min-h-[36px] px-3 rounded-[var(--radius-md)] bg-surface border border-border text-sm text-text placeholder:text-muted focus:outline-none focus:border-accent';

/**
 * Add one job the search did not find: by its link (read from the employer's own board or page),
 * or by pasting its text (owner, 2026-12-06), for postings the app may not read, such as
 * LinkedIn's. Either way the job is saved and scored like any found job.
 */
export const AddJobByLink: React.FC<{ onAdded: (job: JobPostingDto) => void }> = ({ onAdded }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('link');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  // The paste form.
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [company, setCompany] = useState('');
  const [place, setPlace] = useState('');
  const [link, setLink] = useState('');
  const lastGuess = useRef<PastedJobGuess>({});
  const [guessed, setGuessed] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (mode === 'link') inputRef.current?.focus();
    else textRef.current?.focus();
  }, [open, mode]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  /** New text fills title, company and place, unless the person already changed them. */
  const onText = (value: string) => {
    setText(value);
    const g = guessPastedJob(value);
    const prev = lastGuess.current;
    let filled = false;
    if (g.title && (!title || title === prev.title)) {
      setTitle(g.title);
      filled = true;
    }
    if (g.company && (!company || company === prev.company)) {
      setCompany(g.company);
      filled = true;
    }
    if (g.location && (!place || place === prev.location)) {
      setPlace(g.location);
      filled = true;
    }
    lastGuess.current = g;
    if (filled) setGuessed(true);
  };

  const resetPaste = () => {
    setText('');
    setTitle('');
    setCompany('');
    setPlace('');
    setLink('');
    setGuessed(false);
    lastGuess.current = {};
  };

  const submitLink = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await commands.jobsImportUrl(url.trim());
      if (res.status === 'error') throw new Error(res.error);
      onAdded(res.data);
      setUrl('');
      setOpen(false);
    } catch (err) {
      setError(importErrorKey(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  const textLongEnough = text.trim().length >= PASTED_JOB_MIN_CHARS;
  const canPaste = textLongEnough && title.trim() !== '' && company.trim() !== '' && !busy;

  const submitPaste = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canPaste) return;
    setBusy(true);
    setError(null);
    try {
      const res = await commands.jobsImportText({
        text,
        title: title.trim(),
        company: company.trim(),
        location: place.trim() || null,
        url: link.trim() || null,
      });
      if (res.status === 'error') throw new Error(res.error);
      onAdded(res.data);
      resetPaste();
      setOpen(false);
    } catch (err) {
      setError(pasteErrorKey(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  const tab = (id: Mode, label: string, Icon: typeof Link2) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === id}
      onClick={() => switchMode(id)}
      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium cursor-pointer transition-colors ${
        mode === id ? 'bg-surface text-text shadow-sm' : 'text-text-2 hover:text-text'
      }`}
    >
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
      {label}
    </button>
  );

  return (
    <div className="relative">
      <Button variant="secondary" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Plus className="w-4 h-4" aria-hidden="true" />
        <span className="whitespace-nowrap">{t('jobs.addByLink.button')}</span>
      </Button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className={`absolute end-0 top-full mt-2 z-30 ${mode === 'paste' ? 'w-[min(580px,calc(100vw-2rem))]' : 'w-[min(460px,calc(100vw-2rem))]'} rounded-2xl border border-border-strong bg-surface-2 shadow-2xl p-4 flex flex-col gap-3`}
            role="dialog"
            aria-label={mode === 'paste' ? t('jobs.addByLink.pasteTitle') : t('jobs.addByLink.title')}
            onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
          >
            <div className="flex items-center gap-2">
              <div role="tablist" className="flex-1 flex items-center gap-1 rounded-[var(--radius-md)] bg-surface-3 p-1">
                {tab('link', t('jobs.addByLink.tabLink'), Link2)}
                {tab('paste', t('jobs.addByLink.tabPaste'), ClipboardPaste)}
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label={t('common.close')} className="p-1 rounded-full text-muted hover:text-text cursor-pointer">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {mode === 'link' ? (
              <form onSubmit={submitLink} className="flex flex-col gap-3">
                <div>
                  <div className="text-sm font-semibold text-text">{t('jobs.addByLink.title')}</div>
                  <div className="text-xs text-text-2 mt-0.5">{t('jobs.addByLink.hint')}</div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={inputRef}
                    type="url"
                    dir="ltr"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://jobs.lever.co/company/…"
                    aria-label={t('jobs.addByLink.title')}
                    className={`flex-1 ${FIELD} min-h-[38px]`}
                  />
                  <Button variant="primary" size="sm" type="submit" disabled={busy || !url.trim()}>
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
                    <span>{busy ? t('jobs.addByLink.adding') : t('jobs.addByLink.add')}</span>
                  </Button>
                </div>
                {error && (
                  <div role="alert" className="flex flex-col gap-2">
                    <p className="text-xs text-danger">{t(error)}</p>
                    {/* A site that keeps apps out (LinkedIn, Indeed): the job can still be pasted. */}
                    {error === 'jobs.addByLink.error.blocked' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="self-start"
                        onClick={() => {
                          setLink(url.trim());
                          setUrl('');
                          switchMode('paste');
                        }}
                      >
                        <ClipboardPaste className="w-4 h-4" aria-hidden="true" />
                        <span>{t('jobs.addByLink.pasteInstead')}</span>
                      </Button>
                    )}
                  </div>
                )}
              </form>
            ) : (
              <form onSubmit={submitPaste} className="flex flex-col gap-2.5">
                <div>
                  <div className="text-sm font-semibold text-text">{t('jobs.addByLink.pasteTitle')}</div>
                  <div className="text-xs text-text-2 mt-0.5">{t('jobs.addByLink.pasteHint')}</div>
                </div>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium text-text-2">{t('jobs.addByLink.textLabel')}</span>
                  <textarea
                    ref={textRef}
                    dir="auto"
                    rows={7}
                    value={text}
                    onChange={(e) => onText(e.target.value)}
                    placeholder={t('jobs.addByLink.textPlaceholder')}
                    className={`${FIELD} py-2 resize-y leading-relaxed`}
                  />
                </label>
                {text.trim() !== '' && !textLongEnough && <p className="text-[11px] text-warning">{t('jobs.addByLink.tooShort')}</p>}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-text-2">{t('jobs.addByLink.titleLabel')}</span>
                    <input dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} className={FIELD} />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-text-2">{t('jobs.addByLink.companyLabel')}</span>
                    <input dir="auto" value={company} onChange={(e) => setCompany(e.target.value)} className={FIELD} />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-text-2">{t('jobs.addByLink.locationLabel')}</span>
                    <input dir="auto" value={place} onChange={(e) => setPlace(e.target.value)} className={FIELD} />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-text-2">{t('jobs.addByLink.linkLabel')}</span>
                    <input type="url" dir="ltr" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.linkedin.com/jobs/view/…" className={FIELD} />
                  </label>
                </div>
                <p className="text-[11px] text-muted">
                  {guessed ? `${t('jobs.addByLink.guessed')} ` : ''}
                  {t('jobs.addByLink.linkHint')}
                </p>
                <div className="flex items-center justify-end gap-2">
                  <Button variant="primary" size="sm" type="submit" disabled={!canPaste}>
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
                    <span>{busy ? t('jobs.addByLink.adding') : t('jobs.addByLink.addPasted')}</span>
                  </Button>
                </div>
                {error && (
                  <p role="alert" className="text-xs text-danger">
                    {t(error)}
                  </p>
                )}
              </form>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
