import clsx from 'clsx';
import {
  ACCOUNTING_PERIOD_LABELS,
  type AccountingPeriod,
} from '../../types/accounting';

const PERIODS: AccountingPeriod[] = ['today', 'week', 'month', 'all'];

export function PeriodTabs({
  period,
  customActive,
  from,
  to,
  busy,
  onPeriodChange,
  onOpenCustom,
  onFromChange,
  onToChange,
  onApplyCustom,
}: {
  period: AccountingPeriod;
  customActive: boolean;
  from: string;
  to: string;
  busy: boolean;
  onPeriodChange: (period: AccountingPeriod) => void;
  onOpenCustom: () => void;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onApplyCustom: () => void;
}): React.JSX.Element {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        {PERIODS.map((item) => (
          <button
            key={item}
            type="button"
            disabled={busy}
            onClick={() => onPeriodChange(item)}
            className={clsx(
              'rounded-lg px-3 py-1.5 text-sm font-semibold transition disabled:opacity-50',
              !customActive && period === item
                ? 'bg-orange-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
            )}
          >
            {ACCOUNTING_PERIOD_LABELS[item]}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={onOpenCustom}
          className={clsx(
            'rounded-lg border px-3 py-1.5 text-sm font-semibold transition disabled:opacity-50',
            customActive
              ? 'border-orange-300 bg-orange-50 text-orange-700'
              : 'border-slate-200 text-slate-600 hover:bg-slate-50',
          )}
          aria-pressed={customActive}
        >
          Personnalisé
        </button>
      </div>
      {customActive && (
        <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3">
          <label className="text-xs font-semibold text-slate-600">
            Du
            <input
              type="date"
              value={from}
              onChange={(event) => onFromChange(event.target.value)}
              className="mt-1 block rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-normal text-slate-800"
            />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            Au
            <input
              type="date"
              value={to}
              onChange={(event) => onToChange(event.target.value)}
              className="mt-1 block rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-normal text-slate-800"
            />
          </label>
          <button
            type="button"
            disabled={busy || !from || !to || from > to}
            onClick={onApplyCustom}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
          >
            Appliquer
          </button>
        </div>
      )}
    </section>
  );
}
