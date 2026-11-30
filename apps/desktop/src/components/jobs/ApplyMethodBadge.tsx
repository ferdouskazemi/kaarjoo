import React from 'react';
import { useTranslation } from 'react-i18next';
import { Hand, Link2, Sparkles, Wand2 } from 'lucide-react';
import type { ApplyMethod } from '@kaarjoo/shared';

const STYLES: Record<ApplyMethod, { cls: string; Icon: React.ElementType }> = {
  auto: { cls: 'bg-success-weak text-success', Icon: Sparkles },
  best_effort: { cls: 'bg-accent-weak text-accent-text', Icon: Wand2 },
  company_site: { cls: 'bg-warning-weak text-warning', Icon: Link2 },
  manual: { cls: 'bg-surface-3 text-muted', Icon: Hand },
};

/** How Kaarjoo can apply to this job (see classifyApplyMethod). */
export const ApplyMethodBadge: React.FC<{ method: ApplyMethod }> = ({ method }) => {
  const { t } = useTranslation();
  const { cls, Icon } = STYLES[method];
  return (
    <span
      className={`hidden sm:inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${cls}`}
      title={t(`jobs.methodHint.${method}`)}
    >
      <Icon className="w-3 h-3" aria-hidden="true" />
      {t(`jobs.method.${method}`)}
    </span>
  );
};
