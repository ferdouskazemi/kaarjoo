import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ExternalLink, Landmark, Search } from 'lucide-react';
import { CA_COLLEGE_PORTALS_TO_BROWSE } from '@kaarjoo/shared';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card.js';
import { useCollegeDirectory } from '../../utils/academic.js';

/**
 * College job sites Kaarjoo may not read automatically (their robots.txt forbids it: PeopleAdmin,
 * NEOGOV/SchoolJobs, Cornerstone), listed so the user can open each in the browser
 * (ADR 0002, Phase 5). Most California community college districts post adjunct pools there.
 */
export const BrowsePortalsCard: React.FC = () => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // Phase 5B: any US college from the bundled directory, to open its own website.
  const [query, setQuery] = useState('');
  const { data: directory } = useCollegeDirectory();
  const found = useMemo(() => (directory && query.trim().length >= 3 ? directory.search(query, 8) : []), [directory, query]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="inline-flex items-center gap-2">
            <Landmark className="w-4 h-4 text-accent" aria-hidden="true" />
            {t('academic.portals.title')}
          </span>
        </CardTitle>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="p-1 rounded-full text-muted hover:text-text cursor-pointer">
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted inline-flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            {t('academic.portals.findTitle')}
          </span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            dir="ltr"
            placeholder={t('academic.portals.findPlaceholder')}
            className="min-h-[34px] w-full px-2.5 rounded-[var(--radius-md)] bg-surface border border-border text-sm text-text focus:outline-none focus:border-accent"
          />
        </label>
        {query.trim().length >= 3 && directory && (
          <ul className="flex flex-col gap-1">
            {found.length === 0 ? (
              <li className="text-xs text-muted">{t('academic.portals.findNone')}</li>
            ) : (
              found.map((c) => (
                <li key={c.id} className="text-xs flex items-center justify-between gap-2 flex-wrap">
                  <span className="min-w-0">
                    <span className="text-text" dir="ltr">
                      {c.name}
                    </span>
                    <span className="text-muted" dir="ltr">
                      {' '}
                      · {c.city}, {c.state}
                    </span>
                    <span className="text-muted"> · {t(`academic.coach.inst.${c.kind}`)}</span>
                  </span>
                  {c.domains[0] && (
                    <a href={`https://${c.domains[0]}`} target="_blank" rel="noreferrer" className="text-accent hover:underline inline-flex items-center gap-1" dir="ltr">
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      {c.domains[0]}
                    </a>
                  )}
                </li>
              ))
            )}
          </ul>
        )}
        <p className="text-[11px] text-muted leading-relaxed">{t('academic.portals.findHint')}</p>
        <p className="text-xs text-text-2 leading-relaxed">{t('academic.portals.desc')}</p>
        {open && (
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {CA_COLLEGE_PORTALS_TO_BROWSE.map((p) => (
              <li key={p.url}>
                <a href={p.url} target="_blank" rel="noreferrer" className="text-xs text-text-2 hover:text-accent inline-flex items-center gap-1.5" dir="ltr">
                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{p.name}</span>
                  <span className="text-muted">· {p.platform}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
};
