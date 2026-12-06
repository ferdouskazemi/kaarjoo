import React, { useState } from 'react';
import type { CompanyLogo } from '../../stores/logoStore.js';

const PALETTE = [
  'bg-emerald-600',
  'bg-violet-600',
  'bg-amber-600',
  'bg-sky-600',
  'bg-rose-600',
  'bg-teal-600',
  'bg-indigo-600',
  'bg-orange-600',
];

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h;
}

const DIMS = {
  sm: { box: 'w-7 h-7 rounded-lg text-xs', icon: 'w-4 h-4' },
  md: { box: 'w-10 h-10 rounded-xl text-base', icon: 'w-5 h-5' },
  lg: { box: 'w-12 h-12 rounded-2xl text-lg', icon: 'w-6 h-6' },
} as const;

/**
 * The company's logo on a white tile when we have one; otherwise its first letter on a colour
 * that stays the same for that company. A small icon (a 16 px favicon) is drawn at its own size
 * in the middle of the tile instead of stretched.
 */
export const CompanyAvatar: React.FC<{ name: string; size?: keyof typeof DIMS; logo?: CompanyLogo | null }> = ({ name, size = 'md', logo }) => {
  const [broken, setBroken] = useState<string | null>(null);
  const label = (name || '?').trim();
  const dims = DIMS[size];
  if (logo && broken !== logo.dataUrl) {
    return (
      <span
        aria-hidden="true"
        data-testid="company-logo"
        className={`${dims.box} shrink-0 inline-flex items-center justify-center overflow-hidden bg-white ring-1 ring-black/10 dark:ring-white/10`}
      >
        <img
          src={logo.dataUrl}
          alt=""
          draggable={false}
          onError={() => setBroken(logo.dataUrl)}
          className={logo.small ? `${dims.icon} object-contain` : 'w-full h-full object-contain p-1'}
        />
      </span>
    );
  }
  const initial = Array.from(label)[0]?.toUpperCase() ?? '?';
  return (
    <span
      aria-hidden="true"
      className={`${dims.box} ${PALETTE[hashName(label.toLowerCase()) % PALETTE.length]} shrink-0 inline-flex items-center justify-center font-bold text-white`}
    >
      {initial}
    </span>
  );
};
