import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Globe2,
  Info,
  Loader2,
  MapPin,
  RefreshCw,
  Rocket,
  Search,
  Sparkles,
  UploadCloud,
  X,
  GraduationCap,
} from 'lucide-react';
import { checkJobConditions, classifyApplyMethod, distanceFromHome, institutionTag, isBatchApplicable, readAcademicPosting, type ApplyMethod, type AtsType, type CollegeDirectory, type HomePlace, type InstitutionTag, type JobCondition } from '@kaarjoo/shared';
import { InstitutionTag as InstitutionTagBadge } from '../components/academic/InstitutionTag.js';
import { useCollegeDirectory, useHomePlace } from '../utils/academic.js';
import type { DisplayJob } from '../components/jobs/JobCard.js';
import { JobDetailDrawer } from '../components/jobs/JobDetailDrawer.js';
import { academicFactsFromSettings } from '../components/jobs/AcademicPanel.js';
import { CompanyBoardsModal } from '../components/jobs/CompanyBoardsModal.js';
import { CompanyAvatar } from '../components/jobs/CompanyAvatar.js';
import { ApplyMethodBadge } from '../components/jobs/ApplyMethodBadge.js';
import { MatchScore } from '../components/jobs/MatchScore.js';
import { AddJobByLink } from '../components/jobs/AddJobByLink.js';
import { candidateFactsFrom, conditionLabel } from '../components/jobs/JobConditions.js';
import { useAppStore } from '../stores/appStore.js';
import { useProfileStore } from '../stores/profileStore.js';
import { useBatchStore } from '../stores/batchStore.js';
import { logoKey, useLogoStore } from '../stores/logoStore.js';
import { usePipelineStore } from '../stores/pipelineStore.js';
import { ArrivingJobs } from '../components/jobs/ArrivingJobs.js';
import { desiredTitlesOf, effectiveCareerTrack } from '../utils/careerTrack.js';
import { linkedinJobSearchUrl } from '../utils/linkedin.js';
import { ensureSearchScanListening, useSearchScanStore } from '../stores/searchScanStore.js';
import { SearchScanPanel } from '../components/pipeline/SearchScanPanel.js';
import { CollegeJobPagesDialog } from '../components/academic/CollegeJobPagesDialog.js';
import { useProfile, useSavedJobs, useSettings } from '../queries/index.js';
import { commands, type JobPostingDto, type SourceSearchStatusDto } from '../bindings.js';
import { formatNumber, formatRelativeTime } from '../utils/formatters.js';
import { formatUserFriendlyError } from '../utils/errorMessages.js';
import { GOOD_MATCH_SCORE, applicableJobIds, groupSameRole } from '../utils/jobSelection.js';
import { compareNewestFirst, isOldPosting, isPostedWithin, type PostedWithin } from '../utils/postingAge.js';
import { isNewJob, newJobsCutoff } from '../utils/jobFreshness.js';
import { Badge } from '../components/ui/Badge.js';
import { Tabs } from '../components/ui/Tabs.js';
import { Button } from '../components/ui/Button.js';
import type { CompanyBoard } from '@kaarjoo/shared';

type ListTab = 'good' | 'all' | 'selected';
type MethodFilter = 'any' | ApplyMethod;

interface ListJob extends DisplayJob {
  method: ApplyMethod;
  /** Found for the first time by the latest search. */
  isNew: boolean;
  companyLogoUrl?: string;
  /** The ad's conditions judged against the profile. */
  conditions: JobCondition[];
  /** A college or university teaching role (ADR 0002): pool, part-time and online at a glance. */
  academic?: AcademicListInfo;
}

interface AcademicListInfo {
  pool: boolean;
  partTime: boolean;
  online: boolean;
  inPerson: boolean;
  evening: boolean;
  weekend: boolean;
  hasPay: boolean;
  /** The kind of institution, always shown (owner, 2026-12-03). */
  tag: InstitutionTag;
  /** Straight-line miles and drive minutes from home, when home and the college are known (Phase 5B). */
  distance?: { miles: number; minutes: number };
}

type DistanceFilter = 'any' | '10' | '25' | '50' | '100';

type AcademicFilter = 'any' | 'academic' | 'pool' | 'adjunct' | 'online' | 'in_person' | 'evening' | 'weekend' | 'pay';

