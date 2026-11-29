import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { receiptService } from '../../services/receiptService';
import {
  formatAmount,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
} from '../../types/payment';
import {
  receiptStatusClass,
  receiptStatusLabel,
  type ReceiptDTO,
} from '../../types/receipt';
import { apiMessage } from '../../utils/apiMessage';

export function ReceiptDetailPage(): React.JSX.Element {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const { hasAnyRole } = useAuth();
  const canCancel = hasAnyRole(['admin', 'finance_manager']);

  const receiptQuery = useQuery({
    queryKey: ['receipts', 'detail', id],
    queryFn: () => receiptService.get(id),
    enabled: !!id,
  });
  const receipt = receiptQuery.data;

  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const cancelReceipt = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (reason.trim().length < 10) {
      setErrorMessage('Le motif doit contenir au moins 10 caractères.');
      return;
    }
    setCancelling(true);
    setErrorMessage(null);
    try {
      await receiptService.cancel(id, reason.trim());
      setCancelOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['receipts', 'detail', id] });
      await queryClient.invalidateQueries({ queryKey: ['receipts', 'list'] });
    } catch (error) {
      setErrorMessage(apiMessage(error));
    } finally {
      setCancelling(false);
    }
  };

  const methodLabel = (receipt?: ReceiptDTO): string => {
    if (!receipt?.payment_method) return '—';
    return PAYMENT_METHOD_LABELS[receipt.payment_method as PaymentMethod] ?? receipt.payment_method;
  };

  return (
    <PageShell
      title="Détail du reçu"
      subtitle="Consultation, réimpression et annulation traçable"
      actions={<Link to="/receipts/list" className="text-sm font-semibold text-orange-700">← Historique</Link>}
    >
      {receiptQuery.isLoading && (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          <Spinner label="Chargement du reçu…" />
        </p>
      )}
      {receiptQuery.isError && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {apiMessage(receiptQuery.error)}
        </p>
      )}
      {errorMessage && (
        <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{errorMessage}</p>
      )}

      {receipt && (
        <>
          <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div>
              <p className="font-mono text-2xl font-bold text-slate-900">{receipt.receipt_number}</p>
              <p className="mt-1 text-sm text-slate-500">
                Émis le {new Date(receipt.issued_at).toLocaleString('fr-FR', { timeZone: 'Africa/Algiers', dateStyle: 'long', timeStyle: 'short' })}
                {receipt.issued_by_name ? ` par ${receipt.issued_by_name}` : ''}
              </p>
            </div>
            <span className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${receiptStatusClass(receipt.status)}`}>
              {receiptStatusLabel(receipt.status)}
            </span>
          </header>

          {receipt.status === 'cancelled' && (
            <section className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
              <h2 className="font-semibold">Reçu annulé</h2>
              <p className="mt-2">Motif : {receipt.cancellation_reason ?? 'non renseigné'}</p>
              <p>
                Annulé le {receipt.cancelled_at ? new Date(receipt.cancelled_at).toLocaleString('fr-FR', { timeZone: 'Africa/Algiers', dateStyle: 'long', timeStyle: 'short' }) : '—'}
                {receipt.cancelled_by_name ? ` par ${receipt.cancelled_by_name}` : ''}
              </p>
              <p className="mt-2">
                Le PDF original est conservé ; toute réimpression porte un filigrane « ANNULÉ ».
                L’annulation du reçu n’annule pas la transaction.
              </p>
            </section>
          )}

          <section className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Bénéficiaire</h2>
              {receipt.member ? (
                <div className="mt-3 space-y-1 text-sm text-slate-700">
                  <p className="font-semibold">{receipt.member.first_name} {receipt.member.last_name}</p>
                  <p>ID : {receipt.member.member_id}</p>
                  <p>Pays : {receipt.member.country?.name ?? '—'} ({receipt.member.country?.iso2 ?? '—'})</p>
                  <p>Rôle : {receipt.member.role}</p>
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-700">Reçu collectif global — délégation</p>
              )}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Transaction</h2>
              <div className="mt-3 space-y-1 text-sm text-slate-700">
                <p className="font-mono font-semibold">{receipt.transaction_ref}</p>
                <p>Type : {receipt.type.label}</p>
                <p>Mode : {receipt.mode === 'collective' ? 'collectif' : 'individuel'}</p>
                <p>Méthode : {methodLabel(receipt)}</p>
                {receipt.external_reference && <p>Réf. externe : {receipt.external_reference}</p>}
                {receipt.notes && <p>Notes : {receipt.notes}</p>}
                <Link to={`/payments/transactions/${receipt.transaction_id}`} className="inline-block pt-1 font-semibold text-orange-700 hover:underline">
                  Voir la transaction →
                </Link>
              </div>
            </div>
          </section>

          <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Détail des prestations</h2>
            <table className="mt-3 w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr><th className="py-2">Type</th><th className="py-2 text-right">Montant reçu</th><th className="py-2 text-right">Reste dû</th></tr>
              </thead>
              <tbody>
                {receipt.lines.map((line, index) => (
                  <tr key={`${line.label}-${index}`} className="border-t border-slate-100">
                    <td className="py-2">{line.label}</td>
                    <td className="py-2 text-right font-semibold">{formatAmount(line.amount)}</td>
                    <td className="py-2 text-right text-amber-700">
                      {line.remaining && line.remaining > 0 ? formatAmount(line.remaining) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 flex flex-wrap justify-end gap-6 border-t border-slate-200 pt-4 text-sm">
              <p className="font-semibold">Total payé : {formatAmount(receipt.total_amount)}</p>
              {receipt.total_remaining > 0 && (
                <p className="font-semibold text-amber-700">Reste dû : {formatAmount(receipt.total_remaining)}</p>
              )}
            </div>
            {receipt.participants.length > 0 && (
              <div className="mt-5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Participants ({receipt.participants.length})
                </h3>
                <ul className="mt-2 grid gap-1 text-sm text-slate-700 sm:grid-cols-2">
                  {receipt.participants.map((participant) => (
                    <li key={`${participant.code}-${participant.name}`}>
                      {participant.code} — {participant.name} ({formatAmount(participant.amount)})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void receiptService.downloadPdf(receipt.id).catch(() => undefined)}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
            >
              Télécharger PDF
            </button>
            <Link
              to={`/receipts/${receipt.id}/print`}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Imprimer
            </Link>
            {canCancel && receipt.status === 'issued' && (
              <button
                type="button"
                onClick={() => setCancelOpen(true)}
                className="rounded-lg border border-rose-300 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50"
              >
                Annuler le reçu
              </button>
            )}
          </div>
        </>
      )}

      {cancelOpen && receipt && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={(event) => void cancelReceipt(event)} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Annuler le reçu {receipt.receipt_number}</h2>
            <p className="mt-2 text-sm text-slate-600">
              Le reçu restera en base avec son motif et sa date. Le PDF original ne sera pas supprimé,
              et la transaction ne sera pas annulée.
            </p>
            <label className="mt-4 block text-sm text-slate-700">
              Motif (10 caractères minimum)
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                minLength={10}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setCancelOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-600">Retour</button>
              <button type="submit" disabled={cancelling} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                {cancelling ? 'Annulation…' : 'Confirmer l’annulation'}
              </button>
            </div>
          </form>
        </div>
      )}
    </PageShell>
  );
}
