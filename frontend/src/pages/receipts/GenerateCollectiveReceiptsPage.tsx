import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { paymentService } from '../../services/paymentService';
import { receiptService } from '../../services/receiptService';
import {
  formatAmount,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
} from '../../types/payment';
import type { GenerateCollectiveResponse, ReceiptScope } from '../../types/receipt';
import { apiErrorCode, apiErrorData, apiMessage } from '../../utils/apiMessage';

interface ExistingReceipt {
  id: string;
  receipt_number: string;
  member_id: string | null;
}

export function GenerateCollectiveReceiptsPage(): React.JSX.Element {
  const { txId = '' } = useParams();
  const transactionQuery = useQuery({
    queryKey: ['payments', 'transaction', txId],
    queryFn: () => paymentService.transaction(txId),
    enabled: !!txId,
  });
  const transaction = transactionQuery.data?.transaction;
  const allocations = transactionQuery.data?.allocations ?? [];

  const [scope, setScope] = useState<ReceiptScope>('both');
  const [reissue, setReissue] = useState(false);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [existing, setExisting] = useState<ExistingReceipt[]>([]);
  const [result, setResult] = useState<GenerateCollectiveResponse | null>(null);

  const transactionReceiptsLink = `/receipts/list?transaction_id=${encodeURIComponent(txId)}`;

  const generate = async (): Promise<void> => {
    setSubmitting(true);
    setErrorMessage(null);
    setExisting([]);
    try {
      const response = await receiptService.generateCollective(
        {
          transaction_id: txId,
          scope,
          notes: notes.trim() || undefined,
        },
        reissue,
      );
      setResult(response);
    } catch (error) {
      if (apiErrorCode(error) === 'receipt_already_issued') {
        const data = apiErrorData<{ receipts?: ExistingReceipt[] }>(error);
        setExisting(data?.receipts ?? []);
        setErrorMessage('Des reçus émis existent déjà. Utilisez la réimpression contrôlée si nécessaire.');
      } else {
        setErrorMessage(apiMessage(error));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const generatedIds = [
    ...(result?.global ? [result.global.id] : []),
    ...(result?.per_member.map((item) => item.id) ?? []),
  ];

  return (
    <PageShell
      title="Reçus collectifs"
      subtitle="Reçu global, reçus individuels, ou les deux"
      actions={<Link to={transactionReceiptsLink} className="text-sm font-semibold text-orange-700">Reçus de cette transaction →</Link>}
    >
      {errorMessage && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          <p>{errorMessage}</p>
          {existing.length > 0 && (
            <ul className="mt-2 list-disc pl-5">
              {existing.map((receipt) => (
                <li key={receipt.id}>
                  <Link className="underline" to={`/receipts/${receipt.id}`}>
                    {receipt.receipt_number}
                  </Link>{' '}
                  — {receipt.member_id ? 'individuel' : 'global'}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {transactionQuery.isLoading && (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          <Spinner label="Chargement de la transaction…" />
        </p>
      )}
      {transactionQuery.isError && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {apiMessage(transactionQuery.error)}
        </p>
      )}

      {transaction && (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">Transaction</h2>
            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-slate-500">Référence</dt><dd className="font-mono font-semibold">{transaction.transaction_ref}</dd></div>
              <div><dt className="text-slate-500">Type</dt><dd>{transaction.payment_type_label}</dd></div>
              <div><dt className="text-slate-500">Pays</dt><dd>{transaction.country.name ?? '—'}</dd></div>
              <div><dt className="text-slate-500">Mode</dt><dd>{transaction.mode === 'collective' ? 'Collectif' : 'Individuel'}</dd></div>
              <div><dt className="text-slate-500">Total payé</dt><dd className="font-semibold">{formatAmount(transaction.total_amount)}</dd></div>
              <div><dt className="text-slate-500">Participants</dt><dd>{allocations.length}</dd></div>
              <div>
                <dt className="text-slate-500">Méthode</dt>
                <dd>{transaction.payment_method ? (PAYMENT_METHOD_LABELS[transaction.payment_method as PaymentMethod] ?? transaction.payment_method) : '—'}</dd>
              </div>
              <div><dt className="text-slate-500">Statut</dt><dd>{transaction.status === 'validated' ? 'Validée' : 'Annulée'}</dd></div>
            </dl>
          </section>

          {transaction.mode !== 'collective' || transaction.status !== 'validated' ? (
            <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              Cette transaction ne permet pas de générer de reçus collectifs (mode ou statut invalide).
            </p>
          ) : (
            <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900">Portée des reçus</h2>
              <div className="mt-3 space-y-2">
                {([
                  ['global', 'Reçu global pour le responsable de la délégation (1 PDF listant tous les membres).'],
                  ['per_member', 'Reçu individuel par participant (1 PDF par membre).'],
                  ['both', 'Les deux : 1 reçu global + 1 reçu par participant.'],
                ] as Array<[ReceiptScope, string]>).map(([value, label]) => (
                  <label key={value} className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm">
                    <input
                      type="radio"
                      name="scope"
                      checked={scope === value}
                      onChange={() => setScope(value)}
                      className="mt-1"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <label className="mt-4 flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={reissue} onChange={(event) => setReissue(event.target.checked)} />
                Réimprimer (crée de nouveaux reçus sans annuler les anciens)
              </label>
              <label className="mt-4 block text-sm text-slate-700">
                Notes (facultatives)
                <textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <button
                type="button"
                onClick={() => void generate()}
                disabled={submitting}
                className="mt-4 rounded-lg bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {submitting ? 'Génération…' : 'Générer les reçus'}
              </button>
            </section>
          )}
        </>
      )}

      {result && (
        <section className="mt-5 space-y-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
            <h2 className="text-lg font-semibold text-emerald-900">Reçus générés</h2>
            <p className="mt-1 text-sm text-emerald-800">
              {result.global ? '1 reçu global' : ''}
              {result.global && result.per_member.length > 0 ? ' + ' : ''}
              {result.per_member.length} reçu{result.per_member.length > 1 ? 's' : ''} individuel
              {result.per_member.length > 1 ? 's' : ''}
            </p>
          </div>
          {result.warnings?.map((warning) => (
            <p key={warning} className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{warning}</p>
          ))}
          {result.global && (
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="font-mono text-lg font-bold text-slate-900">{result.global.receipt_number}</p>
              <p className="mt-1 text-sm text-slate-500">Reçu global — délégation</p>
              <div className="mt-3 flex gap-2">
                <Link to={`/receipts/${result.global.id}`} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700">Voir le détail</Link>
                <button type="button" onClick={() => void receiptService.downloadPdf(result.global!.id).catch(() => undefined)} className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-semibold text-white">Voir PDF</button>
              </div>
            </article>
          )}
          {result.per_member.length > 0 && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr><th className="px-4 py-3">N° reçu</th><th className="px-4 py-3">Participant</th><th className="px-4 py-3">Montant</th><th className="px-4 py-3">Actions</th></tr>
                </thead>
                <tbody>
                  {result.per_member.map((receipt) => (
                    <tr key={receipt.id} className="border-t border-slate-100">
                      <td className="px-4 py-3 font-mono font-semibold">{receipt.receipt_number}</td>
                      <td className="px-4 py-3">{receipt.member.member_id} — {receipt.member.first_name} {receipt.member.last_name}</td>
                      <td className="px-4 py-3">{formatAmount(receipt.amount)}</td>
                      <td className="px-4 py-3">
                        <button type="button" onClick={() => void receiptService.downloadPdf(receipt.id).catch(() => undefined)} className="text-sm font-semibold text-orange-700 hover:underline">PDF</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {generatedIds.length > 0 && (
            <button
              type="button"
              onClick={() => void receiptService.downloadArchive(generatedIds).catch(() => undefined)}
              className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-800"
            >
              Tout télécharger (ZIP)
            </button>
          )}
        </section>
      )}
    </PageShell>
  );
}
