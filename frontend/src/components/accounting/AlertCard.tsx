import clsx from 'clsx';
import { Link } from 'react-router-dom';
import {
  accountingAlertHref,
  type AccountingAlert,
  type AccountingAlertSeverity,
} from '../../types/accounting';

const SEVERITY: Record<AccountingAlertSeverity, { box: string; badge: string; icon: string }> = {
  info: {
    box: 'border-sky-200 bg-sky-50',
    badge: 'bg-sky-100 text-sky-800',
    icon: 'ℹ️',
  },
  warning: {
    box: 'border-amber-200 bg-amber-50',
    badge: 'bg-amber-100 text-amber-800',
    icon: '⚠️',
  },
  critical: {
    box: 'border-rose-200 bg-rose-50',
    badge: 'bg-rose-100 text-rose-800',
    icon: '⛔',
  },
};

export function AlertCard({ alert }: { alert: AccountingAlert }): React.JSX.Element {
  const palette = SEVERITY[alert.severity];
  return (
    <Link
      to={accountingAlertHref(alert)}
      className={clsx(
        'flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm transition hover:shadow-sm',
        palette.box,
      )}
    >
      <span className="flex items-center gap-3">
        <span aria-hidden="true">{palette.icon}</span>
        <span className="font-medium text-slate-800">{alert.message}</span>
      </span>
      <span className={clsx('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase', palette.badge)}>
        {alert.severity}
      </span>
    </Link>
  );
}
