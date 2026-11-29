import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { memberService } from '../../services/memberService';
import { paymentService } from '../../services/paymentService';
import { receiptService } from '../../services/receiptService';
import { MEMBER_ROLE_LABELS, type MemberDTO } from '../../types/member';
import {
  formatAmount,
  PAYMENT_TYPE_LABELS,
  statusBadgeClass,
  statusLabel,
  type MemberPaymentStatusDTO,
} from '../../types/payment';
import {
  RECEIPT_TYPE_CODES,
  type GeneratedReceipt,
  type GenerateReceiptResponse,
} from '../../types/receipt';
import type { PaymentCode } from '../../types/participant';
import { apiErrorCode, apiErrorData, apiMessage } from '../../utils/apiMessage';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function GenerateReceiptPage(): React.JSX.Element {
  const [searchParams] = useSearchParams();
  const memberPrefill = searchParams.get('member_id');
  const transactionPrefill = searchParams.get('transaction_id');

  const countriesQuery = useQuery({
    queryKey: ['members', 'countries'],
    queryFn: memberService.countries,
  });

  const [mode, setMode] = useState<'id' | 'country'>('id');
  const [searchTerm, setSearchTerm] = useState('');
  const [results, setResults] = useState<MemberDTO[]>([]);
  const [searching, setSearching] = useState(false);
  const [countryId, setCountryId] = useState<number | ''>('');
  const [countryMembers, setCountryMembers] = useState<MemberDTO[]>([]);
  const [selectedMember, setSelectedMember] = useState<MemberDTO | null>(null);
  const [statuses, setStatuses] = useState<Map<PaymentCode, MemberPaymentStatusDTO>>(new Map());
  const [loadingStatuses, setLoadingStatuses] = useState(false);
  const [checked, setChecked] = useState<PaymentCode[]>([]);
  const [notes, setNotes] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string[]>([]);
  const [result, setResult] = useState<GenerateReceiptResponse | null>(null);

  useEffect(() => {
    if (!memberPrefill) return;
    memberService
      .getById(memberPrefill, UUID_PATTERN.test(memberPrefill) ? undefined : 'member_id')
      .then((response) => setSelectedMember(response.member))
      .catch(() => setErrorMessage('Participant pré-rempli introuvable.'));
  }, [memberPrefill]);

  useEffect(() => {
    if (!selectedMember) {
      setStatuses(new Map());
      setChecked([]);
      return;
    }
    setLoadingStatuses(true);
    setErrorMessage(null);
    paymentService
      .history(selectedMember.id)
      .then((response) => {
        const map = new Map<PaymentCode, MemberPaymentStatusDTO>();
        for (const item of response.summary.by_type) map.set(item.payment_type, item);
        setStatuses(map);
        setChecked(
          RECEIPT_TYPE_CODES.filter((code) => {
            const status = map.get(code)?.status;
            return status === 'paid' || status === 'partial';
          }),
        );
      })
      .catch((error: unknown) => setErrorMessage(apiMessage(error)))
      .finally(() => setLoadingStatuses(false));
  }, [selectedMember]);

  useEffect(() => {
    if (mode !== 'country' || countryId === '') return;
    memberService
      .list({ country_id: Number(countryId), page_size: 200 })
      .then((response) => setCountryMembers(response.data))
      .catch(() => setCountryMembers([]));
  }, [mode, countryId]);

  const searchMembers = async (): Promise<void> => {
    setSearching(true);
    setErrorMessage(null);
    try {
      const response = await memberService.list({ search: searchTerm || undefined, page_size: 30 });
      setResults(response.data);
    } catch (error) {
      setErrorMessage(apiMessage(error));
    } finally {
      setSearching(false);
    }
  };

  const toggle = (code: PaymentCode): void => {
    setChecked((previous) =>
      previous.includes(code) ? previous.filter((item) => item !== code) : [...previous, code],
    );
  };

  const openConfirmation = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setErrorMessage(null);
    setErrorDetails([]);
    if (!selectedMember) {
      setErrorMessage('Sélectionnez un participant.');
      return;
    }
    if (checked.length === 0) {
      setErrorMessage('Cochez au moins une prestation payée.');
      return;
    }
    setConfirming(true);
  };

  const confirmGeneration = async (): Promise<void> => {
    if (!selectedMember) return;
    setSubmitting(true);
    setErrorMessage(null);
    setErrorDetails([]);
    try {
      const response = await receiptService.generate({
        member_id: selectedMember.id,
        payment_type_codes: checked,
        transaction_ids: transactionPrefill ? [transactionPrefill] : undefined,
        notes: notes.trim() || undefined,
      });
      setResult(response);
      setConfirming(false);
    } catch (error) {
      const code = apiErrorCode(error);
      const data = apiErrorData<{ messages?: string[] }>(error);
      setErrorDetails(code === 'no_payable_types' ? (data?.messages ?? []) : []);
      setErrorMessage(apiMessage(error));
      setConfirming(false);
    } finally {
      setSubmitting(false);
    }
  };

  const included = checked
    .map((code) => ({ code, status: statuses.get(code) }))
    .filter((item) => item.status !== undefined);
  const hasPartial = included.some((item) => item.status?.status === 'partial');

  const renderMemberCard = (member: MemberDTO): React.JSX.Element => (
    <button
      key={member.id}
      type="button"
      onClick={() => {
        setSelectedMember(member);
        setResult(null);
      }}
      className={`w-full rounded-xl border p-3 text-left text-sm transition hover:border-orange-300 hover:bg-orange-50 ${
        selectedMember?.id === member.id
          ? 'border-orange-400 bg-orange-50'
          : 'border-slate-200 bg-white'
      }`}
    >
      <span className="font-semibold text-slate-900">
        {member.member_id} — {member.first_name} {member.last_name}
      </span>
      <span className="ml-2 text-xs text-slate-500">
        {member.country?.name ?? 'Pays inconnu'} · {MEMBER_ROLE_LABELS[member.role]}
      </span>
    </button>
  );

  return (
    <PageShell
      title="Générer un reçu individuel"
      subtitle="Un reçu par transaction payée — prestations non payées exclues"
      actions={<Link to="/receipts" className="text-sm font-semibold text-orange-700">← Reçus</Link>}
    >
      {errorMessage && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          <p>{errorMessage}</p>
          {errorDetails.length > 0 && (
            <ul className="mt-2 list-disc pl-5">
              {errorDetails.map((message) => <li key={message}>{message}</li>)}
            </ul>
          )}
        </div>
      )}

      {result ? (
        <section className="space-y-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
            <h2 className="text-lg font-semibold text-emerald-900">
              {result.receipts.length} reçu{result.receipts.length > 1 ? 's' : ''} généré
              {result.receipts.length > 1 ? 's' : ''}
            </h2>
            <p className="mt-1 text-sm text-emerald-800">
              Un reçu a été créé par transaction contribuant aux prestations sélectionnées.
            </p>
          </div>
          {result.excluded.length > 0 && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Exclus : {result.excluded.map((item) => `${item.code} (${item.reason})`).join(', ')}
            </p>
          )}
          {result.warnings?.map((warning) => (
            <p key={warning} className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              {warning}
            </p>
          ))}
          {result.receipts.map((receipt: GeneratedReceipt) => (
            <article key={receipt.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-mono text-lg font-bold text-slate-900">{receipt.receipt_number}</p>
                  <p className="mt-1 text-xs text-slate-500">Réf. transaction : {receipt.transaction_ref}</p>
                </div>
                <p className="text-lg font-semibold text-slate-900">{formatAmount(receipt.total_amount)}</p>
              </div>
              <p className="mt-3 text-sm text-slate-600">
                {receipt.types.map((type) => type.label).join(' · ')}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link
                  to={`/receipts/${receipt.id}`}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Voir le détail
                </Link>
                <button
                  type="button"
                  onClick={() => void receiptService.downloadPdf(receipt.id).catch(() => undefined)}
                  className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-semibold text-white hover:bg-orange-700"
                >
                  Voir PDF
                </button>
              </div>
            </article>
          ))}
          {result.receipts.length > 1 && (
            <Link
              to={`/receipts/${result.receipts[0]!.id}/print?ids=${result.receipts.map((item) => item.receipt_number).join(',')}`}
              className="inline-block rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-800"
            >
              Tout imprimer ({result.receipts.length} pages)
            </Link>
          )}
        </section>
      ) : (
        <form onSubmit={openConfirmation} className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">1. Participant</h2>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => setMode('id')}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${mode === 'id' ? 'bg-orange-600 text-white' : 'border border-slate-300 text-slate-600'}`}
              >
                Par ID / recherche
              </button>
              <button
                type="button"
                onClick={() => setMode('country')}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${mode === 'country' ? 'bg-orange-600 text-white' : 'border border-slate-300 text-slate-600'}`}
              >
                Par pays + nom
              </button>
            </div>

            {mode === 'id' ? (
              <div className="mt-4 flex flex-wrap gap-2">
                <input
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="KYO-001 ou nom"
                  className="min-w-60 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => void searchMembers()}
                  disabled={searching}
                  className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {searching ? 'Recherche…' : 'Rechercher'}
                </button>
              </div>
            ) : (
              <div className="mt-4">
                <select
                  value={countryId}
                  onChange={(event) => {
                    setCountryId(event.target.value === '' ? '' : Number(event.target.value));
                    setCountryMembers([]);
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Choisir un pays…</option>
                  {(countriesQuery.data?.data ?? []).map((country) => (
                    <option key={country.id} value={country.id}>{country.name}</option>
                  ))}
                </select>
              </div>
            )}

            {(mode === 'id' ? results : countryMembers).length > 0 && (
              <div className="mt-3 grid max-h-64 gap-2 overflow-y-auto">
                {(mode === 'id' ? results : countryMembers).map(renderMemberCard)}
              </div>
            )}
            {selectedMember && (
              <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                Sélectionné : <strong>{selectedMember.member_id}</strong> — {selectedMember.first_name}{' '}
                {selectedMember.last_name}
              </p>
            )}
            {transactionPrefill && (
              <p className="mt-2 text-xs text-slate-500">
                Transaction imposée par la fiche paiement : {transactionPrefill}
              </p>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">2. Prestations</h2>
            {!selectedMember ? (
              <p className="mt-3 text-sm text-slate-500">Sélectionnez d’abord un participant.</p>
            ) : loadingStatuses ? (
              <p className="mt-3 text-sm text-slate-500"><Spinner label="Chargement des statuts…" /></p>
            ) : (
              <div className="mt-3 space-y-2">
                {RECEIPT_TYPE_CODES.map((code) => {
                  const status = statuses.get(code);
                  if (!status || status.status === 'not_applicable') return null;
                  const disabled = status.status === 'none';
                  return (
                    <label
                      key={code}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-sm ${
                        disabled ? 'border-slate-200 bg-slate-50 opacity-70' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={checked.includes(code)}
                          disabled={disabled}
                          onChange={() => toggle(code)}
                        />
                        <span className="font-semibold text-slate-800">
                          {PAYMENT_TYPE_LABELS[code]}
                        </span>
                        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${statusBadgeClass(status.status)}`}>
                          {statusLabel(status.status)}
                        </span>
                      </span>
                      <span className="text-xs text-slate-600">
                        Payé : {formatAmount(status.amount_paid)} / attendu :{' '}
                        {formatAmount(status.amount_expected)}
                        {status.status === 'none' && (
                          <span className="ml-2 text-rose-700">
                            Le paiement de la participation {PAYMENT_TYPE_LABELS[code].toLowerCase()} n’a pas encore été effectué.
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            <label className="mt-4 block text-sm text-slate-700">
              Notes (facultatives, imprimées sur le reçu)
              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={2}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </section>

          <button
            type="submit"
            disabled={!selectedMember || checked.length === 0}
            className="rounded-lg bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            Générer le(s) reçu(s)
          </button>
        </form>
      )}

      {confirming && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Confirmer la génération</h2>
            <p className="mt-2 text-sm text-slate-600">
              Participant : {selectedMember?.member_id} — {selectedMember?.first_name}{' '}
              {selectedMember?.last_name}
            </p>
            <ul className="mt-4 space-y-2 text-sm">
              {included.map(({ code, status }) => (
                <li key={code} className="flex justify-between gap-3 rounded-lg bg-slate-50 p-2">
                  <span>{PAYMENT_TYPE_LABELS[code]}</span>
                  <span className="font-semibold">{formatAmount(status!.amount_paid)}</span>
                </li>
              ))}
            </ul>
            {hasPartial && (
              <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                Ce reçu attestera d’un paiement PARTIEL. Le reste dû sera affiché.
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-600"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void confirmGeneration()}
                disabled={submitting}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              >
                {submitting ? 'Génération…' : 'Confirmer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