/** What the list shows of an academic posting, read by the shared academic rules. */
function academicListInfo(j: JobPostingDto, directory?: CollegeDirectory, home?: (HomePlace & { speedMph: number }) | null): AcademicListInfo | undefined {
  const posting = readAcademicPosting(j.title, j.descriptionMarkdown || '', j.company);
  if (!posting.role.isAcademic) return undefined;
  const college = directory ? directory.forJob({ company: j.company, location: j.location, urls: [j.applyUrl, j.canonicalUrl] }) : undefined;
  // Without the college itself, the posting's city places it.
  const place = college ?? (directory ? directory.placeOf(j.location) : null);
  return {
    tag: institutionTag(j.company, college),
    distance: place && home ? distanceFromHome(home, place, home.speedMph) : undefined,
    pool: posting.role.isPool,
    partTime: posting.role.partTime,
    online: posting.modality === 'online' || posting.modality === 'hybrid' || posting.role.appointments.includes('online'),
    // Phase 10: in person (or not stated as online), evening and weekend classes, pay stated.
    inPerson: posting.modality !== 'online',
    evening: posting.schedule.includes('evening'),
    weekend: posting.schedule.includes('weekend'),
    hasPay: !!posting.pay,
  };
}

interface SearchSummary {
  /** Jobs this search added to the list. */
  newCount: number;
  /** Of those, the good matches. */
  goodCount: number;
  /** The list was empty before: this was the first search. */
  first: boolean;
}

/** Rows rendered at first; more appear while scrolling (lists reach several hundred jobs). */
const PAGE_SIZE = 60;

const chipClass = (on: boolean) =>
  `min-h-[36px] px-3 rounded-full border text-sm cursor-pointer transition-colors whitespace-nowrap inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${
    on ? 'bg-accent-weak border-accent text-accent-text' : 'bg-surface border-border text-text-2 hover:border-border-strong'
  }`;

const selectClass =
  'min-h-[36px] px-3 rounded-full bg-surface border border-border text-sm text-text-2 cursor-pointer focus:outline-none focus:border-accent';

