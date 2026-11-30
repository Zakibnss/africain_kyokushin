import clsx from 'clsx';
import { Link, useNavigate } from 'react-router-dom';
import { formatAmount, statusBadgeClass, statusLabel } from '../../types/payment';
import {
  formatAccountingTimestamp,
  type AccountingRecentTransaction,
} from '../../types/accounting';

export function RecentTransactionsTable({
  rows,
}: {
  rows: AccountingRecentTransaction[];
}): React.JSX.Element {
  const navigate = useNavigate();

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <h2 className="text-sm font-bold text-slate-900">Transactions récentes</h2>
        <span className="text-xs text-slate-500">10 dernières</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-8 text-sm text-slate-500">Aucune transaction sur cette période.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-2">Réf</th>
                <th className="px-5 py-2">Date</th>
                <th className="px-5 py-2">Type</th>
                <th className="px-5 py-2">Mode</th>
                <th className="px-5 py-2 text-right">Montant</th>
                <th className="px-5 py-2">Pays</th>
                <th className="px-5 py-2">Caissier</th>
                <th className="px-5 py-2">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className="cursor-pointer hover:bg-slate-50"
                  onClick={() => navigate(`/payments/transactions/${row.id}`)}
                >
                  <td className="px-5 py-3 font-semibold text-orange-700">
                    <Link to={`/payments/transactions/${row.id}`}>{row.transaction_ref}</Link>
                  </td>
                  <td className="px-5 py-3 text-slate-600">{formatAccountingTimestamp(row.created_at)}</td>
                  <td className="px-5 py-3 text-slate-700">{row.payment_type_label}</td>
                  <td className="px-5 py-3 text-slate-600">
                    {row.mode === 'collective' ? 'Collectif' : 'Individuel'}
                  </td>
                  <td className="px-5 py-3 text-right font-semibold text-slate-900">
                    {formatAmount(row.total_amount)}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{row.country_name ?? '—'}</td>
                  <td className="px-5 py-3 text-slate-600">{row.created_by_name ?? '—'}</td>
                  <td className="px-5 py-3">
                    <span
                      className={clsx(
                        'rounded-full px-2 py-0.5 text-xs font-semibold',
                        statusBadgeClass(row.status),
                      )}
                    >
                      {statusLabel(row.status)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
