import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { receiptService } from '../../services/receiptService';
import { formatAmount } from '../../types/payment';
import {
  receiptStatusClass,
  receiptStatusLabel,
  type ReceiptDTO,
  type ReceiptListParams,
  type ReceiptStatus,
} from '../../types/receipt';
import { apiMessage } from '../../utils/apiMessage';

const PAGE_SIZE = 25;

export function ReceiptsListPage(): React.JSX.Element {
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [status, setStatus] = useState<ReceiptStatus | ''>(
    (searchParams.get('status') as ReceiptStatus | null) ?? '',
  );
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [transactionId, setTransactionId] = useState(searchParams.get('transaction_id') ?? '');
  const [page, setPage] = useState(1);

  const query: ReceiptListParams = {
    search: search || undefined,
    status: status || undefined,
    from_date: fromDate || undefined,
    to_date: toDate || undefined,
    transaction_id: transactionId || undefined,
    page,
    page_size: PAGE_SIZE,
  };

  const listQuery = useQuery({
    queryKey: ['receipts', 'list', query],
    queryFn: () => receiptService.list(query),
  });

  const applyFilters = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setPage(1);
    void listQuery.refetch();
  };

  const receipts: ReceiptDTO[] = listQuery.data?.data ?? [];
  const total = listQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <PageShell
      title="Historique des reçus"
      subtitle="Recherche par numéro, participant, transaction, statut ou période"
      actions={<Link to="/receipts" className="text-sm font-semibold text-orange-700">← Reçus</Link>}
    >
      <form onSubmit={applyFilters} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm text-slate-700">
          Recherche
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="N° reçu, ID ou nom"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm text-slate-700">
          Statut
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as ReceiptStatus | '')}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Tous</option>
            <option value="issued">Émis</option>
            <option value="cancelled">Annulé</option>
          </select>
        </label>
        <label className="text-sm text-slate-700">
          Du
          <input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </label>
        <label className="text-sm text-slate-700">
          Au
          <input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </label>
        <label className="text-sm text-slate-700 lg:col-span-3">
          Transaction (UUID, facultatif)
          <input
            value={transactionId}
            onChange={(event) => setTransactionId(event.target.value)}
            placeholder="00000000-0000-0000-0000-000000000000"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <div className="flex items-end">
          <button type="submit" className="w-full rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700">
            Filtrer
          </button>
        </div>
      </form>

      {listQuery.isLoading && (
        <p className="mt-5 text-sm text-slate-500"><Spinner label="Chargement des reçus…" /></p>
      )}
      {listQuery.isError && (
        <p className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {apiMessage(listQuery.error)}
        </p>
      )}

      {!listQuery.isLoading && !listQuery.isError && (
        <>
          <p className="mt-5 text-sm text-slate-500">{total} reçu{total > 1 ? 's' : ''} trouvé{total > 1 ? 's' : ''}</p>
          <div className="mt-3 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">N° Reçu</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Membre</th>
                  <th className="px-4 py-3">Types</th>
                  <th className="px-4 py-3">Total</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {receipts.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">Aucun reçu pour ces critères.</td></tr>
                )}
                {receipts.map((receipt) => (
                  <tr key={receipt.id} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/receipts/${receipt.id}`} className="font-mono font-semibold text-orange-700 hover:underline">
                        {receipt.receipt_number}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {new Date(receipt.issued_at).toLocaleString('fr-FR', { timeZone: 'Africa/Algiers', dateStyle: 'short', timeStyle: 'short' })}
                    </td>
                    <td className="px-4 py-3">
                      {receipt.member
                        ? `${receipt.member.member_id} — ${receipt.member.first_name} ${receipt.member.last_name}`
                        : 'Délégation (global)'}
                    </td>
                    <td className="px-4 py-3">{receipt.type.label}</td>
                    <td className="px-4 py-3 font-semibold">{formatAmount(receipt.total_amount)}</td>
                    <td className="px-4 py-3">
                      <span className={`rounded px-2 py-1 text-xs font-semibold ${receiptStatusClass(receipt.status)}`}>
                        {receiptStatusLabel(receipt.status)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-3">
                        <Link to={`/receipts/${receipt.id}`} className="font-semibold text-orange-700 hover:underline">Voir</Link>
                        <button
                          type="button"
                          onClick={() => void receiptService.downloadPdf(receipt.id).catch(() => undefined)}
                          className="font-semibold text-slate-700 hover:underline"
                        >
                          PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-center gap-3 text-sm">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((value) => Math.max(1, value - 1))}
                className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-50"
              >
                ← Précédent
              </button>
              <span className="text-slate-600">Page {page} / {totalPages}</span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
                className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-50"
              >
                Suivant →
              </button>
            </div>
          )}
        </>
      )}
    </PageShell>
  );
}