export const JobsView: React.FC = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { setCurrentView, demoMode } = useAppStore();
  const { profile: demoProfile } = useProfileStore();
  const { data: dbProfile, isLoading: isProfileLoading } = useProfile();
  const profile = dbProfile ?? (demoMode ? demoProfile : null);
  const { data: settingsMap } = useSettings();
  // The academic track ("academic" or "both"): the job pages of every US college are a click away.
  // With no track chosen it follows the desired titles, like the search (2026-12-05).
  const academicTrack = effectiveCareerTrack(settingsMap, profile?.targetTitles ?? []).track !== 'industry';
  const [jobPagesOpen, setJobPagesOpen] = useState(false);
  // LinkedIn's job search in the person's browser with their titles and place (the app never
  // reads LinkedIn; a job found there is added by pasting its text).
  const linkedinUrl = linkedinJobSearchUrl({
    titles: desiredTitlesOf(settingsMap).length ? desiredTitlesOf(settingsMap) : (profile?.targetTitles ?? []),
    location: settingsMap?.['pref.locations'] || profile?.contact?.location,
    remote: (settingsMap?.['pref.remote'] ?? '').replace(/"/g, '') === 'remote',
  });
  const { data: savedJobs = [], isLoading: isJobsLoading, isError: isJobsError, refetch } = useSavedJobs();
  const batch = useBatchStore();
  const logos = useLogoStore((s) => s.logos);
  const requestLogos = useLogoStore((s) => s.request);
  const pipelineStatus = usePipelineStore((st) => st.status);
  // A search started from the profile ("Find jobs") shows its jobs arriving here.
  const pipelineSearching = pipelineStatus === 'discovering';
  const [isSearching, setIsSearching] = useState(false);
  const searchingNow = isSearching || pipelineSearching;
  // The search store follows every search; this page starts and ends it with its own state.
  const scanArrivals = useSearchScanStore((s) => s.arrivals);
  useEffect(() => {
    ensureSearchScanListening();
    const st = useSearchScanStore.getState();
    if (searchingNow && !st.running) st.begin();
    if (!searchingNow && st.running) st.finish();
  }, [searchingNow]);
  // Jobs a source returned that are not in the saved list yet (one list: they arrive at its top).
  const arriving = useMemo(() => {
    if (!searchingNow || scanArrivals.length === 0) return [];
    const ids = new Set(savedJobs.map((j) => j.id));
    const urls = new Set(savedJobs.map((j) => j.canonicalUrl));
    return scanArrivals.filter((a) => !ids.has(a.id) && !(a.canonicalUrl && urls.has(a.canonicalUrl)));
  }, [searchingNow, scanArrivals, savedJobs]);

  const [tab, setTab] = useState<ListTab>('good');
  const [query, setQuery] = useState('');
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [newOnly, setNewOnly] = useState(false);
  const [methodFilter, setMethodFilter] = useState<MethodFilter>('any');
  // By the date the employer's board gives; postings without a date only show under "Any time".
  const [postedFilter, setPostedFilter] = useState<PostedWithin>('any');
  // Newest posting first (owner, 2026-12-02: "sort the best matches by the most recent posting
  // time"); the match score breaks ties. "Best match" stays one click away.
  const [sortOrder, setSortOrder] = useState<'match' | 'newest'>('newest');
  const [distanceFilter, setDistanceFilter] = useState<DistanceFilter>('any');
  const { data: collegeDirectory } = useCollegeDirectory();
  const homePlace = useHomePlace();
  // Manual-only jobs stay visible (marked and not selectable) so the tab counts always match the list.
  const [fillableOnly, setFillableOnly] = useState(false);
  const [academicFilter, setAcademicFilter] = useState<AcademicFilter>('any');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [detailJob, setDetailJob] = useState<ListJob | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchSummary, setSearchSummary] = useState<SearchSummary | null>(null);
  const [failedSources, setFailedSources] = useState<SourceSearchStatusDto[]>([]);
  // Sites that were too slow to finish (2026-12-05: one returned no jobs and was shown as fine).
  const [slowSources, setSlowSources] = useState<SourceSearchStatusDto[]>([]);
  const [isBoardsModalOpen, setIsBoardsModalOpen] = useState(false);
  const [companyBoards, setCompanyBoards] = useState<CompanyBoard[]>([]);
  const [renderLimit, setRenderLimit] = useState(PAGE_SIZE);
  const autoSearched = useRef(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const candidate = useMemo(() => candidateFactsFrom(profile as never, settingsMap?.['pref.answers']), [profile, settingsMap]);
  const academicFacts = useMemo(() => academicFactsFromSettings(settingsMap), [settingsMap]);
  const toListJob = (j: JobPostingDto, cutoff: number | null): ListJob => ({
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
      isNew: isNewJob(j.firstSeen, cutoff),
      companyLogoUrl: j.companyLogoUrl ?? undefined,
      conditions: checkJobConditions(j.descriptionMarkdown || '', candidate),
      academic: academicListInfo(j, collegeDirectory, homePlace),
  });
  const jobs: ListJob[] = useMemo(() => {
    const cutoff = newJobsCutoff(savedJobs.map((j) => j.firstSeen));
    return savedJobs.map((j) => toListJob(j, cutoff));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedJobs, candidate, collegeDirectory, homePlace]);

  // Every filter except the tab, so each tab's count is exactly the number of rows it shows.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs.filter((j) => {
      if (remoteOnly && j.remoteType !== 'remote') return false;
      if (newOnly && !j.isNew) return false;
      if (methodFilter !== 'any' && j.method !== methodFilter) return false;
      if (fillableOnly && !isBatchApplicable(j.method)) return false;
      if (!isPostedWithin(j.postedAt, postedFilter)) return false;
      if (academicFilter !== 'any') {
        const a = j.academic;
        if (!a) return false;
        if (academicFilter === 'pool' && !a.pool) return false;
        if (academicFilter === 'adjunct' && !a.partTime) return false;
        if (academicFilter === 'online' && !a.online) return false;
        if (academicFilter === 'in_person' && !a.inPerson) return false;
        if (academicFilter === 'evening' && !a.evening) return false;
        if (academicFilter === 'weekend' && !a.weekend) return false;
        if (academicFilter === 'pay' && !a.hasPay) return false;
      }
      // Within a distance of home: online teaching has no commute; unknown distances are left out.
      if (distanceFilter !== 'any') {
        const a = j.academic;
        if (!a || (!a.online && !(a.distance && a.distance.miles <= Number(distanceFilter)))) return false;
      }
      if (q && !`${j.title} ${j.company} ${j.location ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [jobs, remoteOnly, newOnly, methodFilter, fillableOnly, postedFilter, academicFilter, distanceFilter, query]);
  const hasAcademicJobs = useMemo(() => jobs.some((j) => j.academic), [jobs]);

  const isGood = (j: ListJob) => (j.matchScore ?? 0) >= GOOD_MATCH_SCORE;
  // One row per company + role: the same job posted in several cities is applied to once.
  const groups = useMemo(() => {
    const grouped = groupSameRole(filtered);
    return sortOrder === 'newest'
      ? [...grouped].sort((a, b) => compareNewestFirst(a.lead.postedAt, b.lead.postedAt) || (b.lead.matchScore ?? 0) - (a.lead.matchScore ?? 0))
      : grouped;
  }, [filtered, sortOrder]);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const goodCount = groups.filter((g) => isGood(g.lead)).length;
  const selectedCount = filtered.filter((j) => selected.has(j.id)).length;
  const filtersActive =
    remoteOnly || newOnly || methodFilter !== 'any' || fillableOnly || postedFilter !== 'any' || academicFilter !== 'any' || query.trim() !== '';

  // Counts on the quick filters and the header, over the whole list (not the current filters).
  const stats = useMemo(() => {
    const leads = groupSameRole(jobs).map((g) => g.lead);
    return {
      roles: leads.length,
      companies: new Set(jobs.map((j) => j.company.trim().toLowerCase())).size,
      remote: leads.filter((j) => j.remoteType === 'remote').length,
      fresh: leads.filter((j) => j.isNew).length,
      fillable: leads.filter((j) => isBatchApplicable(j.method)).length,
    };
  }, [jobs]);

  const visibleGroups = useMemo(
    () =>
      groups.filter((g) =>
        tab === 'good' ? isGood(g.lead) : tab === 'selected' ? [g.lead, ...g.others].some((j) => selected.has(j.id)) : true
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, tab, selected]
  );
  const visible = useMemo(() => visibleGroups.map((g) => g.lead), [visibleGroups]);
  const renderedGroups = visibleGroups.slice(0, renderLimit);
  const hiddenCount = visibleGroups.length - renderedGroups.length;

  // Start again from the top of the list whenever what it shows changes.
  useEffect(() => {
    setRenderLimit(PAGE_SIZE);
  }, [tab, query, remoteOnly, newOnly, methodFilter, fillableOnly, postedFilter, academicFilter, sortOrder]);

  // Load more rows before the end of the list scrolls into view.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || hiddenCount <= 0 || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setRenderLimit((l) => l + PAGE_SIZE);
    }, { rootMargin: '800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hiddenCount]);

  // Logos for the companies on screen (and the extra cities of expanded rows).
  const logoTargetsKey = renderedGroups.map((g) => g.lead.id).join('|');
  useEffect(() => {
    requestLogos(renderedGroups.map((g) => g.lead));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logoTargetsKey]);

  const visibleApplicable = applicableJobIds(visible);
  const clearFilters = () => {
    setRemoteOnly(false);
    setNewOnly(false);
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
    setSearchSummary(null);
    const before = new Set(savedJobs.map((j) => j.id));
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
        limit: 300,
      });
      if (res.status === 'error') throw new Error(res.error);
      setFailedSources(res.data.sources.filter((s) => s.status === 'failed' && !s.timedOut));
      setSlowSources(res.data.sources.filter((s) => s.timedOut));
      if (res.data.sources.length > 0 && res.data.sources.every((s) => s.status === 'failed') && res.data.jobs.length === 0) {
        setSearchError(t('jobs.networkErrorDesc'));
      }
      await queryClient.invalidateQueries({ queryKey: ['jobs'] });
      const after = (await refetch()).data ?? [];
      const added = after.filter((j) => !before.has(j.id));
      setSearchSummary({
        newCount: added.length,
        goodCount: added.filter((j) => (j.matchScore ?? 0) >= GOOD_MATCH_SCORE).length,
        first: before.size === 0,
      });
    } catch (err) {
      setSearchError(formatUserFriendlyError(err, t));
    } finally {
      setIsSearching(false);
    }
  };

  // First visit after the résumé is in: look for jobs once so the list is never empty by default.
  useEffect(() => {
    if (!profile || isJobsLoading || autoSearched.current || savedJobs.length > 0 || demoMode) return;
    // The search started from the profile is already running: never a second one.
    if (usePipelineStore.getState().isRunning) return;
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

  // Keyboard: arrows move between rows, Enter opens the job, Space selects it.
  const onRowKeyDown = (e: React.KeyboardEvent<HTMLLIElement>, job: ListJob, applicable: boolean) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      setDetailJob(job);
    } else if (e.key === ' ') {
      e.preventDefault();
      if (applicable) toggle(job.id);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const sibling = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling;
      (sibling as HTMLElement | null)?.focus();
    }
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
  // "CSU Careers was slow and did not finish …": the slow sites by name, three at most.
  const slowNote =
    slowSources.length > 0
      ? t('jobs.slowSources', {
          count: slowSources.length,
          n: n(slowSources.length),
          // "A, B and C" in the UI language.
          names:
            new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(slowSources.slice(0, 3).map((s) => s.name ?? s.id)) +
            (slowSources.length > 3 ? '…' : ''),
        })
      : null;

  return (
    <div className="flex-1 overflow-y-auto w-full">
      <div className="p-6 pb-32 flex flex-col gap-4 w-full">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex flex-col">
              <h1 className="text-2xl font-semibold text-text">{t('jobs.title')}</h1>
              {jobs.length > 0 && (
                <p className="text-xs text-muted mt-0.5">
                  {t('jobs.listSummary', { roles: n(stats.roles), companies: n(stats.companies) })}
                </p>
              )}
            </div>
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
          <div className="flex items-center gap-2 flex-wrap justify-end">
            <AddJobByLink
              onAdded={(job) => {
                void queryClient.invalidateQueries({ queryKey: ['jobs'] });
                setDetailJob(toListJob(job, null));
              }}
            />
            {linkedinUrl && (
              <a
                href={linkedinUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={t('jobs.linkedin.hint')}
                className="inline-flex items-center justify-center transition-colors cursor-pointer select-none bg-surface-2 text-text hover:bg-surface-3 border border-border min-h-[40px] px-3 py-1.5 text-xs gap-1.5 rounded-[var(--radius-sm)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Search className="w-4 h-4" aria-hidden="true" />
                <span className="whitespace-nowrap">{t('jobs.linkedin.button')}</span>
              </a>
            )}
            <Button variant="secondary" size="sm" onClick={() => setIsBoardsModalOpen(true)}>
              <Building2 className="w-4 h-4" aria-hidden="true" />
              <span>{t('jobs.sources')}</span>
            </Button>
            {academicTrack && (
              <Button variant="secondary" size="sm" onClick={() => setJobPagesOpen(true)}>
                <GraduationCap className="w-4 h-4" aria-hidden="true" />
                <span>{t('academic.jobPages.button')}</span>
              </Button>
            )}
            <Button variant="primary" size="sm" loading={isSearching} onClick={() => void runSearch()}>
              <RefreshCw className={`w-3.5 h-3.5 ${isSearching ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{isSearching ? t('jobs.syncing') : t('jobs.findNewJobs')}</span>
            </Button>
          </div>
        </div>

        {/* Toolbar: search, quick filters with counts, then the finer filters */}
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col md:flex-row md:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('jobs.searchPlaceholder')}
                aria-label={t('jobs.searchPlaceholder')}
                className="w-full min-h-[40px] ps-9 pe-9 rounded-[var(--radius-md)] bg-surface border border-border text-sm text-text placeholder:text-muted focus:outline-none focus:border-accent"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={t('common.clear')}
                  className="absolute end-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-muted hover:text-text cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <select value={methodFilter} onChange={(e) => setMethodFilter(e.target.value as MethodFilter)} aria-label={t('jobs.applyMethodFilter')} className={selectClass}>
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
                className={selectClass}
              >
                <option value="any">{t('jobs.postedAny')}</option>
                <option value="7">{t('jobs.postedWithin7')}</option>
                <option value="30">{t('jobs.postedWithin30')}</option>
                <option value="90">{t('jobs.postedWithin90')}</option>
              </select>
              {(hasAcademicJobs || academicFilter !== 'any') && (
                <select value={academicFilter} onChange={(e) => setAcademicFilter(e.target.value as AcademicFilter)} aria-label={t('academic.filter.label')} className={selectClass}>
                  <option value="any">{t('academic.filter.all')}</option>
                  <option value="academic">{t('academic.filter.academic')}</option>
                  <option value="pool">{t('academic.filter.pool')}</option>
                  <option value="adjunct">{t('academic.filter.adjunct')}</option>
                  <option value="online">{t('academic.filter.online')}</option>
                  <option value="in_person">{t('academic.filter.inPerson')}</option>
                  <option value="evening">{t('academic.filter.evening')}</option>
                  <option value="weekend">{t('academic.filter.weekend')}</option>
                  <option value="pay">{t('academic.filter.pay')}</option>
                </select>
              )}
              {homePlace && (hasAcademicJobs || distanceFilter !== 'any') && (
                <select value={distanceFilter} onChange={(e) => setDistanceFilter(e.target.value as DistanceFilter)} aria-label={t('academic.home.filterLabel')} className={selectClass}>
                  <option value="any">{t('academic.home.anyDistance')}</option>
                  {(['10', '25', '50', '100'] as const).map((m) => (
                    <option key={m} value={m}>
                      {t('academic.home.within', { miles: formatNumber(Number(m), i18n.language) })}
                    </option>
                  ))}
                </select>
              )}
              <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value as 'match' | 'newest')} aria-label={t('jobs.sortLabel')} className={selectClass}>
                <option value="match">{t('jobs.sortBestMatch')}</option>
                <option value="newest">{t('jobs.sortNewest')}</option>
              </select>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap" role="group" aria-label={t('jobs.quickFilters')}>
            <button type="button" aria-pressed={newOnly} onClick={() => setNewOnly((v) => !v)} disabled={stats.fresh === 0 && !newOnly} title={t('jobs.newOnlyHint')} className={chipClass(newOnly)}>
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              {t('jobs.newOnly')}
              <span className="text-xs tabular-nums opacity-70">{n(stats.fresh)}</span>
            </button>
            <button type="button" aria-pressed={remoteOnly} onClick={() => setRemoteOnly((v) => !v)} className={chipClass(remoteOnly)}>
              <Globe2 className="w-3.5 h-3.5" aria-hidden="true" />
              {t('jobs.remoteOnly')}
              <span className="text-xs tabular-nums opacity-70">{n(stats.remote)}</span>
            </button>
            <button type="button" aria-pressed={fillableOnly} onClick={() => setFillableOnly((v) => !v)} title={t('jobs.fillableOnlyHint')} className={chipClass(fillableOnly)}>
              <Rocket className="w-3.5 h-3.5" aria-hidden="true" />
              {t('jobs.fillableOnly')}
              <span className="text-xs tabular-nums opacity-70">{n(stats.fillable)}</span>
            </button>
            {filtersActive && (
              <button type="button" onClick={clearFilters} className="min-h-[36px] px-2 text-sm text-accent-text hover:underline cursor-pointer">
                {t('jobs.clearFilters')}
              </button>
            )}
          </div>
        </div>

        {/* What the last search did, or that one is running: the sources it asks and the
            employers they return, on a globe of the colleges in the list (owner, 2026-12-05). */}
        {/* One bar, always on top (owner, 2026-12-05): tall while searching, thin after it,
            with what the last search added inside it. */}
        <SearchScanPanel searching={searchingNow} goodMatches={goodCount}>
        {searchSummary && !isSearching && (
          <div role="status" className="flex items-center gap-3 text-sm text-text">
            <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
            <span className="flex-1 min-w-0">
              {searchSummary.newCount === 0
                ? t('jobs.foundNothingNew')
                : searchSummary.first
                  ? t('jobs.foundFirst', { count: searchSummary.newCount, n: n(searchSummary.newCount), good: n(searchSummary.goodCount) })
                  : t('jobs.foundNew', { count: searchSummary.newCount, n: n(searchSummary.newCount), good: n(searchSummary.goodCount) })}
              {failedSources.length > 0 && <span className="text-xs text-warning ms-2">{t('jobs.sourcesFailed', { count: failedSources.length, n: n(failedSources.length) })}</span>}
              {slowNote && <span className="block text-xs text-warning mt-0.5">{slowNote}</span>}
            </span>
            {searchSummary.newCount > 0 && !searchSummary.first && stats.fresh > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setNewOnly(true);
                  setTab('all');
                }}
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('jobs.showNewOnly')}</span>
              </Button>
            )}
            <button type="button" onClick={() => setSearchSummary(null)} aria-label={t('common.dismiss')} className="p-1 rounded-full text-muted hover:text-text cursor-pointer">
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
        </SearchScanPanel>

        {/* List: one list; while a search runs, the jobs it finds arrive at its top. */}
        {searchingNow && jobs.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface overflow-hidden" role="status" aria-label={t('jobs.syncingTitle')}>
            <div className="px-5 py-4 border-b border-border flex items-center gap-3">
              <Loader2 className="w-5 h-5 text-accent animate-spin" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold text-text">{t('jobs.syncingTitle')}</h3>
                <p className="text-xs text-text-2">{t('jobs.searchingHint')}</p>
              </div>
            </div>
            <ArrivingJobs jobs={arriving} />
            {arriving.length === 0 && Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3.5 border-b border-border last:border-b-0 animate-pulse" aria-hidden="true">
                <div className="w-4 h-4 rounded bg-surface-3" />
                <div className="w-10 h-10 rounded-xl bg-surface-3" />
                <div className="flex-1 flex flex-col gap-2">
                  <div className="h-3.5 rounded bg-surface-3" style={{ width: `${55 - (i % 3) * 10}%` }} />
                  <div className="h-3 rounded bg-surface-2" style={{ width: `${40 - (i % 2) * 8}%` }} />
                </div>
                <div className="w-11 h-11 rounded-full bg-surface-3" />
              </div>
            ))}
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
              {tab === 'good' && jobs.length > 0 && <ShowAllJobsButton hint={searchingNow} onClick={() => setTab('all')} />}
              <Button variant="secondary" size="sm" onClick={() => setCurrentView('preferences')}>
                <span>{t('jobs.editPreferences')}</span>
              </Button>
            </div>
            {tab === 'good' && jobs.length > 0 && searchingNow && <p className="text-xs text-accent-text max-w-sm">{t('jobs.showAllHint')}</p>}
            {failedSources.length > 0 && (
              <p className="text-xs text-warning">
                {t('jobs.sourcesFailed', {
                  count: failedSources.length,
                  n: n(failedSources.length),
                })}
              </p>
            )}
            {slowNote && <p className="text-xs text-warning">{slowNote}</p>}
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
              <div className="sticky top-0 z-10 flex items-center gap-3 px-4 py-2.5 border-b border-border bg-surface/95 backdrop-blur text-sm">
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
                <span className="ms-auto text-xs text-muted hidden md:inline">{t('jobs.keyboardHint')}</span>
                <span className="text-xs text-muted">
                  {t('jobs.showingCount', {
                    count: visible.length,
                    n: n(visible.length),
                  })}
                </span>
              </div>
              {searchingNow && <ArrivingJobs jobs={arriving} />}
              <ul role="list">
                {renderedGroups.map((group, idx) => {
                  const groupKey = group.lead.id;
                  const expanded = expandedGroups.has(groupKey);
                  const rows = expanded ? [group.lead, ...group.others] : [group.lead];
                  return rows.map((job, rowIdx) => {
                    const applicable = isBatchApplicable(job.method);
                    const isSelected = selected.has(job.id);
                    const isLead = rowIdx === 0;
                    const location = job.location || t('jobs.worldwide');
                    const showRemoteChip = job.remoteType !== 'on-site' && !/remote/i.test(location);
                    const postingUrl = job.canonicalUrl || job.applyUrl;
                    return (
                      <motion.li
                        key={job.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(idx, 12) * 0.02 }}
                        tabIndex={0}
                        aria-label={`${job.title}, ${job.company}`}
                        className={`group relative flex items-center gap-3 px-4 py-3 border-b border-border last:border-b-0 cursor-pointer transition-colors outline-none focus-visible:bg-surface-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
                          isSelected ? 'bg-accent-weak/40' : 'hover:bg-surface-2/60'
                        } ${isLead ? '' : 'ps-[4.25rem] bg-surface-2/30'}`}
                        onClick={(e) => {
                          // Links, buttons and the checkbox do their own thing.
                          if ((e.target as Element).closest('a, button, input')) return;
                          setDetailJob(job);
                        }}
                        onKeyDown={(e) => onRowKeyDown(e, job, applicable)}
                      >
                        {job.isNew && isLead && <span className="absolute inset-y-2 start-0 w-0.5 rounded-full bg-accent" aria-hidden="true" />}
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
                          className="h-4 w-4 shrink-0 accent-[var(--accent)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                        />
                        {isLead && <CompanyAvatar name={job.company} logo={logos[logoKey(job.company)]} />}
                        <div className={`min-w-0 flex-1 ${applicable ? '' : 'opacity-80'}`}>
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="text-[15px] leading-snug font-semibold text-text truncate">{isLead ? job.title : location}</div>
                            {isLead && job.isNew && (
                              <Badge tone="info" className="shrink-0" title={t('jobs.newHint')}>
                                {t('jobs.newBadge')}
                              </Badge>
                            )}
                            {isLead && job.academic && (
                              <Badge tone="ok" className="shrink-0 gap-1">
                                <GraduationCap className="w-3 h-3" aria-hidden="true" />
                                {job.academic.pool ? t('academic.badge.pool') : t('academic.badge.academic')}
                              </Badge>
                            )}
                            {isLead && job.academic?.distance && (
                              <Badge tone="neutral" className="shrink-0" title={t('academic.home.distanceHint')}>
                                {t('academic.home.distance', { miles: formatNumber(Math.round(job.academic.distance.miles), i18n.language), minutes: formatNumber(job.academic.distance.minutes, i18n.language) })}
                              </Badge>
                            )}
                            {isLead &&
                              job.conditions
                                .filter((c) => c.status === 'unmet')
                                .slice(0, 2)
                                .map((c, ci) => (
                                  <Badge key={ci} tone="bad" className="shrink-0" title={c.evidence}>
                                    {conditionLabel(c, t, i18n.language)}
                                  </Badge>
                                ))}
                            {isLead && isOldPosting(job.postedAt) && (
                              <Badge tone="warn" className="shrink-0" title={t('jobs.oldPostingHint')}>
                                {t('jobs.oldPosting')}
                              </Badge>
                            )}
                          </div>
                          {isLead ? (
                            <div className="mt-1 flex items-center gap-x-3 gap-y-0.5 flex-wrap text-xs text-muted min-w-0">
                              {job.academic && <InstitutionTagBadge tag={job.academic.tag} />}
                              <span className="inline-flex items-center gap-1 min-w-0 max-w-[16rem] font-medium text-text-2">
                                <Building2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span className="truncate">{job.company}</span>
                              </span>
                              <span className="inline-flex items-center gap-1 min-w-0 max-w-[16rem]">
                                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span className="truncate">{location}</span>
                              </span>
                              {showRemoteChip && (
                                <span className="inline-flex items-center gap-1 text-accent-text">
                                  <Globe2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  {job.remoteType === 'hybrid' ? t('jobs.hybrid') : t('jobs.remote')}
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                {job.postedAt ? t('jobs.postedAgo', { when: formatRelativeTime(job.postedAt, i18n.language) }) : t('jobs.noPostedDate')}
                              </span>
                            </div>
                          ) : (
                            <div className="text-xs text-muted truncate">{job.title}</div>
                          )}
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
                              className="mt-1 text-xs text-accent-text hover:underline cursor-pointer"
                              aria-expanded={expanded}
                            >
                              {expanded
                                ? t('jobs.hideOtherLocations')
                                : t('jobs.otherLocations', { count: group.others.length, n: n(group.others.length) })}
                            </button>
                          )}
                        </div>
                        {postingUrl && (
                          <a
                            href={postingUrl}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={t('jobs.openPostingFor', { title: job.title })}
                            title={t('jobs.viewPosting')}
                            className="hidden sm:inline-flex shrink-0 p-2 rounded-full text-muted hover:text-text hover:bg-surface-3 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 transition-opacity"
                          >
                            <ExternalLink className="w-4 h-4" aria-hidden="true" />
                          </a>
                        )}
                        <div className="shrink-0 hidden md:block">
                          <ApplyMethodBadge method={job.method} />
                        </div>
                        <MatchScore score={job.matchScore} />
                      </motion.li>
                    );
                  });
                })}
              </ul>
              {hiddenCount > 0 && (
                <div ref={sentinelRef} className="px-4 py-3 border-t border-border flex justify-center">
                  <Button variant="secondary" size="sm" onClick={() => setRenderLimit((l) => l + PAGE_SIZE)}>
                    <span>{t('jobs.showMore', { count: hiddenCount, n: n(hiddenCount) })}</span>
                  </Button>
                </div>
              )}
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
        logo={detailJob ? logos[logoKey(detailJob.company)] : undefined}
        conditions={detailJob?.conditions}
        profile={dbProfile}
        academicFacts={academicFacts}
        onClose={() => setDetailJob(null)}
        onApply={(job) => void startBatch([job.id])}
        applyMode={detailJob && !isBatchApplicable(detailJob.method) ? 'manual' : 'auto'}
        onFeedback={(jobId, feedback) => {
          void commands.matchingRecordFeedback(jobId, feedback);
        }}
      />

      {jobPagesOpen && <CollegeJobPagesDialog onClose={() => setJobPagesOpen(false)} />}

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

