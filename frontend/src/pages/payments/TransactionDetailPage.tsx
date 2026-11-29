import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  PageShell,
  Spinner,
  Toasts,
  type Toast,
  type ToastKind,
} from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { paymentService } from '../../services/paymentService';
import {
  formatAmount,
  PAYMENT_METHOD_LABELS,
  statusBadgeClass,
  statusLabel,
  type PaymentMethod,
} from '../../types/payment';
import { apiMessage } from '../../utils/apiMessage';

export function TransactionDetailPage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { hasAnyRole } = useAuth();
  const canCancel = hasAnyRole(['admin', 'finance_manager']);

  const [modalOpen, setModalOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  const detailQuery = useQuery({
    queryKey: ['payments', 'transaction', id],
    queryFn: () => paymentService.transaction(id!),
    enabled: !!id,
  });
  const detail = detailQuery.data;
  const transaction = detail?.transaction;

  const pushToast = (kind: ToastKind, message: string): void => {
    toastId.current += 1;
    setToasts((previous) => [...previous, { id: toastId.current, kind, message }]);
  };

  const confirmCancel = async (): Promise<void> => {
    if (!id || reason.trim().length < 10) {
      setErrorMessage('Le motif doit contenir au moins 10 caractères.');
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await paymentService.cancel(id, reason.trim());
      pushToast('success', `Transaction ${result.transaction.transaction_ref} annulée.`);
      setModalOpen(false);
      setReason('');
      await detailQuery.refetch();
    } catch (error) {
      setErrorMessage(apiMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  const methodLabel = (value: string | null): string =>
    value && value in PAYMENT_METHOD_LABELS
      ? PAYMENT_METHOD_LABELS[value as PaymentMethod]
      : value ?? '—';

  return (
    <PageShell
      title="Détail de la transaction"
      subtitle={transaction?.transaction_ref ?? 'Chargement…'}
      actions={
        <Link to="/payments" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">
          Retour aux paiements
        </Link>
      }
    >
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((item) => item.id !== id))} />
      {detailQuery.isLoading && <Spinner />}
      {detailQuery.isError && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {apiMessage(detailQuery.error)}
        </p>
      )}

      {transaction && (
        <>
          {transaction.status === 'cancelled' && (
            <section className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
              <h2 className="text-base font-semibold">Transaction annulée</h2>
              <p className="mt-1">
                Motif : {transaction.cancellation_reason ?? '—'}<br />
                Le {transaction.cancelled_at ? new Date(transaction.cancelled_at).toLocaleString('fr-FR') : '—'}
                {transaction.cancelled_by_name ? ` par ${transaction.cancelled_by_name}` : ''}
              </p>
              <p className="mt-1">Les allocations sont conservées pour l’historique ; aucun montant n’est compté.</p>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-mono text-lg font-semibold text-slate-900">{transaction.transaction_ref}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {new Date(transaction.created_at).toLocaleString('fr-FR')} ·{' '}
                  {transaction.payment_type_label} · {transaction.mode === 'collective' ? 'Collectif' : 'Individuel'}
                </p>
              </div>
              <span className={`rounded-full px-3 py-1 text-sm font-semibold ${statusBadgeClass(transaction.status)}`}>
                {statusLabel(transaction.status)}
              </span>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500">Montant total</p>
                <p className="mt-1 text-xl font-bold text-slate-900">{formatAmount(transaction.total_amount)}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500">Participants</p>
                <p className="mt-1 text-xl font-bold text-slate-900">{transaction.participant_count}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500">Pays</p>
                <p className="mt-1 text-sm text-slate-800">{transaction.country.name ?? '—'}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500">Devise</p>
                <p className="mt-1 text-sm text-slate-800">{transaction.currency}</p>
              </div>
            </div>
            <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2">
              <p><span className="text-slate-500">Méthode :</span> {methodLabel(transaction.payment_method)}</p>
              <p><span className="text-slate-500">Référence externe :</span> {transaction.external_reference ?? '—'}</p>
              <p><span className="text-slate-500">Créé par :</span> {transaction.created_by_name ?? '—'}</p>
              <p className="sm:col-span-2"><span className="text-slate-500">Notes :</span> {transaction.notes ?? '—'}</p>
            </div>
          </section>

          {transaction.mode === 'collective' && detail.allocations.length > 0 && (
            <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="text-lg font-semibold text-slate-900">Allocations ({detail.allocations.length})</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Membre</th>
                      <th className="px-4 py-2">ID</th>
                      <th className="px-4 py-2 text-right">Montant</th>
                      <th className="px-4 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.allocations.map((allocation) => (
                      <tr key={allocation.id} className="border-t border-slate-100">
                        <td className="px-4 py-2">{allocation.first_name} {allocation.last_name}</td>
                        <td className="px-4 py-2 font-mono text-xs">{allocation.member_code}</td>
                        <td className="px-4 py-2 text-right">{formatAmount(allocation.amount)}</td>
                        <td className="px-4 py-2">
                          <Link
                            to={`/payments/member/${allocation.member_id}`}
                            className="text-orange-700 hover:underline"
                          >
                            Fiche membre
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {transaction.status === 'validated' && (
            <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <button
                type="button"
                onClick={() => {
                  if (transaction.mode === 'collective') {
                    navigate(`/receipts/collective/${transaction.id}`);
                    return;
                  }
                  const member = detail.allocations[0]?.member_id;
                  navigate(
                    `/receipts/generate?transaction_id=${encodeURIComponent(transaction.id)}${member ? `&member_id=${encodeURIComponent(member)}` : ''}`,
                  );
                }}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
              >
                Générer les reçus
              </button>
              <Link
                to={`/receipts/list?transaction_id=${encodeURIComponent(transaction.id)}`}
                className="text-sm font-semibold text-orange-700 hover:underline"
              >
                Voir les reçus émis →
              </Link>
              {transaction.has_issued_receipts === true && (
                <p className="text-sm text-amber-700">
                  Des reçus sont déjà émis : annulez-les avant d’annuler la transaction.
                </p>
              )}
            </div>
          )}

          {errorMessage && (
            <p className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{errorMessage}</p>
          )}

          {canCancel && transaction.status === 'validated' && (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={transaction.has_issued_receipts === true}
                onClick={() => {
                  setErrorMessage(null);
                  setModalOpen(true);
                }}
                className="rounded-lg border border-rose-300 bg-white px-4 py-2 text-sm font-semibold text-rose-700 disabled:cursor-not-allowed disabled:border-slate-300 disabled:text-slate-400"
              >
                Annuler la transaction
              </button>
              {transaction.has_issued_receipts === true && (
                <p className="text-sm text-amber-700">
                  Annulation bloquée : des reçus émis sont liés.
                </p>
              )}
            </div>
          )}
        </>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Annuler la transaction</h2>
            <p className="mt-2 text-sm text-slate-600">
              Aucune ligne ne sera supprimée : la transaction passera en statut « annulée » et
              l’historique des allocations sera conservé.
            </p>
            <textarea
              className="mt-4 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              rows={3}
              placeholder="Motif (10 caractères minimum)"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Retour
              </button>
              <button
                type="button"
                disabled={submitting || reason.trim().length < 10}
                onClick={() => void confirmCancel()}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300"
              >
                {submitting ? 'Annulation…' : 'Confirmer l’annulation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
