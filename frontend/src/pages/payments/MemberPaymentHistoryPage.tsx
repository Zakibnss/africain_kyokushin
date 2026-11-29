import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { paymentService } from '../../services/paymentService';
import { MEMBER_ROLE_LABELS } from '../../types/member';
import { PAYMENT_CODES } from '../../types/participant';
import {
  formatAmount,
  PAYMENT_TYPE_LABELS,
  statusBadgeClass,
  statusLabel,
  type MemberPaymentStatusDTO,
} from '../../types/payment';
import { apiMessage } from '../../utils/apiMessage';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function MemberPaymentHistoryPage(): React.JSX.Element {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState('');
  const by = searchParams.get('by') === 'member_id' ? 'member_id' : undefined;
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const pageSize = 50;

  const historyQuery = useQuery({
    queryKey: ['payments', 'member-history', id, by, page],
    queryFn: () => paymentService.history(id!, { by, page, page_size: pageSize }),
    enabled: !!id,
  });
  const data = historyQuery.data;

  const search = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const value = searchTerm.trim();
    if (!value) return;
    const suffix = UUID_PATTERN.test(value) ? '' : '?by=member_id';
    navigate(`/payments/member/${encodeURIComponent(value)}${suffix}`);
    setSearchTerm('');
  };

  const changePage = (next: number): void => {
    const updated = new URLSearchParams(searchParams);
    if (next <= 1) updated.delete('page');
    else updated.set('page', String(next));
    setSearchParams(updated);
  };

  const card = (status: MemberPaymentStatusDTO): React.JSX.Element => (
    <div key={status.payment_type} className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {PAYMENT_TYPE_LABELS[status.payment_type]}
      </p>
      <p className="mt-2 text-lg font-bold text-slate-900">{formatAmount(status.amount_paid)}</p>
      <p className="text-xs text-slate-500">Attendu : {formatAmount(status.amount_expected)}</p>
      <span className={`mt-2 inline-block rounded-full px-2 py-1 text-xs font-semibold ${statusBadgeClass(status.status)}`}>
        {statusLabel(status.status)}
      </span>
    </div>
  );

  return (
    <PageShell title="Historique d’un membre" subtitle="Montants payés, statuts et transactions">
      <form onSubmit={(event) => void search(event)} className="mb-6 flex flex-wrap gap-2">
        <input
          className="min-w-64 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          placeholder="UUID ou ID KYO-XXX"
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
        />
        <button
          type="submit"
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white"
        >
          Rechercher
        </button>
      </form>

      {!id && (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
          Saisissez un identifiant participant pour afficher son historique.
        </p>
      )}
      {historyQuery.isLoading && <Spinner />}
      {historyQuery.isError && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {apiMessage(historyQuery.error)}
        </p>
      )}

      {data && (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">
                  {data.member.first_name} {data.member.last_name}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {data.member.member_code} · {data.member.country?.name ?? '—'} ·{' '}
                  {MEMBER_ROLE_LABELS[data.member.role]}
                </p>
              </div>
              <Link
                to={`/payments/individual?member_id=${encodeURIComponent(data.member.member_id)}`}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white"
              >
                Nouveau paiement individuel
              </Link>
            </div>
            <p className="mt-4 text-sm text-slate-600">
              Total payé (transactions validées) :{' '}
              <strong className="text-lg text-slate-900">{formatAmount(data.summary.total_paid)}</strong>
            </p>
          </section>

          <section className="mt-6">
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Synthèse par type</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {PAYMENT_CODES.map((code) => {
                const status = data.summary.by_type.find((item) => item.payment_type === code);
                return status
                  ? card(status)
                  : (
                      <div key={code} className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
                        {PAYMENT_TYPE_LABELS[code]}
                      </div>
                    );
              })}
            </div>
          </section>

          <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-4">
              <h3 className="text-lg font-semibold text-slate-900">Transactions ({data.total})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Réf.</th>
                    <th className="px-4 py-2">Date</th>
                    <th className="px-4 py-2">Type</th>
                    <th className="px-4 py-2">Mode</th>
                    <th className="px-4 py-2">Statut</th>
                    <th className="px-4 py-2 text-right">Ma part</th>
                    <th className="px-4 py-2">Méthode</th>
                    <th className="px-4 py-2">Créé par</th>
                  </tr>
                </thead>
                <tbody>
                  {data.transactions.map((transaction) => (
                    <tr
                      key={transaction.id}
                      className={`border-t border-slate-100 ${transaction.status === 'cancelled' ? 'bg-slate-50 text-slate-400' : ''}`}
                    >
                      <td className="px-4 py-2">
                        <Link
                          to={`/payments/transactions/${transaction.id}`}
                          className="font-mono text-xs text-orange-700 hover:underline"
                        >
                          {transaction.transaction_ref}
                        </Link>
                      </td>
                      <td className="px-4 py-2">{new Date(transaction.created_at).toLocaleString('fr-FR')}</td>
                      <td className="px-4 py-2">{transaction.type_label}</td>
                      <td className="px-4 py-2">{transaction.mode}</td>
                      <td className="px-4 py-2">
                        <span className={`rounded-full px-2 py-1 text-xs font-semibold ${statusBadgeClass(transaction.status)}`}>
                          {statusLabel(transaction.status)}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right">{formatAmount(transaction.my_allocation_amount)}</td>
                      <td className="px-4 py-2">{transaction.payment_method ?? '—'}</td>
                      <td className="px-4 py-2">{transaction.created_by_name ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.transactions.length === 0 && (
                <p className="p-5 text-sm text-slate-500">Aucune transaction pour ce membre.</p>
              )}
            </div>
            {data.total > pageSize && (
              <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-sm">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => changePage(page - 1)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40"
                >
                  Précédent
                </button>
                <span>
                  Page {page} / {Math.ceil(data.total / pageSize)}
                </span>
                <button
                  type="button"
                  disabled={page * pageSize >= data.total}
                  onClick={() => changePage(page + 1)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40"
                >
                  Suivant
                </button>
              </div>
            )}
          </section>
        </>
      )}
    </PageShell>
  );
}
