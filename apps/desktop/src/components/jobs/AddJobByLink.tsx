import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { Link2, Loader2, Plus, X } from 'lucide-react';
import { commands, type JobPostingDto } from '../../bindings.js';
import { Button } from '../ui/Button.js';

/** The engine's import failures, as the reason shown to the user. */
export function importErrorKey(message: string): string {
  const code = /IMPORT_(BAD_URL|BLOCKED|NOT_A_JOB|UNREACHABLE)/.exec(message)?.[1];
  return code ? `jobs.addByLink.error.${code.toLowerCase()}` : 'jobs.addByLink.error.unreachable';
}

/**
 * Add one job by pasting its link (a job seen elsewhere: an e-mail, a friend, a company site).
 * The job is read from the employer's board or page, saved and scored like any found job.
 */
export const AddJobByLink: React.FC<{ onAdded: (job: JobPostingDto) => void }> = ({ onAdded }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const submit = async (e?: React.FormEvent) => {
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

  return (
    <div className="relative">
      <Button variant="secondary" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Link2 className="w-4 h-4" aria-hidden="true" />
        <span className="whitespace-nowrap">{t('jobs.addByLink.button')}</span>
      </Button>
      <AnimatePresence>
        {open && (
          <motion.form
            onSubmit={submit}
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className="absolute end-0 top-full mt-2 z-30 w-[min(460px,calc(100vw-2rem))] rounded-2xl border border-border-strong bg-surface-2 shadow-2xl p-4 flex flex-col gap-3"
            role="dialog"
            aria-label={t('jobs.addByLink.title')}
            onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-text">{t('jobs.addByLink.title')}</div>
                <div className="text-xs text-text-2 mt-0.5">{t('jobs.addByLink.hint')}</div>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label={t('common.close')} className="p-1 rounded-full text-muted hover:text-text cursor-pointer">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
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
                className="flex-1 min-w-0 min-h-[38px] px-3 rounded-[var(--radius-md)] bg-surface border border-border text-sm text-text placeholder:text-muted focus:outline-none focus:border-accent"
              />
              <Button variant="primary" size="sm" type="submit" disabled={busy || !url.trim()}>
                {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
                <span>{busy ? t('jobs.addByLink.adding') : t('jobs.addByLink.add')}</span>
              </Button>
            </div>
            {error && (
              <p role="alert" className="text-xs text-danger">
                {t(error)}
              </p>
            )}
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
};
