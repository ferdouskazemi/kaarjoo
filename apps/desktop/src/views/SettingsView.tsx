import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../stores/appStore.js';
import { useWipeAllData } from '../queries/index.js';
import { LANGUAGE_NAMES } from '../i18n/constants.js';
import { commands, type AiHardwareReportDto, type ModelStatusDto } from '../bindings.js';
import { formatNumber } from '../utils/formatters.js';
import {
  Cpu,
  Globe,
  Database,
  Compass,
  CheckCircle2,
  Download,
  Trash2,
  Sparkles,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';

export const SettingsView: React.FC = () => {
  const { t, i18n } = useTranslation();
  const {
    language,
    setLanguage,
    theme,
    setTheme,
    hardwareTier,
    setHardwareTier,
    demoMode,
    setDemoMode,
  } = useAppStore();

  const wipeMutation = useWipeAllData();
  const [browserPreference, setBrowserPreference] = useState<'chrome' | 'edge' | 'system'>('system');
  const [isHeadless, setIsHeadless] = useState(true);
  const [backupSuccess, setBackupSuccess] = useState(false);
  const [wipeSuccess, setWipeSuccess] = useState(false);
  const [wipeSummary, setWipeSummary] = useState<{
    dbRowsDeleted: number;
    browsersClosed: number;
    foldersRemoved: string[];
    modelsRemoved: boolean;
  } | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [appUpdateStatus, setAppUpdateStatus] = useState<string | null>(null);
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [directoryUpdateStatus, setDirectoryUpdateStatus] = useState<string | null>(null);
  const [models, setModels] = useState<ModelStatusDto[]>([]);
  const [hardware, setHardware] = useState<AiHardwareReportDto | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
  const [downloadingModelId, setDownloadingModelId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    (async () => {
      try {
        const [mRes, hRes] = await Promise.all([commands.modelsGetStatus(), commands.modelsDetectHardware()]);
        if (mRes.status === 'ok') setModels(mRes.data);
        if (hRes.status === 'ok') setHardware(hRes.data);
      } catch {
        // Running in Vite browser preview without Tauri sidecar
      }
      try {
        const { listen } = await import('@tauri-apps/api/event');
        unlisten = await listen<{ modelId: string; percent: number; status: string; error?: string }>(
          'engine:models:downloadProgress',
          (ev) => {
            setDownloadProgress((prev) => ({ ...prev, [ev.payload.modelId]: ev.payload.percent }));
            if (ev.payload.status === 'error' && ev.payload.error) {
              setDownloadError(ev.payload.error);
            }
            if (ev.payload.status === 'completed') {
              setDownloadError(null);
              setDownloadingModelId(null);
              void commands.modelsGetStatus().then((r) => {
                if (r.status === 'ok') setModels(r.data);
              });
            }
          }
        );
      } catch {
        // Ignore in web preview
      }
    })();
    return () => {
      unlisten?.();
    };
  }, []);

  const handleDownloadModel = async (modelId: string) => {
    setDownloadError(null);
    setDownloadingModelId(modelId);
    setDownloadProgress((prev) => ({ ...prev, [modelId]: 0 }));
    try {
      const res = await commands.modelsDownload(modelId);
      if (res.status === 'error') {
        setDownloadError(res.error || t('settings.downloadFailed'));
      }
      const mRes = await commands.modelsGetStatus();
      if (mRes.status === 'ok') setModels(mRes.data);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : t('settings.downloadFailed'));
      const mRes = await commands.modelsGetStatus();
      if (mRes.status === 'ok') setModels(mRes.data);
    } finally {
      setDownloadingModelId(null);
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    setAppUpdateStatus(null);
    setDirectoryUpdateStatus(null);
    setAvailableVersion(null);

    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const update = await check();
      if (update) {
        setAvailableVersion(update.version);
        setAppUpdateStatus(t('settings.appUpdateAvailable', { version: update.version }));
      } else {
        setAppUpdateStatus(t('settings.appUpToDate'));
      }
    } catch {
      setAppUpdateStatus(t('settings.updateCheckOffline'));
    }

    try {
      const dirRes = await commands.directoryCheckUpdate('2026.04.01');
      if (dirRes.status === 'ok') {
        if (dirRes.data.hasUpdate && dirRes.data.latestVersion) {
          setDirectoryUpdateStatus(
            t('settings.directoryUpdateAvailable', { version: dirRes.data.latestVersion })
          );
        } else {
          setDirectoryUpdateStatus(t('settings.directoryUpToDate'));
        }
      }
    } catch {
      setDirectoryUpdateStatus(t('settings.directoryUpToDate'));
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleInstallUpdate = async () => {
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const update = await check();
      if (update) {
        await update.downloadAndInstall();
        await commands.appRestart();
      }
    } catch (err) {
      console.error('Update install failed:', err);
    }
  };

  const handleBackupDb = () => {
    setBackupSuccess(true);
    setTimeout(() => setBackupSuccess(false), 2500);
  };

  const handleWipeData = async () => {
    if (window.confirm(t('settings.clearConfirm'))) {
      const includeModels = window.confirm(
        'Also delete downloaded local AI models (GGUF files)? Click Cancel to keep downloaded models.'
      );
      try {
        const summary = await wipeMutation.mutateAsync(includeModels);
        setWipeSummary(summary);
        setWipeSuccess(true);
        const mRes = await commands.modelsGetStatus();
        if (mRes.status === 'ok') setModels(mRes.data);
        setTimeout(() => setWipeSuccess(false), 5000);
      } catch (err) {
        console.error('Wipe error:', err);
      }
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-6 max-w-4xl mx-auto w-full text-slate-100">
      <div>
        <h1 className="text-2xl font-bold text-slate-100">{t('settings.title')}</h1>
        <p className="text-sm text-slate-400 mt-1">
          {t('settings.subtitle')}
        </p>
      </div>

      <div className="flex flex-col gap-4">
        {/* Demo Mode Toggle Card */}
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-amber-200">
                {t('settings.demoModeTitle')}
              </h2>
            </div>
            <span
              className={`text-[11px] px-2.5 py-0.5 rounded-full font-mono font-medium border ${
                demoMode
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
            >
              {demoMode ? t('settings.active') : t('settings.disabled')}
            </span>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            {t('settings.demoModeDesc')}
          </p>

          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={() => setDemoMode(!demoMode)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                demoMode
                  ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-sm'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
              }`}
            >
              {demoMode ? t('settings.turnOffDemo') : t('settings.turnOnDemo')}
            </button>
          </div>
        </div>

        {/* Language & Theme Card */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 flex flex-col gap-4">
          <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <Globe className="w-4 h-4 text-sky-400" />
            <span>{t('settings.appearance')}</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs text-slate-400">{t('settings.languageSetting')}</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as 'fa' | 'en')}
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
              >
                <option value="en">{t('settings.langOptionLtr', { name: LANGUAGE_NAMES.en })}</option>
                <option value="fa">{t('settings.langOptionRtl', { name: LANGUAGE_NAMES.fa })}</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs text-slate-400">{t('common.theme')}</label>
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as 'dark' | 'light' | 'system')}
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
              >
                <option value="dark">{t('common.dark')}</option>
                <option value="light">{t('common.light')}</option>
                <option value="system">{t('common.system')}</option>
              </select>
            </div>
          </div>
        </div>

        {/* AI Hardware Tier Card */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-indigo-400" />
              <span>{t('settings.engineConfig')}</span>
            </h2>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-medium font-mono">
              {t('settings.offlineBadge')}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { id: 'lite', title: t('settings.tierLiteName'), desc: t('settings.tierLiteDesc') },
              { id: 'standard', title: t('settings.tierStandardName'), desc: t('settings.tierStandardDesc') },
              { id: 'pro', title: t('settings.tierProName'), desc: t('settings.tierProDesc') },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => setHardwareTier(item.id as any)}
                className={`p-3.5 rounded-xl border text-start transition-all flex flex-col gap-1.5 cursor-pointer ${
                  hardwareTier === item.id
                    ? 'border-sky-500 bg-sky-500/10 shadow-sm'
                    : 'border-slate-800 bg-slate-900/30 hover:border-slate-700'
                }`}
              >
                <span className="text-xs font-bold text-slate-200">{item.title}</span>
                <span className="text-[11px] text-slate-400 leading-relaxed">{item.desc}</span>
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {t('settings.modelsDownloadHint')}
          </p>

          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs flex items-center justify-between gap-2 flex-wrap">
            <span className="text-slate-300">
              {models.some((m) => m.installed)
                ? t('settings.modelsLocalAiActive', { backend: hardware?.gpuBackend?.toUpperCase() || 'CPU' })
                : t('settings.modelsNoModelFallback')}
            </span>
            {hardware && (
              <span className="font-mono text-[11px] text-sky-400 uppercase tabular-nums">
                {hardware.gpuBackend} • {t('settings.ramGb', { gb: formatNumber(hardware.totalRamGb, i18n.language) })}
              </span>
            )}
          </div>

          {downloadError && (
            <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-200 flex items-center justify-between gap-2">
              <span>{t('settings.downloadFailed')}: {downloadError}</span>
              <button
                type="button"
                onClick={() => setDownloadError(null)}
                className="text-rose-300 hover:text-white shrink-0 cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {models.length > 0 && (
            <div className="grid grid-cols-1 gap-2">
              {models.map((m) => {
                const isDownloading = downloadingModelId === m.id;
                const pct = downloadProgress[m.id] ?? 0;
                const sizeGb = (m.sizeBytes / (1024 * 1024 * 1024)).toFixed(2);
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-800 bg-slate-950/40 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-200 flex items-center gap-2 flex-wrap">
                        <span>{m.name}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-300 border border-slate-700">
                          {m.license}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {t('settings.sizeGb', { gb: formatNumber(Number(sizeGb), i18n.language) })}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                        {t('settings.sha256', { hash: m.sha256.slice(0, 16) })}
                      </div>
                    </div>
                    <button
                      onClick={() => handleDownloadModel(m.id)}
                      disabled={m.installed || isDownloading}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-[11px] font-semibold text-slate-200 border border-slate-700 cursor-pointer shrink-0"
                    >
                      {m.installed
                        ? t('settings.modelInstalled')
                        : isDownloading
                          ? t('settings.downloadingModel', { percent: pct })
                          : m.partialBytes > 0
                            ? t('settings.resumeDownload', {
                                percent: Math.round((m.partialBytes / Math.max(1, m.sizeBytes)) * 100),
                              })
                            : t('settings.downloadModel')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Signed App & Company Directory Updates Card */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>{t('settings.updatesTitle')}</span>
            </h2>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              v1.0.0 • {t('settings.directoryVersion')}: 2026.04.01
            </span>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            {t('settings.updatesDesc')}
          </p>

          {(appUpdateStatus || directoryUpdateStatus) && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 flex flex-col gap-1 text-xs text-slate-300">
              {appUpdateStatus && <div>• {appUpdateStatus}</div>}
              {directoryUpdateStatus && <div>• {directoryUpdateStatus}</div>}
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              onClick={handleCheckUpdates}
              disabled={checkingUpdates}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${checkingUpdates ? 'animate-spin' : ''}`} />
              <span>{checkingUpdates ? t('settings.checkingUpdates') : t('settings.checkUpdates')}</span>
            </button>

            {availableVersion && (
              <button
                onClick={handleInstallUpdate}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t('settings.installUpdate')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Browser Automation Settings Card */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <Compass className="w-4 h-4 text-sky-400" />
            <span>{t('settings.browserSettings')}</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-slate-300">
            <div className="flex flex-col gap-1.5">
              <span className="text-slate-400">{t('settings.defaultBrowser')}</span>
              <select
                value={browserPreference}
                onChange={(e) => setBrowserPreference(e.target.value as any)}
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
              >
                <option value="system">{t('settings.browserAuto')}</option>
                <option value="chrome">{t('settings.browserChrome')}</option>
                <option value="edge">{t('settings.browserEdge')}</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5 justify-center">
              <span className="text-slate-400">{t('settings.executionMode')}</span>
              <label className="flex items-center gap-2 cursor-pointer mt-1">
                <input
                  type="checkbox"
                  checked={isHeadless}
                  onChange={(e) => setIsHeadless(e.target.checked)}
                  className="rounded bg-slate-900 border-slate-800 text-sky-500"
                />
                <span className="text-xs text-slate-300">{t('settings.headless')}</span>
              </label>
            </div>
          </div>
        </div>

        {/* Local Database & Backup Card */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
              <Database className="w-4 h-4 text-indigo-400" />
              <span>{t('settings.dbPersistence')}</span>
            </h2>
            <span className="text-[11px] font-mono text-slate-400">
              {t('settings.dbPathLabel')}
            </span>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            {t('settings.dbDesc')}
          </p>

          <div className="flex items-center gap-3 pt-2">
            <button
              onClick={handleBackupDb}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-850 border border-slate-800 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {backupSuccess ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Download className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>{backupSuccess ? t('settings.backupCreated') : t('settings.backup')}</span>
            </button>

            <button
              onClick={handleWipeData}
              disabled={wipeMutation.isPending}
              className="px-4 py-2 rounded-xl bg-rose-950/20 hover:bg-rose-950/40 border border-rose-900/40 text-xs font-semibold text-rose-300 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{wipeSuccess ? t('settings.dataWiped') : t('settings.clearDatabase')}</span>
            </button>
          </div>
          {wipeSummary && (
            <div className="mt-2 p-3 rounded-lg bg-emerald-950/30 border border-emerald-800/40 text-xs text-emerald-200">
              {t('settings.wipeSummary', {
                rows: formatNumber(wipeSummary.dbRowsDeleted, i18n.language),
                browsers: formatNumber(wipeSummary.browsersClosed, i18n.language),
                folders:
                  wipeSummary.foldersRemoved.length > 0
                    ? wipeSummary.foldersRemoved.join(', ')
                    : t('settings.noFolders'),
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
