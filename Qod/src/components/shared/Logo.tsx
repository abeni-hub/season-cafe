import { Link } from 'react-router-dom';
import { BRAND } from '@/config/brand';
import { cn } from '@/utils/cn';

interface LogoProps {
  to?: string;
  invert?: boolean;
  compact?: boolean;
  showMark?: boolean;
  iconOnly?: boolean;
  className?: string;
}

export function Logo({
  to = '/',
  invert = false,
  compact = false,
  showMark = true,
  iconOnly = false,
  className,
}: LogoProps) {
  return (
    <Link
      to={to}
      aria-label="Seasons Cake home"
      className={cn('group inline-flex items-center gap-3 leading-none', className)}
    >
      {showMark && (
        <span
          className={cn(
            'relative inline-flex shrink-0 overflow-hidden rounded-xl border transition-transform duration-300 group-hover:scale-[1.03]',
            invert ? 'border-cream/25 bg-cream/10' : 'border-line bg-cream shadow-xs',
            compact ? 'h-9 w-9' : 'h-10 w-10 sm:h-11 sm:w-11',
          )}
        >
          <img
            src={BRAND.logoPath}
            alt=""
            width={44}
            height={44}
            className="h-full w-full object-cover"
          />
        </span>
      )}
      {!iconOnly && (
        <span className="inline-flex flex-col leading-none">
          <span
            className={cn(
              'font-script text-[1.75rem] font-semibold leading-none tracking-tight sm:text-[1.95rem]',
              invert ? 'text-cream' : 'text-forest-deep',
              compact && 'text-[1.5rem] sm:text-[1.55rem]',
            )}
          >
            Seasons
            <span
              className={cn(
                'ml-1 align-baseline text-[0.62em] font-medium italic',
                invert ? 'text-clay-soft' : 'text-clay-warm',
              )}
            >
              cake
            </span>
          </span>
          <span className="mt-1 flex items-center gap-1.5">
            <span className={cn('h-px w-7', invert ? 'bg-clay-soft/75' : 'bg-clay-warm/75')} />
            <span
              className={cn(
                'text-[8px] font-semibold uppercase tracking-[0.38em]',
                invert ? 'text-cream/75' : 'text-ink-soft/75',
              )}
            >
              Delicious &amp; Fresh
            </span>
          </span>
        </span>
      )}
    </Link>
  );
}
