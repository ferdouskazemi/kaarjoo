import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { useQueryClient } from '@tanstack/react-query';
import { Briefcase, Building2, FileText, Info, Loader2, RefreshCw, Rocket, Search, UploadCloud, X } from 'lucide-react';
import { classifyApplyMethod, isBatchApplicable, type ApplyMethod, type AtsType } from '@kaarjoo/shared';
import type { DisplayJob } from '../components/jobs/JobCard.js';
import { JobDetailDrawer } from '../components/jobs/JobDetailDrawer.js';
import { CompanyBoardsModal } from '../components/jobs/CompanyBoardsModal.js';
import { CompanyAvatar } from '../components/jobs/CompanyAvatar.js';
import { ApplyMethodBadge } from '../components/jobs/ApplyMethodBadge.js';
import { useAppStore } from '../stores/appStore.js';
import { useProfileStore } from '../stores/profileStore.js';
import { useBatchStore } from '../stores/batchStore.js';
import { useProfile, useSavedJobs, useSettings } from '../queries/index.js';
import { commands, type SourceSearchStatusDto } from '../bindings.js';
import { formatNumber, formatRelativeTime } from '../utils/formatters.js';
import { formatUserFriendlyError } from '../utils/errorMessages.js';
import { GOOD_MATCH_SCORE, applicableJobIds, groupSameRole } from '../utils/jobSelection.js';
import { compareNewestFirst, isOldPosting, isPostedWithin, type PostedWithin } from '../utils/postingAge.js';
import { Badge } from '../components/ui/Badge.js';
import { Tabs } from '../components/ui/Tabs.js';
import { Button } from '../components/ui/Button.js';
import type { CompanyBoard } from '@kaarjoo/shared';

type ListTab = 'good' | 'all' | 'selected';
type MethodFilter = 'any' | ApplyMethod;

interface ListJob extends DisplayJob {
  method: ApplyMethod;
}

function scoreClasses(score?: number): string {
  if (typeof score !== 'number') return 'bg-surface-3 text-muted';
  if (score >= 80) return 'bg-success-weak text-success';
  if (score >= GOOD_MATCH_SCORE) return 'bg-warning-weak text-warning';
  return 'bg-surface-3 text-text-2';
}

