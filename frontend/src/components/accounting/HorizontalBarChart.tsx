import { formatAmount } from '../../types/payment';

export interface BarRow {
  label: string;
  value: number;
  hint?: string;
}

export function HorizontalBarChart({
  title,
  rows,
  emptyLabel = 'Aucune donnée sur cette période.',
}: {
  title: string;
  rows: BarRow[];
  emptyLabel?: string;
}): React.JSX.Element {
  const max = Math.max(...rows.map((row) => row.value), 0);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-sm font-bold text-slate-900">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-6 text-sm text-slate-500">{emptyLabel}</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((row) => {
            const width = max > 0 ? Math.max(2, (row.value / max) * 100) : 0;
            return (
              <li key={row.label}>
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span className="truncate font-semibold text-slate-700" title={row.label}>
                    {row.label}
                  </span>
                  <span className="shrink-0 font-bold text-slate-900">{formatAmount(row.value)}</span>
                </div>
                <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-orange-500"
                    style={{ width: `${width}%` }}
                    role="img"
                    aria-label={`${row.label} : ${formatAmount(row.value)}`}
                  />
                </div>
                {row.hint && <p className="mt-1 text-[11px] text-slate-500">{row.hint}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
