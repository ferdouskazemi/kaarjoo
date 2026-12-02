import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, ExternalLink, X } from 'lucide-react';

/** Fired by main.tsx when the system browser could not be opened for a link. */
export const LINK_OPEN_FAILED_EVENT = 'kaarjoo:link-open-failed';

/**
 * When a posting link cannot be opened in the browser, say so and offer the link to copy,
 * instead of the click silently doing nothing (owner, 2026-12-02: "View posting must work").
 */
export const LinkOpenNotice: React.FC = () => {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onFail = (e: Event) => {
      setCopied(false);
      setUrl((e as CustomEvent<{ url: string }>).detail?.url ?? null);
    };
    window.addEventListener(LINK_OPEN_FAILED_EVENT, onFail);
    return () => window.removeEventListener(LINK_OPEN_FAILED_EVENT, onFail);
  }, []);

  return (
    <AnimatePresence>
      {url && (
        <motion.div
          role="alert"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          className="fixed bottom-6 start-1/2 -translate-x-1/2 rtl:translate-x-1/2 z-[60] w-[min(560px,calc(100vw-2rem))] rounded-2xl border border-warning/40 bg-surface-2 shadow-2xl p-4 flex flex-col gap-3"
        >
          <div className="flex items-start gap-3">
            <ExternalLink className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-text">{t('links.openFailedTitle')}</div>
              <div className="text-xs text-text-2 mt-0.5">{t('links.openFailedDesc')}</div>
              <div className="mt-2 text-xs font-mono text-muted break-all line-clamp-2" dir="ltr">
                {url}
              </div>
            </div>
            <button type="button" onClick={() => setUrl(null)} aria-label={t('common.dismiss')} className="p-1 rounded-full text-muted hover:text-text cursor-pointer">
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(url)
                  .then(() => setCopied(true))
                  .catch(() => setCopied(false));
              }}
              className="min-h-[36px] px-3.5 rounded-full bg-accent text-white text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
            >
              {copied ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
              {copied ? t('common.copied') : t('links.copyLink')}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
