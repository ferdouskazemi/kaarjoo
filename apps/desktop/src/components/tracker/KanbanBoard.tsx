import React from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, Calendar, Clock, DollarSign, MapPin, Sparkles } from 'lucide-react';
import { ApplicationRecord, ApplicationStatus, KanbanColumnId } from '@kaarjoo/shared';
import { formatDate, formatNumber } from '../../utils/formatters.js';
import { formatStopReason } from '../../utils/errorMessages.js';
import { kanbanColumnOf, userStatusChoices } from '../../utils/applicationStatus.js';

interface KanbanBoardProps {
  applications: ApplicationRecord[];
  onSelectApplication: (app: ApplicationRecord) => void;
  onMoveStatus: (id: string, status: ApplicationStatus) => void | Promise<void>;
}

interface ColumnDef {
  id: KanbanColumnId;
  titleKey: string;
  colorClass: string;
  borderClass: string;
  countBadgeClass: string;
}

/** Five columns: to do, needs you, sent, interview, closed. */
const KANBAN_COLUMNS: ColumnDef[] = [
  {
    id: 'todo',
    titleKey: 'tracker.columns.todo',
    colorClass: 'text-slate-300',
    borderClass: 'border-slate-800',
    countBadgeClass: 'bg-slate-800 text-slate-300',
  },
  {
    id: 'action',
    titleKey: 'tracker.columns.action',
    colorClass: 'text-amber-300',
    borderClass: 'border-amber-900/60',
    countBadgeClass: 'bg-amber-500/20 text-amber-300 border border-amber-500/30',
  },
  {
    id: 'applied',
    titleKey: 'tracker.columns.applied',
    colorClass: 'text-indigo-300',
    borderClass: 'border-indigo-900/60',
    countBadgeClass: 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30',
  },
  {
    id: 'interview',
    titleKey: 'tracker.columns.interview',
    colorClass: 'text-sky-300',
    borderClass: 'border-sky-900/60',
    countBadgeClass: 'bg-sky-500/20 text-sky-300 border border-sky-500/30',
  },
  {
    id: 'closed',
    titleKey: 'tracker.columns.closed',
    colorClass: 'text-slate-400',
    borderClass: 'border-slate-800',
    countBadgeClass: 'bg-slate-800 text-slate-400',
  },
];

const CLOSED_TONE: Partial<Record<ApplicationStatus, string>> = {
  offer: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  rejected: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  withdrawn: 'bg-slate-800 text-slate-400 border-slate-700',
  cancelled: 'bg-slate-800 text-slate-400 border-slate-700',
};

