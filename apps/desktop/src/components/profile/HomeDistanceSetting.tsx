import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { commands } from '../../bindings.js';
import { useSettings } from '../../queries/index.js';
import { DEFAULT_SPEED_MPH, parseHome, useCollegeDirectory } from '../../utils/academic.js';
import { formatNumber } from '../../utils/formatters.js';

const inputClass = 'min-h-[34px] px-2.5 rounded-[var(--radius-md)] bg-surface border border-border text-sm text-text tabular-nums focus:outline-none focus:border-accent';

/**
 * Home for distances (ADR 0002, Phases 5B and 10): a US ZIP code, placed with the bundled
 * college directory (no map service), and the user's usual driving speed for commute minutes.
 */
export const HomeDistanceSetting: React.FC = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const { data: directory } = useCollegeDirectory();
  const saved = parseHome(settings?.['pref.academic.home']);
  const [zip, setZip] = useState(saved?.zip ?? '');
  const [speed, setSpeed] = useState(String(saved?.speedMph ?? DEFAULT_SPEED_MPH));
  useEffect(() => {
    if (saved) {
      setZip(saved.zip);
      setSpeed(String(saved.speedMph));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.['pref.academic.home']]);

  const place = /^\d{5}$/.test(zip) && directory ? directory.homeFromZip(zip) : null;
  const persist = async (nextZip: string, nextSpeed: string) => {
    const s = Number(nextSpeed);
    const value = /^\d{5}$/.test(nextZip) ? JSON.stringify({ zip: nextZip, speedMph: s > 0 ? s : DEFAULT_SPEED_MPH }) : '';
    await commands.settingsSet('pref.academic.home', value);
    await queryClient.invalidateQueries({ queryKey: ['settings'] });
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-medium text-muted inline-flex items-center gap-1.5" htmlFor="academic-home-zip">
        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
        {t('academic.home.title')}
      </label>
      <div className="flex items-center gap-2 flex-wrap">
        <input
          id="academic-home-zip"
          value={zip}
          inputMode="numeric"
          maxLength={5}
          dir="ltr"
          placeholder={t('academic.home.zipPlaceholder')}
          onChange={(e) => setZip(e.target.value.replace(/\D/g, '').slice(0, 5))}
          onBlur={() => void persist(zip, speed)}
          className={`${inputClass} w-28`}
        />
        <label className="inline-flex items-center gap-1.5 text-xs text-muted">
          {t('academic.home.speed')}
          <input type="number" min={5} max={80} step={5} value={speed} dir="ltr" onChange={(e) => setSpeed(e.target.value)} onBlur={() => void persist(zip, speed)} className={`${inputClass} w-20`} />
        </label>
      </div>
      <p className="text-[11px] text-muted leading-relaxed">
        {zip.length === 5 && directory && !place
          ? t('academic.home.notFound')
          : place
            ? t(place.exact ? 'academic.home.found' : 'academic.home.foundArea', { label: place.label, speed: formatNumber(Number(speed) || DEFAULT_SPEED_MPH, i18n.language) })
            : t('academic.home.hint')}
      </p>
    </div>
  );
};
