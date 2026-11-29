import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { receiptService } from '../../services/receiptService';
import { formatAmount } from '../../types/payment';
import {
  receiptStatusLabel,
  type ReceiptDTO,
} from '../../types/receipt';
import { apiMessage } from '../../utils/apiMessage';

const PRINT_STYLES = `
  @media print {
    body { background: #fff !important; }
    .receipt-toolbar, .receipt-nav { display: none !important; }
    .receipt-sheet {
      box-shadow: none !important;
      border: none !important;
      margin: 0 !important;
      page-break-after: always;
      break-after: page;
    }
    .receipt-sheet:last-child { page-break-after: auto; break-after: auto; }
    @page { size: A4; margin: 14mm; }
  }
`;

function ReceiptSheet({ receipt }: { receipt: ReceiptDTO }): React.JSX.Element {
  return (
    <article className="receipt-sheet mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-10 shadow-sm">
      <header className="border-b-2 border-orange-500 pb-5 text-center">
        <p className="text-lg font-bold tracking-wide text-slate-900">KYOKUSHIN EVENT MANAGER</p>
        <p className="text-sm text-slate-600">Compétition Africaine de Kyokushin Kai</p>
        <p className="text-xs italic text-slate-500">Alger, Décembre 2026</p>
      </header>

      <h1 className="mt-7 text-center text-2xl font-bold text-slate-900">REÇU N° {receipt.receipt_number}</h1>
      <p className="mt-1 text-center text-xs text-slate-500">
        Date : {new Date(receipt.issued_at).toLocaleString('fr-FR', { timeZone: 'Africa/Algiers', dateStyle: 'short', timeStyle: 'short' })} (Africa/Algiers)
      </p>
      {receipt.status === 'cancelled' && (
        <p className="mt-3 text-center text-sm font-bold text-rose-700">
          ANNULÉ — {receipt.cancellation_reason ?? 'motif non renseigné'}
        </p>
      )}

      <section className="mt-7">
        <h2 className="text-xs font-bold uppercase tracking-wider text-orange-600">
          {receipt.member ? 'Participant' : 'Reçu collectif global'}
        </h2>
        {receipt.member ? (
          <div className="mt-2 text-sm text-slate-700">
            <p className="text-base font-bold uppercase">
              {receipt.member.first_name} {receipt.member.last_name}
            </p>
            <p>ID : {receipt.member.member_id} | Pays : {receipt.member.country?.name ?? '—'} ({receipt.member.country?.iso2 ?? '—'}) | Rôle : {receipt.member.role}</p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-slate-600">Délégation représentée par le responsable de la transaction collective.</p>
        )}
      </section>

      <section className="mt-7">
        <h2 className="text-xs font-bold uppercase tracking-wider text-orange-600">Détail</h2>
        <table className="mt-2 w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-300 text-xs uppercase text-slate-500">
              <th className="py-2">Type / prestation</th>
              <th className="py-2 text-right">Montant reçu</th>
            </tr>
          </thead>
          <tbody>
            {receipt.lines.map((line, index) => (
              <tr key={`${line.label}-${index}`} className="border-b border-slate-100">
                <td className="py-2">{line.label}</td>
                <td className="py-2 text-right">{formatAmount(line.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {receipt.participants.length > 0 && (
          <table className="mt-4 w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-300 text-slate-500">
                <th className="py-1">ID</th><th className="py-1">Nom</th><th className="py-1 text-right">Montant attribué</th>
              </tr>
            </thead>
            <tbody>
              {receipt.participants.map((participant) => (
                <tr key={`${participant.code}-${participant.name}`} className="border-b border-slate-100">
                  <td className="py-1">{participant.code}</td>
                  <td className="py-1">{participant.name}</td>
                  <td className="py-1 text-right">{formatAmount(participant.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="mt-6 flex justify-end gap-6 text-sm">
        <p className="font-bold">TOTAL PAYÉ : {formatAmount(receipt.total_amount)}</p>
        {receipt.total_remaining > 0 && (
          <p className="font-bold text-amber-700">Reste dû : {formatAmount(receipt.total_remaining)}</p>
        )}
      </div>

      <section className="mt-6 space-y-1 text-xs text-slate-600">
        <p>Réf. transaction : {receipt.transaction_ref}</p>
        <p>Mode : {receipt.mode === 'collective' ? 'collectif' : 'individuel'}{receipt.payment_method ? ` | Méthode : ${receipt.payment_method}` : ''}</p>
        {receipt.issued_by_name && <p>Encaissé par : {receipt.issued_by_name}</p>}
        {receipt.notes && <p>Notes : {receipt.notes}</p>}
        <p>Statut : {receiptStatusLabel(receipt.status)}</p>
      </section>

      <footer className="mt-10 border-t border-slate-300 pt-4 text-center text-[11px] italic text-slate-500">
        Ce reçu est généré électroniquement. Toute reproduction sans annulation préalable est frauduleuse.
      </footer>
    </article>
  );
}

export function ReceiptPrintPage(): React.JSX.Element {
  const { id = '' } = useParams();
  const [searchParams] = useSearchParams();
  const idsParam = searchParams.get('ids');
  const ids = idsParam
    ? idsParam.split(',').map((value) => value.trim()).filter(Boolean)
    : [id];

  const printQuery = useQuery({
    queryKey: ['receipts', 'print', ids],
    queryFn: () => Promise.all(ids.map((value) => receiptService.get(value))),
    enabled: ids.length > 0,
  });

  return (
    <>
      <style>{PRINT_STYLES}</style>
      <PageShell
        title="Impression des reçus"
        subtitle="Vue optimisée A4 — une page par reçu"
        actions={<Link className="receipt-nav text-sm font-semibold text-orange-700" to="/receipts/list">← Historique</Link>}
      >
        <div className="receipt-toolbar mb-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
          >
            Imprimer
          </button>
          <button
            type="button"
            onClick={() => void receiptService.downloadPdf(printQuery.data?.[0]?.id ?? id).catch(() => undefined)}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Télécharger PDF
          </button>
          {ids.length > 1 && (
            <button
              type="button"
              onClick={() => void receiptService.downloadArchive((printQuery.data ?? []).map((receipt) => receipt.id)).catch(() => undefined)}
              className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-800"
            >
              Tout télécharger (ZIP)
            </button>
          )}
        </div>

        {printQuery.isLoading && (
          <p className="text-sm text-slate-500"><Spinner label="Préparation de l’impression…" /></p>
        )}
        {printQuery.isError && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {apiMessage(printQuery.error)}
          </p>
        )}
        <div className="space-y-8">
          {(printQuery.data ?? []).map((receipt) => (
            <ReceiptSheet key={receipt.id} receipt={receipt} />
          ))}
        </div>
      </PageShell>
    </>
  );
}