/**
 * "Show all jobs" on the empty Good matches tab. While a search runs the jobs are still being
 * scored, so none is a good match yet: the button then moves gently, with a ring that spreads
 * from it and a pointing arrow, so the person sees the jobs found so far are one click away
 * (owner, 2026-12-06). Still for reduced motion (MotionConfig).
 */
export const ShowAllJobsButton: React.FC<{ hint: boolean; onClick: () => void }> = ({ hint, onClick }) => {
  const { t } = useTranslation();
  if (!hint) {
    return (
      <Button variant="secondary" size="sm" onClick={onClick}>
        <span>{t('jobs.showAll')}</span>
      </Button>
    );
  }
  return (
    <span className="relative inline-flex">
      <motion.span
        aria-hidden="true"
        className="absolute inset-0 rounded-lg border-2 border-accent"
        initial={{ opacity: 0.7, scale: 1 }}
        animate={{ opacity: 0, scale: 1.35 }}
        transition={{ duration: 1.6, repeat: Infinity, ease: 'easeOut' }}
      />
      <motion.span animate={{ scale: [1, 1.06, 1] }} transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }} className="inline-flex">
        <Button variant="primary" size="sm" onClick={onClick}>
          <span>{t('jobs.showAll')}</span>
          <motion.span aria-hidden="true" className="inline-flex rtl:-scale-x-100" animate={{ x: [0, 4, 0] }} transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}>
            <ArrowRight className="w-3.5 h-3.5" />
          </motion.span>
        </Button>
      </motion.span>
    </span>
  );
};
