import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ExternalLink, Landmark } from 'lucide-react';
import { CA_COLLEGE_PORTALS_TO_BROWSE } from '@kaarjoo/shared';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card.js';

/**
 * College job sites Kaarjoo may not read automatically (their robots.txt forbids it: PeopleAdmin,
 * NEOGOV/SchoolJobs, Cornerstone), listed so the user can open each in the browser
 * (ADR 0002, Phase 5). Most California community college districts post adjunct pools there.
 */
export const BrowsePortalsCard: React.FC = () => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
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
