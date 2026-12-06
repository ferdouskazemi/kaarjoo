import React from 'react';
import { useTranslation } from 'react-i18next';
import { Building, FlaskConical, GraduationCap, Landmark, School } from 'lucide-react';
import type { InstitutionTag as Tag } from '@kaarjoo/shared';

const STYLE: Record<Tag, { cls: string; Icon: React.ComponentType<{ className?: string }> }> = {
  community_college: { cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', Icon: School },
  college: { cls: 'bg-teal-500/15 text-teal-300 border-teal-500/30', Icon: Building },
  university: { cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30', Icon: GraduationCap },
  research_university: { cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30', Icon: FlaskConical },
  institute: { cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30', Icon: Landmark },
};

/**
 * What kind of institution posts an academic job (owner, 2026-12-03: "the college, university or
 * institute tag must be clearly visible"): community college, college, university, research
 * university or institute, from the college directory or else from the employer's name.
 */
export const InstitutionTag: React.FC<{ tag: Tag; className?: string }> = ({ tag, className }) => {
  const { t } = useTranslation();
  const { cls, Icon } = STYLE[tag];
  return (
    <span className={`inline-flex items-center gap-1 shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cls} ${className ?? ''}`} title={t('academic.tag.hint')}>
      <Icon className="w-3 h-3" aria-hidden="true" />
      {t(`academic.tag.${tag}`)}
    </span>
  );
};
