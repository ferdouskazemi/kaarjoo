import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Check, Copy, RefreshCw, ScrollText } from 'lucide-react';
import { commands, type LogsSnapshotDto } from '../bindings.js';
import { Button } from '../components/ui/Button.js';
import { Input } from '../components/ui/Input.js';
import { SegmentedControl } from '../components/ui/SegmentedControl.js';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/EmptyState.js';
import { formatNumber } from '../utils/formatters.js';
import { formatUserFriendlyError } from '../utils/errorMessages.js';
import { classifyLogLine, filterLogLines, type LogLevelFilter } from '../utils/logLines.js';

const MAX_LINES = 500;
const AUTO_REFRESH_MS = 3000;

const LEVEL_CLASSES: Record<string, string> = {
  error: 'text-danger',
  warn: 'text-warning',
  info: 'text-text-2',
  debug: 'text-muted',
  other: 'text-text-2',
};

export const LogsView: React.FC = () => {
  const { t, i18n } = useTranslation();
  const [snapshot, setSnapshot] = useState<LogsSnapshotDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState<LogLevelFilter>('all');
  const [query, setQuery] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await commands.logsGetRecent(MAX_LINES);
      if (res.status === 'error') throw new Error(res.error);
      setSnapshot(res.data);
      setError(null);
    } catch (err) {
      setError(formatUserFriendlyError(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => void load(), AUTO_REFRESH_MS);
    return () => clearInterval(timer);
  }, [autoRefresh, load]);

  const visible = useMemo(
    () => filterLogLines(snapshot?.lines ?? [], level, query),
    [snapshot, level, query]
  );

  const copyVisible = async () => {
    try {
      await navigator.clipboard.writeText(visible.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      setError(formatUserFriendlyError(err, t));
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-4 w-full">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-text flex items-center gap-2">
            <ScrollText className="w-6 h-6 text-muted" aria-hidden="true" />
            {t('logs.title')}
          </h1>
          <p className="text-sm text-text-2 mt-1">{t('logs.subtitle')}</p>
          {snapshot?.filePath && (
            <p className="text-xs text-muted mt-1 font-mono truncate" dir="ltr" title={snapshot.filePath}>
              {snapshot.filePath}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <label className="flex items-center gap-2 text-sm text-text-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            {t('logs.autoRefresh')}
          </label>
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('logs.refresh')}</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void copyVisible()} disabled={visible.length === 0}>
            {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
            <span>{copied ? t('logs.copied') : t('logs.copy')}</span>
          </Button>
        </div>
      </div>

      {snapshot?.setupWarning && (
        <div className="p-3 rounded-[var(--radius-md)] bg-warning-weak border border-warning/30 flex items-start gap-2 text-sm text-text">
          <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <div className="font-medium">{t('logs.setupWarning')}</div>
            <pre className="text-xs text-text-2 mt-1 whitespace-pre-wrap font-mono" dir="ltr">
              {snapshot.setupWarning}
            </pre>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <SegmentedControl
          value={level}
          onChange={setLevel}
          ariaLabel={t('logs.levelFilter')}
          options={[
            { value: 'all', label: t('logs.levelAll') },
            { value: 'problems', label: t('logs.levelProblems') },
          ]}
        />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('logs.searchPlaceholder')}
          aria-label={t('logs.searchPlaceholder')}
          className="sm:max-w-xs"
        />
        <span className="text-xs text-muted sm:ms-auto">
          {t('logs.count', {
            count: visible.length,
            shown: formatNumber(visible.length, i18n.language),
            total: formatNumber(snapshot?.lines.length ?? 0, i18n.language),
          })}
        </span>
      </div>

      {loading ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-4 w-full" />
          ))}
        </div>
      ) : error ? (
        <ErrorState title={t('logs.errorTitle')} message={error} retryLabel={t('logs.refresh')} onRetry={() => void load()} />
      ) : (snapshot?.lines.length ?? 0) === 0 ? (
        <EmptyState
          icon={<ScrollText className="w-6 h-6" aria-hidden="true" />}
          title={t('logs.emptyTitle')}
          description={t('logs.emptyDescription')}
        />
      ) : visible.length === 0 ? (
        <EmptyState title={t('logs.noMatchesTitle')} description={t('logs.noMatchesDescription')} />
      ) : (
        <div
          className="rounded-[var(--radius-md)] border border-border bg-surface overflow-auto max-h-[70vh] p-3 font-mono text-xs leading-relaxed"
          dir="ltr"
          role="log"
          aria-live={autoRefresh ? 'polite' : 'off'}
        >
          {visible.map((line, idx) => (
            <div key={`${idx}-${line.slice(0, 32)}`} className={`whitespace-pre-wrap break-all ${LEVEL_CLASSES[classifyLogLine(line)]}`}>
              {line}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
