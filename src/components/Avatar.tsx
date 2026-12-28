import { useState } from 'react';
import { isValidSafeUrl } from '../utils/format';

interface AvatarProps {
  src?: string | null;
  name?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES = {
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

export function Avatar({ src, name = 'M', size = 'md', className = '' }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? '')
    .join('') || 'M';

  if (src && !failed && isValidSafeUrl(src)) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${SIZE_CLASSES[size]} rounded-2xl object-cover shrink-0 border border-slate-200/70 dark:border-slate-700/70 ${className}`}
      />
    );
  }

  return (
    <div
      className={`${SIZE_CLASSES[size]} rounded-2xl shrink-0 flex items-center justify-center font-semibold bg-emerald-royal-gradient text-amber-200 border border-amber-400/30 ${className}`}
      aria-label={name}
    >
      {initials}
    </div>
  );
}