export const KanbanBoard: React.FC<KanbanBoardProps> = ({ applications, onSelectApplication, onMoveStatus }) => {
  const { t, i18n } = useTranslation();

  const getAtsBadge = (ats: string) => {
    const colors: Record<string, string> = {
      greenhouse: 'bg-emerald-950/70 text-emerald-300 border-emerald-800/60',
      lever: 'bg-blue-950/70 text-blue-300 border-blue-800/60',
      ashby: 'bg-purple-950/70 text-purple-300 border-purple-800/60',
      workable: 'bg-teal-950/70 text-teal-300 border-teal-800/60',
      generic: 'bg-slate-900 text-slate-400 border-slate-800',
    };
    return (
      <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono border uppercase tracking-wider ${colors[ats] || colors.generic}`}>
        {ats}
      </span>
    );
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-none lg:grid-flow-col lg:auto-cols-[minmax(230px,1fr)] lg:overflow-x-auto lg:pb-2 gap-3.5 items-start w-full">
      {KANBAN_COLUMNS.map((column) => {
        const columnApps = applications.filter((a) => kanbanColumnOf(a.status) === column.id);

        return (
          <div
            key={column.id}
            data-testid={`kanban-column-${column.id}`}
            className={`rounded-2xl border ${column.borderClass} bg-slate-900/40 p-3 flex flex-col gap-2.5 min-h-[520px]`}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-800/70 px-1">
              <span className={`text-xs font-bold ${column.colorClass}`}>{t(column.titleKey)}</span>
              <span className={`text-[11px] font-mono px-2 py-0.5 rounded-full font-semibold ${column.countBadgeClass}`}>
                {formatNumber(columnApps.length, i18n.language)}
              </span>
            </div>

            <div className="flex flex-col gap-2.5 flex-1">
              {columnApps.length > 0 ? (
                columnApps.map((app) => {
                  const choices = userStatusChoices(app.status);
                  return (
                    <div
                      key={app.id}
                      data-testid={`kanban-card-${app.id}`}
                      onClick={() => onSelectApplication(app)}
                      className="group relative rounded-xl border border-slate-800/90 bg-slate-900/90 hover:border-slate-700/80 p-3.5 flex flex-col gap-2.5 shadow-sm hover:shadow-md transition-all cursor-pointer text-start"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                          <span className="text-xs font-semibold text-slate-200 truncate">{app.company}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {getAtsBadge(app.atsType)}
                          {app.matchScore ? (
                            <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 text-[10px] font-mono font-bold">
                              <Sparkles className="w-2.5 h-2.5" aria-hidden="true" />
                              {formatNumber(app.matchScore, i18n.language)}%
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <h4 className="text-xs font-medium text-slate-100 line-clamp-2 leading-snug group-hover:text-sky-300 transition-colors">{app.jobTitle}</h4>

                      {column.id === 'action' && (
                        <p className="text-[11px] leading-snug text-amber-200/90 line-clamp-3">
                          {formatStopReason(app.stopReason, app.stopMessage, t)}
                        </p>
                      )}
                      {column.id === 'closed' && (
                        <span className={`self-start px-2 py-0.5 rounded-full border text-[10px] font-semibold ${CLOSED_TONE[app.status] ?? CLOSED_TONE.withdrawn}`}>
                          {t(`tracker.statusName.${app.status}`, { defaultValue: app.status })}
                        </span>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        {app.location && (
                          <span className="flex items-center gap-1 truncate max-w-[140px]">
                            <MapPin className="w-3 h-3 text-slate-500 shrink-0" aria-hidden="true" />
                            <span className="truncate">{app.location}</span>
                          </span>
                        )}
                        {app.salaryText && (
                          <span className="flex items-center gap-0.5 text-emerald-400/90 font-mono text-[10px]">
                            <DollarSign className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>{app.salaryText.split('/')[0]}</span>
                          </span>
                        )}
                      </div>

                      {app.interviewDate && (
                        <div className="p-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[10px] text-amber-300 flex items-center gap-1 font-mono">
                          <Calendar className="w-3 h-3 shrink-0 text-amber-400" aria-hidden="true" />
                          <span className="truncate">
                            {t('tracker.statusInterview')}: {formatDate(app.interviewDate, i18n.language)}
                          </span>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/60 mt-0.5 text-[10px] text-slate-500">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-600" aria-hidden="true" />
                          <span>{formatDate(app.updatedAt, i18n.language)}</span>
                        </span>
                        {choices.length > 0 && (
                          <select
                            value=""
                            aria-label={t('tracker.setStatusFor', { company: app.company, title: app.jobTitle })}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const next = e.target.value as ApplicationStatus;
                              if (next) void onMoveStatus(app.id, next);
                            }}
                            className="max-w-[60%] rounded-md bg-slate-800 border border-slate-700 text-slate-200 text-[11px] px-1.5 py-1 cursor-pointer focus:outline-none focus:border-sky-500"
                          >
                            <option value="">{t('tracker.setStatus')}</option>
                            {choices.map((s) => (
                              <option key={s} value={s}>
                                {t(`tracker.markAs.${s}`)}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-4 border border-dashed border-slate-800/80 rounded-xl text-center text-slate-600 text-xs">
                  <span>{t('tracker.noAppsInColumn')}</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
