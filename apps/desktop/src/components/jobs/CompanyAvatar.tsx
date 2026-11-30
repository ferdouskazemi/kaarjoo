import React from 'react';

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

/** First letter of the company on a colour that stays the same for that company. */
export const CompanyAvatar: React.FC<{ name: string; size?: 'sm' | 'md' }> = ({ name, size = 'md' }) => {
  const label = (name || '?').trim();
  const initial = Array.from(label)[0]?.toUpperCase() ?? '?';
  const dims = size === 'sm' ? 'w-7 h-7 text-xs rounded-lg' : 'w-10 h-10 text-base rounded-xl';
  return (
    <span
      aria-hidden="true"
      className={`${dims} ${PALETTE[hashName(label.toLowerCase()) % PALETTE.length]} shrink-0 inline-flex items-center justify-center font-bold text-white`}
    >
      {initial}
    </span>
  );
};
