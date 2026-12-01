import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, Send } from 'lucide-react';
import type { ReviewChecklistItem } from '@kaarjoo/shared';
import { commands, type AnswerFieldInputDto } from '../../bindings.js';
import { Button } from '../ui/Button.js';
import { formatNumber } from '../../utils/formatters.js';
import { formatUserFriendlyError } from '../../utils/errorMessages.js';

interface NeedsAnswersCardProps {
  appId: string;
  /** Checklist items that block submitting (empty required, failed, mismatched). */
  items: ReviewChecklistItem[];
  /** False when the form window is not open, so answers cannot be filled in right now. */
  canFill: boolean;
  onAnswered: (checklist: ReviewChecklistItem[]) => void;
}

type ChoiceItem = ReviewChecklistItem & { options: NonNullable<ReviewChecklistItem['options']> };

const hasChoices = (item: ReviewChecklistItem): item is ChoiceItem =>
  Array.isArray(item.options) && item.options.filter((o) => o.label.trim() && !/^select\b/i.test(o.label)).length > 0;
const isConsentLike = (item: ReviewChecklistItem) => item.canonicalField === 'consent' || (item.fieldType === 'checkbox' && !hasChoices(item));
const isFile = (item: ReviewChecklistItem) => item.fieldType === 'file';

/**
 * "Kaarjoo needs N answers": the questions the form still needs, answered right here with the
 * same choices the form offers. Answers are filled into the open form window and, if wanted,
 * remembered for later forms (consents never are).
 */
export const NeedsAnswersCard: React.FC<NeedsAnswersCardProps> = ({ appId, items, canFill, onAnswered }) => {
  const { t, i18n } = useTranslation();
  // Drafts from the local AI start in the box for the applicant to read and edit; nothing is
  // filled until they press Fill.
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.filter((i) => i.suggestion).map((i) => [i.id, i.suggestion as string]))
  );
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const answerable = useMemo(() => items.filter((i) => i.status !== 'mismatch' && !isFile(i)), [items]);
  const ready = answerable.filter((i) => (answers[i.id] ?? '').trim() !== '');
  const set = (id: string, value: string) => setAnswers((prev) => ({ ...prev, [id]: value }));

  const fill = async () => {
    if (ready.length === 0) return;
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const payload: AnswerFieldInputDto[] = ready.map((i) => ({
        fieldId: i.id,
        label: i.label,
        value: answers[i.id].trim(),
        canonicalField: i.canonicalField ?? null,
      }));
      const res = await commands.applicationsAnswerFields(appId, payload, remember);
      if (res.status === 'error') throw new Error(res.error);
      const failed: Record<string, string> = {};
      for (const r of res.data.results) if (!r.ok) failed[r.fieldId] = r.error ?? t('answers.notFilled');
      setFieldErrors(failed);
      onAnswered(res.data.reviewChecklist as unknown as ReviewChecklistItem[]);
    } catch (err) {
      setError(formatUserFriendlyError(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="rounded-[14px] border border-warning/40 bg-warning-weak p-4 flex flex-col gap-3"
      role="region"
      aria-label={t('answers.title', { n: formatNumber(items.length, i18n.language), count: items.length })}
    >
      <div className="flex flex-col gap-0.5">
        <div className="text-sm font-semibold text-warning flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t('answers.title', { n: formatNumber(items.length, i18n.language), count: items.length })}</span>
        </div>
        <p className="text-xs text-text-2">{canFill ? t('answers.subtitle') : t('answers.windowClosed')}</p>
      </div>

      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.id} className="text-xs bg-surface p-3 rounded-[var(--radius-sm)] border border-border flex flex-col gap-2">
            <div className="font-medium text-text leading-snug">{item.label}</div>
            {item.suggestion && <div className="text-accent-text">{t('answers.aiDraft')}</div>}
            {item.status === 'mismatch' || isFile(item) ? (
              <div className="text-muted">{isFile(item) ? t('answers.attachInWindow') : item.note}</div>
            ) : isConsentLike(item) ? (
              <label className="inline-flex items-center gap-2 cursor-pointer text-text-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--accent)]"
                  checked={answers[item.id] === 'Yes'}
                  disabled={!canFill || busy}
                  onChange={(e) => set(item.id, e.target.checked ? 'Yes' : '')}
                />
                <span>{t('answers.iConfirm')}</span>
              </label>
            ) : hasChoices(item) && item.options.length <= 4 && item.options.every((o) => o.label.length <= 60) ? (
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={item.label}>
                {item.options.map((o) => {
                  const on = answers[item.id] === o.label;
                  return (
                    <button
                      key={o.value + o.label}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={!canFill || busy}
                      onClick={() => set(item.id, on ? '' : o.label)}
                      className={`min-h-[32px] px-3 rounded-full border text-xs text-start cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                        on ? 'bg-accent-weak border-accent text-accent-text' : 'bg-surface border-border text-text-2 hover:border-border-strong'
                      }`}
                    >
                      {o.label}
                    </button>
                  );
                })}
              </div>
            ) : hasChoices(item) ? (
              <select
                value={answers[item.id] ?? ''}
                disabled={!canFill || busy}
                onChange={(e) => set(item.id, e.target.value)}
                aria-label={item.label}
                className="min-h-[34px] px-2 rounded-[var(--radius-sm)] bg-surface border border-border text-xs text-text"
              >
                <option value="">{t('answers.choose')}</option>
                {item.options
                  .filter((o) => o.label.trim() && !/^select\b/i.test(o.label))
                  .map((o) => (
                    <option key={o.value + o.label} value={o.label}>
                      {o.label}
                    </option>
                  ))}
              </select>
            ) : item.fieldType === 'textarea' ? (
              <textarea
                value={answers[item.id] ?? ''}
                disabled={!canFill || busy}
                onChange={(e) => set(item.id, e.target.value)}
                aria-label={item.label}
                rows={3}
                className="px-2 py-1.5 rounded-[var(--radius-sm)] bg-surface border border-border text-xs text-text"
              />
            ) : (
              <input
                type="text"
                value={answers[item.id] ?? ''}
                disabled={!canFill || busy}
                onChange={(e) => set(item.id, e.target.value)}
                aria-label={item.label}
                className="min-h-[34px] px-2 rounded-[var(--radius-sm)] bg-surface border border-border text-xs text-text"
              />
            )}
            {fieldErrors[item.id] && <div className="text-danger">{fieldErrors[item.id]}</div>}
          </li>
        ))}
      </ul>

      {answerable.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs text-text-2 cursor-pointer">
            <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>{t('answers.remember')}</span>
          </label>
          <Button variant="primary" size="sm" loading={busy} disabled={!canFill || ready.length === 0} onClick={() => void fill()}>
            {ready.length === answerable.length ? (
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{t('answers.fill', { n: formatNumber(ready.length, i18n.language), count: ready.length })}</span>
          </Button>
        </div>
      )}
      {error && <div className="text-xs text-danger">{error}</div>}
    </div>
  );
};