export const JobsView: React.FC = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { setCurrentView, demoMode } = useAppStore();
  const { profile: demoProfile } = useProfileStore();
  const { data: dbProfile, isLoading: isProfileLoading } = useProfile();
  const profile = dbProfile ?? (demoMode ? demoProfile : null);
  const { data: settingsMap } = useSettings();
  const { data: savedJobs = [], isLoading: isJobsLoading, isError: isJobsError, refetch } = useSavedJobs();
  const batch = useBatchStore();

  const [tab, setTab] = useState<ListTab>('good');
  const [query, setQuery] = useState('');
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [methodFilter, setMethodFilter] = useState<MethodFilter>('any');
  // By the date the employer's board gives; postings without a date only show under "Any time".
  const [postedFilter, setPostedFilter] = useState<PostedWithin>('any');
  const [sortOrder, setSortOrder] = useState<'match' | 'newest'>('match');
  // Manual-only jobs stay visible (marked and not selectable) so the tab counts always match the list.
  const [fillableOnly, setFillableOnly] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [detailJob, setDetailJob] = useState<ListJob | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [failedSources, setFailedSources] = useState<SourceSearchStatusDto[]>([]);
  const [isBoardsModalOpen, setIsBoardsModalOpen] = useState(false);
  const [companyBoards, setCompanyBoards] = useState<CompanyBoard[]>([]);
  const autoSearched = useRef(false);

  const jobs: ListJob[] = useMemo(
    () =>
      savedJobs.map((j) => ({
        id: j.id,
        title: j.title,
        company: j.company,
        location: j.location ?? undefined,
        remoteType: (j.remoteType as DisplayJob['remoteType']) ?? 'remote',
        atsType: (j.atsType as AtsType) ?? 'generic',
        applyUrl: j.applyUrl,
        canonicalUrl: j.canonicalUrl,
        postedAt: j.postedAt ?? undefined,
        descriptionMarkdown: j.descriptionMarkdown,
        requirements: j.requirements,
        matchScore: typeof j.matchScore === 'number' ? Math.round(j.matchScore) : undefined,
        method: classifyApplyMethod({
          atsType: j.atsType,
          sourceId: j.sourceId,
          applyUrl: j.applyUrl,
        }),
      })),
    [savedJobs]
  );

  // Every filter except the tab, so each tab's count is exactly the number of rows it shows.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs.filter((j) => {
      if (remoteOnly && j.remoteType !== 'remote') return false;
      if (methodFilter !== 'any' && j.method !== methodFilter) return false;
      if (fillableOnly && !isBatchApplicable(j.method)) return false;
      if (!isPostedWithin(j.postedAt, postedFilter)) return false;
      if (q && !`${j.title} ${j.company} ${j.location ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [jobs, remoteOnly, methodFilter, fillableOnly, postedFilter, query]);

  const isGood = (j: ListJob) => (j.matchScore ?? 0) >= GOOD_MATCH_SCORE;
  // One row per company + role: the same job posted in several cities is applied to once.
  const groups = useMemo(() => {
    const grouped = groupSameRole(filtered);
    return sortOrder === 'newest' ? [...grouped].sort((a, b) => compareNewestFirst(a.lead.postedAt, b.lead.postedAt)) : grouped;
  }, [filtered, sortOrder]);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const goodCount = groups.filter((g) => isGood(g.lead)).length;
  const selectedCount = filtered.filter((j) => selected.has(j.id)).length;
  const filtersActive = remoteOnly || methodFilter !== 'any' || fillableOnly || postedFilter !== 'any' || query.trim() !== '';

  const visibleGroups = useMemo(
    () =>
      groups.filter((g) =>
        tab === 'good' ? isGood(g.lead) : tab === 'selected' ? [g.lead, ...g.others].some((j) => selected.has(j.id)) : true
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, tab, selected]
  );
  const visible = useMemo(() => visibleGroups.map((g) => g.lead), [visibleGroups]);

  const visibleApplicable = applicableJobIds(visible);
  const clearFilters = () => {
    setRemoteOnly(false);
    setMethodFilter('any');
    setFillableOnly(false);
    setPostedFilter('any');
    setQuery('');
  };
  const allVisibleSelected = visibleApplicable.length > 0 && visibleApplicable.every((id) => selected.has(id));
  const batchBusy = batch.phase === 'preparing' || batch.phase === 'filling';

  const runSearch = async () => {
    setIsSearching(true);
    setSearchError(null);
    try {
      const titles = profile?.targetTitles?.length ? profile.targetTitles : null;
      const skills = profile?.skills?.map((s) => s.name) ?? null;
      const res = await commands.jobsSearch({
        keywords: null,
        titles,
        skills,
        locations: null,
        remoteOnly: null,
        company: null,
        atsType: null,
        limit: 200,
      });
      if (res.status === 'error') throw new Error(res.error);
      setFailedSources(res.data.sources.filter((s) => s.status === 'failed'));
      if (res.data.sources.length > 0 && res.data.sources.every((s) => s.status === 'failed') && res.data.jobs.length === 0) {
        setSearchError(t('jobs.networkErrorDesc'));
      }
      await queryClient.invalidateQueries({ queryKey: ['jobs'] });
      await refetch();
    } catch (err) {
      setSearchError(formatUserFriendlyError(err, t));
    } finally {
      setIsSearching(false);
    }
  };

  // First visit after the résumé is in: look for jobs once so the list is never empty by default.
  useEffect(() => {
    if (!profile || isJobsLoading || autoSearched.current || savedJobs.length > 0 || demoMode) return;
    autoSearched.current = true;
    void runSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, isJobsLoading, savedJobs.length, demoMode]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAllVisible = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) visibleApplicable.forEach((id) => next.delete(id));
      else visibleApplicable.forEach((id) => next.add(id));
      return next;
    });

  const startBatch = async (ids: string[]) => {
    const chosen = jobs
      .filter((j) => ids.includes(j.id) && isBatchApplicable(j.method))
      .sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0))
      .map((j) => ({ id: j.id, title: j.title, company: j.company }));
    if (chosen.length === 0) return;
    setSelected(new Set());
    setDetailJob(null);
    await batch.start(chosen);
  };

  if (isProfileLoading && !profile) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <Loader2 className="w-6 h-6 text-accent animate-spin" aria-label={t('common.loading')} />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-lg mx-auto">
        <div className="w-16 h-16 rounded-2xl bg-accent-weak flex items-center justify-center mb-4">
          <FileText className="w-8 h-8 text-accent-text" aria-hidden="true" />
        </div>
        <h2 className="text-xl font-semibold text-text mb-2">{t('jobs.uploadResumeFirst')}</h2>
        <p className="text-sm text-text-2 mb-6 leading-relaxed">{t('jobs.uploadResumeDesc')}</p>
        <Button variant="primary" onClick={() => setCurrentView('profile')}>
          <UploadCloud className="w-4 h-4" aria-hidden="true" />
          <span>{t('jobs.goToProfile')}</span>
        </Button>
      </div>
    );
  }

  const n = (v: number) => formatNumber(v, i18n.language);

  return (
    <div className="flex-1 overflow-y-auto w-full">
      <div className="p-6 pb-32 flex flex-col gap-4 w-full">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-4 flex-wrap">
            <h1 className="text-2xl font-semibold text-text">{t('jobs.title')}</h1>
            <Tabs
              value={tab}
              onChange={setTab}
              ariaLabel={t('jobs.tabsLabel')}
              items={[
                {
                  id: 'good',
                  label: t('jobs.tabGoodMatches'),
                  count: goodCount,
                },
                { id: 'all', label: t('jobs.tabAll'), count: groups.length },
                {
                  id: 'selected',
                  label: t('jobs.tabSelected'),
                  count: selectedCount,
                },
              ]}
            />
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setIsBoardsModalOpen(true)}>
              <Building2 className="w-4 h-4" aria-hidden="true" />
              <span>{t('jobs.sources')}</span>
            </Button>
            <Button variant="primary" size="sm" loading={isSearching} onClick={() => void runSearch()}>
              <RefreshCw className={`w-3.5 h-3.5 ${isSearching ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{isSearching ? t('jobs.syncing') : t('jobs.findNewJobs')}</span>
            </Button>
          </div>
        </div>

        {/* Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('jobs.searchPlaceholder')}
              aria-label={t('jobs.searchPlaceholder')}
              className="w-full min-h-[40px] ps-9 pe-3 rounded-[var(--radius-md)] bg-surface border border-border text-sm text-text placeholder:text-muted focus:outline-none focus:border-accent"
            />
          </div>
          <button
            type="button"
            aria-pressed={remoteOnly}
            onClick={() => setRemoteOnly((v) => !v)}
            className={`min-h-[40px] px-3.5 rounded-full border text-sm cursor-pointer transition-colors ${
              remoteOnly ? 'bg-accent-weak border-accent text-accent-text' : 'bg-surface border-border text-text-2 hover:border-border-strong'
            }`}
          >
            {t('jobs.remoteOnly')}
          </button>
          <button
            type="button"
            aria-pressed={fillableOnly}
            onClick={() => setFillableOnly((v) => !v)}
            title={t('jobs.fillableOnlyHint')}
            className={`min-h-[40px] px-3.5 rounded-full border text-sm cursor-pointer transition-colors whitespace-nowrap ${
              fillableOnly ? 'bg-accent-weak border-accent text-accent-text' : 'bg-surface border-border text-text-2 hover:border-border-strong'
            }`}
          >
            {t('jobs.fillableOnly')}
          </button>
          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value as MethodFilter)}
            aria-label={t('jobs.applyMethodFilter')}
            className="min-h-[40px] px-3 rounded-full bg-surface border border-border text-sm text-text-2 cursor-pointer focus:outline-none focus:border-accent"
          >
            <option value="any">{t('jobs.methodAny')}</option>
            <option value="auto">{t('jobs.method.auto')}</option>
            <option value="best_effort">{t('jobs.method.best_effort')}</option>
            <option value="company_site">{t('jobs.method.company_site')}</option>
            <option value="manual">{t('jobs.method.manual')}</option>
          </select>
          <select
            value={postedFilter}
            onChange={(e) => setPostedFilter(e.target.value as PostedWithin)}
            aria-label={t('jobs.postedFilter')}
            title={t('jobs.postedFilterHint')}
            className="min-h-[40px] px-3 rounded-full bg-surface border border-border text-sm text-text-2 cursor-pointer focus:outline-none focus:border-accent"
          >
            <option value="any">{t('jobs.postedAny')}</option>
            <option value="7">{t('jobs.postedWithin7')}</option>
            <option value="30">{t('jobs.postedWithin30')}</option>
            <option value="90">{t('jobs.postedWithin90')}</option>
          </select>
          <select
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as 'match' | 'newest')}
            aria-label={t('jobs.sortLabel')}
            className="min-h-[40px] px-3 rounded-full bg-surface border border-border text-sm text-text-2 cursor-pointer focus:outline-none focus:border-accent"
          >
            <option value="match">{t('jobs.sortBestMatch')}</option>
            <option value="newest">{t('jobs.sortNewest')}</option>
          </select>
        </div>

        {/* List */}
        {isSearching && jobs.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-16 text-center flex flex-col items-center gap-3">
            <Loader2 className="w-10 h-10 text-accent animate-spin" aria-hidden="true" />
            <h3 className="text-base font-semibold text-text">{t('jobs.syncingTitle')}</h3>
            <p className="text-sm text-text-2 max-w-md">{t('jobs.syncingDesc')}</p>
          </div>
        ) : (searchError || isJobsError) && jobs.length === 0 ? (
          <div className="rounded-2xl border border-danger/30 bg-surface p-12 text-center flex flex-col items-center gap-3">
            <Briefcase className="w-10 h-10 text-danger" aria-hidden="true" />
            <h3 className="text-base font-semibold text-text">{t('jobs.networkErrorTitle')}</h3>
            <p className="text-sm text-text-2 max-w-sm">{searchError || t('jobs.networkErrorDesc')}</p>
            <Button variant="primary" size="sm" onClick={() => void runSearch()} loading={isSearching}>
              <span>{t('common.retry')}</span>
            </Button>
          </div>
        ) : visible.length === 0 && filtersActive && jobs.length > 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-12 text-center flex flex-col items-center gap-3">
            <Search className="w-10 h-10 text-muted" aria-hidden="true" />
            <h3 className="text-base font-semibold text-text">{t('jobs.noFilterMatches')}</h3>
            <p className="text-sm text-text-2 max-w-md">{t('jobs.noFilterMatchesDesc')}</p>
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              <span>{t('jobs.clearFilters')}</span>
            </Button>
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-12 text-center flex flex-col items-center gap-3">
            <Briefcase className="w-12 h-12 text-muted" aria-hidden="true" />
            <h3 className="text-base font-semibold text-text">
              {jobs.length === 0
                ? t('jobs.noMatchFor', {
                    role: profile?.targetTitles?.[0] || profile?.experiences?.[0]?.title || t('jobs.yourTargetRole'),
                    location: settingsMap?.['pref.locations'] || profile?.contact?.location || t('jobs.yourPreferredLocation'),
                  })
                : tab === 'good'
                  ? t('jobs.noGoodMatches')
                  : t('jobs.noJobsFound')}
            </h3>
            <p className="text-sm text-text-2 max-w-md">
              {jobs.length === 0 ? t('jobs.noJobsYetDesc') : tab === 'good' ? t('jobs.noGoodMatchesDesc') : t('jobs.noJobsFoundDesc')}
            </p>
            <div className="flex items-center gap-2">
              {tab === 'good' && jobs.length > 0 && (
                <Button variant="secondary" size="sm" onClick={() => setTab('all')}>
                  <span>{t('jobs.showAll')}</span>
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => setCurrentView('preferences')}>
                <span>{t('jobs.editPreferences')}</span>
              </Button>
            </div>
            {failedSources.length > 0 && (
              <p className="text-xs text-warning">
                {t('jobs.sourcesFailed', {
                  count: failedSources.length,
                  n: n(failedSources.length),
                })}
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {visibleApplicable.length === 0 && (
              <div role="status" className="rounded-xl border border-warning/30 bg-warning-weak/40 px-4 py-3 text-sm text-text flex items-start gap-2.5">
                <Info className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {t('jobs.noneFillable', {
                    count: visible.length,
                    n: n(visible.length),
                  })}
                </span>
              </div>
            )}
            <div className="rounded-2xl border border-border bg-surface overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-2.5 border-b border-border bg-surface-2/40 text-sm">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleAllVisible}
                  disabled={visibleApplicable.length === 0}
                  aria-label={t('jobs.selectAllVisible')}
                  className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
                />
                <span className="text-text-2">
                  {t('jobs.selectAllVisibleCount', {
                    count: visibleApplicable.length,
                    n: n(visibleApplicable.length),
                  })}
                </span>
                <span className="ms-auto text-xs text-muted">
                  {t('jobs.showingCount', {
                    count: visible.length,
                    n: n(visible.length),
                  })}
                </span>
              </div>
              <ul role="list">
                {visibleGroups.map((group, idx) => {
                  const groupKey = group.lead.id;
                  const expanded = expandedGroups.has(groupKey);
                  const rows = expanded ? [group.lead, ...group.others] : [group.lead];
                  return rows.map((job, rowIdx) => {
                    const applicable = isBatchApplicable(job.method);
                    const isSelected = selected.has(job.id);
                    const isLead = rowIdx === 0;
                    return (
                      <motion.li
                        key={job.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(idx, 12) * 0.02 }}
                        className={`group flex items-center gap-3 px-4 py-3 border-b border-border last:border-b-0 cursor-pointer transition-colors ${
                          isSelected ? 'bg-accent-weak/40' : 'hover:bg-surface-2/60'
                        } ${applicable ? '' : 'opacity-75'} ${isLead ? '' : 'ps-12 bg-surface-2/30'}`}
                        onClick={() => setDetailJob(job)}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={!applicable}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggle(job.id)}
                          aria-label={t('jobs.selectJob', {
                            title: job.title,
                            company: job.company,
                          })}
                          title={applicable ? undefined : t('jobs.manualOnlyHint')}
                          className="h-4 w-4 accent-[var(--accent)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                        />
                        {isLead && <CompanyAvatar name={job.company} />}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="text-sm font-semibold text-text truncate">{isLead ? job.title : job.location || t('jobs.worldwide')}</div>
                            {isLead && isOldPosting(job.postedAt) && (
                              <Badge tone="warn" className="shrink-0" title={t('jobs.oldPostingHint')}>
                                {t('jobs.oldPosting')}
                              </Badge>
                            )}
                          </div>
                          <div className="text-xs text-muted truncate">
                            {isLead
                              ? [
                                  job.company,
                                  job.location || t('jobs.worldwide'),
                                  job.postedAt ? t('jobs.postedAgo', { when: formatRelativeTime(job.postedAt, i18n.language) }) : t('jobs.noPostedDate'),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')
                              : job.title}
                          </div>
                          {isLead && group.others.length > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedGroups((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(groupKey)) next.delete(groupKey);
                                  else next.add(groupKey);
                                  return next;
                                });
                              }}
                              className="mt-0.5 text-xs text-accent-text hover:underline cursor-pointer"
                              aria-expanded={expanded}
                            >
                              {expanded
                                ? t('jobs.hideOtherLocations')
                                : t('jobs.otherLocations', { count: group.others.length, n: n(group.others.length) })}
                            </button>
                          )}
                        </div>
                        <ApplyMethodBadge method={job.method} />
                        <span
                          className={`shrink-0 min-w-[52px] text-center px-2 py-1 rounded-full text-xs font-semibold tabular-nums ${scoreClasses(job.matchScore)}`}
                          title={t('jobs.matchScore')}
                        >
                          {typeof job.matchScore === 'number' ? `${n(job.matchScore)}%` : '—'}
                        </span>
                      </motion.li>
                    );
                  });
                })}
              </ul>
            </div>
          </div>
        )}
      </div>

      {/* Sticky selection bar */}
      <AnimatePresence>
        {selected.size > 0 && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 26 }}
            className="fixed bottom-6 start-1/2 -translate-x-1/2 rtl:translate-x-1/2 z-40 flex items-center gap-3 ps-5 pe-2 py-2 rounded-full bg-surface-2 border border-border-strong shadow-2xl"
            role="region"
            aria-label={t('jobs.selectionBar')}
          >
            <span className="text-sm text-text whitespace-nowrap">
              {t('jobs.selectedCount', {
                count: selected.size,
                n: n(selected.size),
              })}
            </span>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="min-h-[36px] px-3 rounded-full text-sm text-text-2 hover:text-text hover:bg-surface-3 cursor-pointer inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              {t('jobs.clearSelection')}
            </button>
            <Button
              variant="primary"
              size="md"
              disabled={batchBusy}
              disabledReason={batchBusy ? t('jobs.batchAlreadyRunning') : undefined}
              onClick={() => void startBatch(Array.from(selected))}
              className="rounded-full"
            >
              <Rocket className="w-4 h-4" aria-hidden="true" />
              <span>
                {t('jobs.prepareAndApply', {
                  count: selected.size,
                  n: n(selected.size),
                })}
              </span>
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      <JobDetailDrawer
        job={detailJob}
        onClose={() => setDetailJob(null)}
        onApply={(job) => void startBatch([job.id])}
        applyMode={detailJob && !isBatchApplicable(detailJob.method) ? 'manual' : 'auto'}
        onFeedback={(jobId, feedback) => {
          void commands.matchingRecordFeedback(jobId, feedback);
        }}
      />

      <CompanyBoardsModal
        isOpen={isBoardsModalOpen}
        onClose={() => setIsBoardsModalOpen(false)}
        boards={companyBoards}
        onToggleBoard={(id) => setCompanyBoards((b) => b.map((x) => (x.id === id ? { ...x, active: !x.active } : x)))}
        onAddBoard={(nb) => setCompanyBoards((b) => [nb, ...b])}
        onDetectAts={async (url) => ({
          atsType: 'generic' as AtsType,
          boardSlug: 'custom',
          boardUrl: url,
          companyName: 'Custom',
        })}
      />
    </div>
  );
};
