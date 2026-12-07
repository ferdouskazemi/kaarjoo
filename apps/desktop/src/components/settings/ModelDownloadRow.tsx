import React from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Cpu, Download, Layers, Loader2, Pause, Play, RotateCcw, ShieldCheck } from 'lucide-react';
import type { ModelDownloadProgressDto, ModelStatusDto } from '../../bindings.js';
import { downloadPhase, formatBytes, formatEta, type DownloadPhase } from '../../stores/modelDownloadStore.js';
import { formatNumber } from '../../utils/formatters.js';
import { Button } from '../ui/Button.js';

export interface ModelDownloadRowProps {
  model: ModelStatusDto;
  progress?: ModelDownloadProgressDto;
  starting: boolean;
  recommended: boolean;
  /** This computer's memory in GB, when known: a model needing more is marked (2026-12-07). */
  computerRamGb?: number;
  /** The model fits the memory but would be slow: no usable GPU, and a smaller model exists. */
  slowHere?: boolean;
  /** Another model is downloading; only one runs at a time so each gets the full bandwidth. */
  otherBusy: boolean;
  onStart: () => void;
  onPause: () => void;
}

const BAR_COLORS: Partial<Record<DownloadPhase, string>> = {
  downloading: 'bg-accent',
  starting: 'bg-accent',
  verifying: 'bg-success',
  completed: 'bg-success',
  paused: 'bg-warning',
  error: 'bg-danger',
};

export const ModelDownloadRow: React.FC<ModelDownloadRowProps> = ({
  model,
  progress,
  starting,
  recommended,
  computerRamGb,
  slowHere = false,
  otherBusy,
  onStart,
  onPause,
}) => {
  const { t, i18n } = useTranslation();
  const phase = downloadPhase(progress, { installed: model.installed, starting, partialBytes: model.partialBytes });
  const total = progress?.totalBytes || model.sizeBytes;
  const done = progress?.downloadedBytes ?? model.partialBytes;
  const percent =
    phase === 'completed' ? 100 : progress ? progress.percent : Math.round((model.partialBytes / Math.max(1, model.sizeBytes)) * 1000) / 10;
  const showBar = phase !== 'idle' && phase !== 'completed';
  const Icon = model.role === 'embedding' ? Layers : Cpu;
  const lang = i18n.language;

  const detail = (() => {
    switch (phase) {
      case 'starting':
        return t('settings.download.connecting');
      case 'downloading': {
        const parts = [
          t('settings.download.ofTotal', { done: formatBytes(done, lang), total: formatBytes(total, lang) }),
          progress && progress.bytesPerSec > 0 ? t('settings.download.speed', { speed: formatBytes(progress.bytesPerSec, lang) }) : null,
          formatEta(progress?.etaSec, t),
          progress?.connections && progress.connections > 1
            ? t('settings.download.connections', { n: formatNumber(progress.connections, lang) })
            : null,
        ];
        return parts.filter(Boolean).join(' · ');
      }
      case 'verifying':
        return t('settings.download.verifying', { percent: formatNumber(Math.round(percent), lang) });
      case 'paused':
        return t('settings.download.pausedAt', {
          percent: formatNumber(Math.round(percent), lang),
          done: formatBytes(done, lang),
          total: formatBytes(total, lang),
        });
      case 'error':
        return progress?.error || t('settings.downloadFailed');
      default:
        return null;
    }
  })();

  return (
    <div className="rounded-xl border border-border bg-surface p-3.5 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span className="w-9 h-9 rounded-lg bg-surface-2 border border-border flex items-center justify-center shrink-0">
            <Icon className="w-4.5 h-4.5 text-accent-text" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-text flex items-center gap-2 flex-wrap">
              <span>{model.name}</span>
              {recommended && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-success-weak text-success">
                  {t('settings.download.recommended')}
                </span>
              )}
            </div>
            <div className="text-xs text-muted mt-0.5 flex items-center gap-2 flex-wrap">
              <span>{model.role === 'embedding' ? t('settings.download.roleEmbedding') : t('settings.download.roleInstruct')}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatBytes(model.sizeBytes, lang)}</span>
              <span aria-hidden="true">·</span>
              <span>{model.license}</span>
            </div>
            {computerRamGb !== undefined && (model.minRamGb ?? 0) > computerRamGb && (
              <div className="text-xs text-warning mt-1 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden="true" />
                <span>
                  {t('settings.download.needsMoreMemory', {
                    need: formatNumber(model.minRamGb ?? 0, lang),
                    have: formatNumber(computerRamGb, lang),
                  })}
                </span>
              </div>
            )}
            {slowHere && (
              <div className="text-xs text-warning mt-1 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden="true" />
                <span>{t('settings.download.slowWithoutGpu')}</span>
              </div>
            )}
          </div>
        </div>

        <div className="shrink-0">
          {phase === 'completed' ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success px-2 py-1">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              {t('settings.modelInstalled')}
            </span>
          ) : phase === 'downloading' || phase === 'starting' ? (
            <Button variant="secondary" size="sm" onClick={onPause} disabled={phase === 'starting'}>
              {phase === 'starting' ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Pause className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{t('settings.download.pause')}</span>
            </Button>
          ) : phase === 'verifying' ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-text-2 px-2 py-1">
              <ShieldCheck className="w-4 h-4 text-success" aria-hidden="true" />
              {t('settings.download.checking')}
            </span>
          ) : (
            <Button
              variant={phase === 'idle' ? 'primary' : 'secondary'}
              size="sm"
              onClick={onStart}
              disabled={otherBusy}
              disabledReason={otherBusy ? t('settings.download.oneAtATime') : undefined}
            >
              {phase === 'error' ? (
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              ) : phase === 'paused' ? (
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {phase === 'error'
                  ? t('settings.download.retry')
                  : phase === 'paused'
                  ? t('settings.download.resume')
                  : t('settings.downloadModel')}
              </span>
            </Button>
          )}
        </div>
      </div>

      {showBar && (
        <div className="flex flex-col gap-1.5">
          <div
            className="relative h-2 w-full rounded-full bg-surface-3 overflow-hidden"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(percent)}
            aria-label={t('settings.download.progressLabel', { name: model.name })}
          >
            <motion.div
              className={`absolute inset-y-0 start-0 rounded-full ${BAR_COLORS[phase] ?? 'bg-accent'}`}
              initial={false}
              animate={{ width: `${Math.max(phase === 'starting' ? 3 : 1, percent)}%` }}
              transition={{ type: 'spring', stiffness: 90, damping: 22 }}
            />
            {(phase === 'downloading' || phase === 'starting' || phase === 'verifying') && (
              <motion.div
                aria-hidden="true"
                className="absolute inset-y-0 w-1/4 bg-gradient-to-r from-transparent via-white/25 to-transparent"
                animate={{ left: ['-25%', '100%'] }}
                transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
              />
            )}
          </div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className={`flex items-center gap-1.5 min-w-0 ${phase === 'error' ? 'text-danger' : 'text-text-2'}`}>
              {phase === 'error' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
              <span className="truncate">{detail}</span>
            </span>
            <span className="tabular-nums font-medium text-text shrink-0">{formatNumber(Math.floor(percent), lang)}%</span>
          </div>
        </div>
      )}
    </div>
  );
};
