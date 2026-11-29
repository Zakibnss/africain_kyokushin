import { formatAmount } from '../../types/payment';
import type { FinancialReport } from '../../types/report';

export function TypeBreakdownTable({ report }: { report: FinancialReport }): React.JSX.Element {
  const { summary, by_type } = report;
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="reports-table w-full text-left text-sm">
          <caption className="px-3 py-3 text-left text-sm font-semibold text-slate-700">
            Répartition par type
          </caption>
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-3 py-3">Type</th>
              <th scope="col" className="px-3 py-3 text-right">Membres concernés</th>
              <th scope="col" className="px-3 py-3 text-right">Payés</th>
              <th scope="col" className="px-3 py-3 text-right">Partiels</th>
              <th scope="col" className="px-3 py-3 text-right">Non payés</th>
              <th scope="col" className="px-3 py-3 text-right">Attendu</th>
              <th scope="col" className="px-3 py-3 text-right">Reçu</th>
              <th scope="col" className="px-3 py-3 text-right">Reste</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {by_type.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                  Aucun type concerné par ces filtres.
                </td>
              </tr>
            )}
            {by_type.map((row) => (
              <tr key={row.payment_type_code}>
                <th scope="row" className="px-3 py-3 text-left font-medium text-slate-900">
                  {row.payment_type_label}
                </th>
                <td className="px-3 py-3 text-right">{row.members_count}</td>
                <td className="px-3 py-3 text-right text-emerald-700">{row.members_paid}</td>
                <td className="px-3 py-3 text-right text-amber-700">{row.members_partial}</td>
                <td className="px-3 py-3 text-right text-rose-700">{row.members_none}</td>
                <td className="px-3 py-3 text-right">{formatAmount(row.expected)}</td>
                <td className="px-3 py-3 text-right">{formatAmount(row.received)}</td>
                <td className="px-3 py-3 text-right">{formatAmount(row.remaining)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-slate-50 font-bold text-slate-900">
            <tr>
              <th scope="row" className="px-3 py-3 text-left">Total général</th>
              <td className="px-3 py-3 text-right">{summary.participants_count}</td>
              <td className="px-3 py-3 text-right">{summary.payments_done}</td>
              <td className="px-3 py-3 text-right">{summary.payments_partial}</td>
              <td className="px-3 py-3 text-right">{summary.payments_none}</td>
              <td className="px-3 py-3 text-right">{formatAmount(summary.total_expected)}</td>
              <td className="px-3 py-3 text-right">{formatAmount(summary.total_received)}</td>
              <td className="px-3 py-3 text-right">{formatAmount(summary.total_remaining)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
