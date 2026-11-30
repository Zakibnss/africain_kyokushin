import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export type KpiTone = 'emerald' | 'sky' | 'amber' | 'violet';

const TONES: Record<KpiTone, { card: string; icon: string; value: string }> = {
  emerald: {
    card: 'border-emerald-200 bg-emerald-50',
    icon: 'bg-emerald-100 text-emerald-700',
    value: 'text-emerald-800',
  },
  sky: {
    card: 'border-sky-200 bg-sky-50',
    icon: 'bg-sky-100 text-sky-700',
    value: 'text-sky-800',
  },
  amber: {
    card: 'border-amber-200 bg-amber-50',
    icon: 'bg-amber-100 text-amber-700',
    value: 'text-amber-800',
  },
  violet: {
    card: 'border-violet-200 bg-violet-50',
    icon: 'bg-violet-100 text-violet-700',
    value: 'text-violet-800',
  },
};

export function KpiCard({
  icon,
  label,
  value,
  subtitle,
  tone,
  href,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  subtitle?: string;
  tone: KpiTone;
  href?: string;
}): React.JSX.Element {
  const palette = TONES[tone];
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</p>
        <span
          className={clsx(
            'flex size-9 shrink-0 items-center justify-center rounded-xl text-base font-bold',
            palette.icon,
          )}
          aria-hidden="true"
        >
          {icon}
        </span>
      </div>
      <p className={clsx('mt-3 text-3xl font-bold tracking-tight', palette.value)}>{value}</p>
      {subtitle && <p className="mt-1 text-xs text-slate-600">{subtitle}</p>}
      {href && <span className="mt-3 inline-block text-xs font-semibold text-slate-700 hover:underline">Détail →</span>}
    </>
  );
  const className = clsx(
    'rounded-2xl border p-5 shadow-sm transition',
    palette.card,
    href && 'hover:-translate-y-0.5 hover:shadow-md',
  );
  return href ? (
    <Link to={href} className={className}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
