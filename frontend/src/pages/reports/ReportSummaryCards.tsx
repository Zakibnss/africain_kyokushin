import type { ReportSummary } from '../../types/report';
import { formatAmount } from '../../types/payment';

function Card({
  label,
  children,
  tone = 'slate',
}: {
  label: string;
  children: React.ReactNode;
  tone?: 'slate' | 'green' | 'orange' | 'red';
}): React.JSX.Element {
  const toneClass = {
    slate: 'border-slate-200',
    green: 'border-emerald-300 bg-emerald-50',
    orange: 'border-amber-300 bg-amber-50',
    red: 'border-rose-300 bg-rose-50',
  }[tone];
  return (
    <section className={`rounded-2xl border p-4 shadow-sm ${toneClass}`}>
      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</h2>
      <div className="mt-2 text-xl font-bold text-slate-900">{children}</div>
    </section>
  );
}

export function ReportSummaryCards({ summary }: { summary: ReportSummary }): React.JSX.Element {
  return (
    <div className="reports-summary-grid grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card label="Participants concernés">{summary.participants_count}</Card>
      <Card label="Statuts des paiements" tone={summary.payments_none > 0 ? 'red' : 'green'}>
        <span className="text-emerald-700">{summary.payments_done} complets</span>
        {' / '}
        <span className="text-amber-700">{summary.payments_partial} partiels</span>
        {' / '}
        <span className="text-rose-700">{summary.payments_none} aucun</span>
      </Card>
      <Card label="Total attendu">{formatAmount(summary.total_expected)}</Card>
      <Card label="Reçu / Reste">
        <span className="text-emerald-700">{formatAmount(summary.total_received)}</span>
        <span className="block text-base text-slate-700">Reste : {formatAmount(summary.total_remaining)}</span>
      </Card>
    </div>
  );
}
