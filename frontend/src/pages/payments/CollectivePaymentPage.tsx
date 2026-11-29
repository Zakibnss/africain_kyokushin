import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  PageShell,
  Spinner,
  Toasts,
  type Toast,
  type ToastKind,
} from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { memberService } from '../../services/memberService';
import { paymentService } from '../../services/paymentService';
import { MEMBER_ROLE_LABELS } from '../../types/member';
import type { PaymentCode, PaymentStatusValue } from '../../types/participant';
import {
  formatAmount,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_TYPE_LABELS,
  statusBadgeClass,
  statusLabel,
  type CollectivePaymentRequest,
  type CollectivePaymentResponse,
  type PaymentMethod,
} from '../../types/payment';
import { apiErrorData, apiErrorCode, apiMessage } from '../../utils/apiMessage';

interface ErrorMember {
  member_id?: string;
  member_code?: string;
  reason?: string;
  amount_paid?: number;
  country_id?: number | null;
}

export function CollectivePaymentPage(): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(['admin']);
  const canWrite = hasAnyRole(['admin', 'cashier', 'finance_manager']);

  const typesQuery = useQuery({ queryKey: ['payments', 'types'], queryFn: paymentService.types });
  const countriesQuery = useQuery({ queryKey: ['countries'], queryFn: memberService.countries });
  const types = typesQuery.data?.data ?? [];
  const countries = countriesQuery.data?.data ?? [];

  const [typeCode, setTypeCode] = useState<PaymentCode | ''>('');
  const [countryId, setCountryId] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [price, setPrice] = useState('');
  const [priceTouched, setPriceTouched] = useState(false);
  const [excludeAlreadyPaid, setExcludeAlreadyPaid] = useState(true);
  const [overrideConfirmed, setOverrideConfirmed] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | ''>('');
  const [externalReference, setExternalReference] = useState('');
  const [notes, setNotes] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorMembers, setErrorMembers] = useState<ErrorMember[]>([]);
  const [retryPayload, setRetryPayload] = useState<CollectivePaymentRequest | null>(null);
  const [result, setResult] = useState<CollectivePaymentResponse | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  useEffect(() => {
    if (types.length > 0 && !typeCode) setTypeCode(types[0]!.code);
  }, [types, typeCode]);

  useEffect(() => {
    setSelected(new Set());
    setPriceTouched(false);
    setResult(null);
    setErrorMessage(null);
    setErrorMembers([]);
    setRetryPayload(null);
  }, [countryId, typeCode]);

  const membersQuery = useQuery({
    queryKey: ['payments', 'collective-members', countryId],
    queryFn: () => memberService.list({ country_id: countryId!, page_size: 200 }),
    enabled: countryId !== null,
  });
  const statusQuery = useQuery({
    queryKey: ['payments', 'status', countryId, typeCode],
    queryFn: () =>
      paymentService.status({
        country_id: countryId!,
        payment_type_codes: [typeCode as PaymentCode],
        page_size: 200,
      }),
    enabled: countryId !== null && typeCode !== '',
  });

  const members = membersQuery.data?.data ?? [];
  const statuses = useMemo(
    () => new Map((statusQuery.data?.data ?? []).map((row) => [row.member_id, row])),
    [statusQuery.data],
  );
  const statusOf = (memberId: string): PaymentStatusValue =>
    statuses.get(memberId)?.by_type.find((item) => item.payment_type === typeCode)?.status ?? 'none';
  const expectedOf = (memberId: string): number =>
    statuses.get(memberId)?.by_type.find((item) => item.payment_type === typeCode)?.amount_expected ?? 0;

  const selectedIds = useMemo(() => [...selected], [selected]);
  const suggestedPrice = selectedIds.length > 0 ? expectedOf(selectedIds[0]!) : 0;
  useEffect(() => {
    if (!priceTouched && suggestedPrice > 0) setPrice(String(suggestedPrice));
  }, [suggestedPrice, priceTouched]);

  const total = Math.round((Number(price || 0) * selectedIds.length + Number.EPSILON) * 100) / 100;

  const pushToast = (kind: ToastKind, message: string): void => {
    toastId.current += 1;
    setToasts((previous) => [...previous, { id: toastId.current, kind, message }]);
  };

  const toggleMember = (memberId: string, isPaid: boolean): void => {
    if (isPaid) return;
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  };

  const buildPayload = (exclude: boolean): CollectivePaymentRequest => ({
    payment_type_code: typeCode as PaymentCode,
    country_id: countryId!,
    member_ids: selectedIds,
    price_per_person: Number(price),
    payment_method: paymentMethod || undefined,
    external_reference: externalReference || undefined,
    notes: notes || undefined,
    exclude_already_paid: exclude,
    override_confirmed: overrideConfirmed,
  });

  const openConfirmation = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setErrorMessage(null);
    setErrorMembers([]);
    if (!typeCode || countryId === null || selectedIds.length === 0 || Number(price) <= 0) {
      setErrorMessage('Choisissez un type, un pays, au moins un membre et un prix par personne.');
      return;
    }
    if (!excludeAlreadyPaid && (!isAdmin || !overrideConfirmed || !notes.trim())) {
      setErrorMessage('Inclure des payés exige admin, confirmation et notes non vides.');
      return;
    }
    setConfirming(true);
  };

  const send = async (payload: CollectivePaymentRequest): Promise<void> => {
    setSending(true);
    setErrorMessage(null);
    setErrorMembers([]);
    setRetryPayload(null);
    try {
      const response = await paymentService.collective(payload);
      setResult(response);
      setConfirming(false);
      pushToast('success', `Paiement enregistré — Réf. ${response.transaction.transaction_ref}`);
      await statusQuery.refetch();
    } catch (error) {
      const code = apiErrorCode(error);
      const data = apiErrorData<{ members?: ErrorMember[]; excluded?: ErrorMember[] }>(error);
      const listed = data?.members ?? data?.excluded ?? [];
      setErrorMembers(listed);
      if (code === 'members_already_paid') {
        setErrorMessage('Des membres sont déjà payés. Relancez en excluant les payés ou confirmez l’override admin.');
        setRetryPayload({ ...payload, exclude_already_paid: true, override_confirmed: false });
      } else if (code === 'wrong_country') {
        setErrorMessage('Certains membres n’appartiennent pas au pays sélectionné.');
      } else if (code === 'missing_members') {
        setErrorMessage('Certains membres sont introuvables.');
      } else if (code === 'duplicate_member_ids') {
        setErrorMessage('La sélection contient des doublons.');
      } else if (code === 'no_eligible_members') {
        setErrorMessage('Aucun membre éligible après exclusion des membres déjà payés.');
      } else {
        setErrorMessage(apiMessage(error));
      }
      setConfirming(false);
    } finally {
      setSending(false);
    }
  };

  const reset = (): void => {
    setSelected(new Set());
    setPrice('');
    setPriceTouched(false);
    setResult(null);
    setErrorMessage(null);
    setErrorMembers([]);
    setRetryPayload(null);
  };

  if (!canWrite) {
    return (
      <PageShell title="Paiement collectif">
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          Vous n’avez pas les droits pour enregistrer un paiement.
        </p>
      </PageShell>
    );
  }

  return (
    <PageShell title="Paiement collectif" subtitle="Total recalculé et vérifié côté serveur">
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
      <form onSubmit={(event) => void openConfirmation(event)} className="space-y-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">1. Type et pays</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <select
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={typeCode}
              onChange={(event) => setTypeCode(event.target.value as PaymentCode)}
            >
              {types.map((type) => (
                <option key={type.id} value={type.code}>{type.label}</option>
              ))}
            </select>
            <select
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={countryId ?? ''}
              onChange={(event) => setCountryId(event.target.value ? Number(event.target.value) : null)}
            >
              <option value="">Choisir un pays…</option>
              {countries.map((country) => (
                <option key={country.id} value={country.id}>{country.name} ({country.iso2})</option>
              ))}
            </select>
          </div>
          {(typesQuery.isLoading || countriesQuery.isLoading) && <p className="mt-2"><Spinner /></p>}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-slate-900">2. Participants</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelected(new Set(members.filter((m) => statusOf(m.id) !== 'paid').map((m) => m.id)))}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Tout sélectionner
              </button>
              <button
                type="button"
                onClick={() => setSelected(new Set(members.filter((m) => statusOf(m.id) === 'none').map((m) => m.id)))}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Sélectionner les non-payés
              </button>
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Vider
              </button>
            </div>
          </div>
          {countryId === null ? (
            <p className="mt-3 text-sm text-slate-500">Choisissez d’abord un pays.</p>
          ) : membersQuery.isLoading || statusQuery.isLoading ? (
            <p className="mt-3"><Spinner label="Chargement des participants…" /></p>
          ) : (
            <div className="mt-3 max-h-96 overflow-y-auto rounded-lg border border-slate-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">✓</th>
                    <th className="px-3 py-2">Nom</th>
                    <th className="px-3 py-2">ID</th>
                    <th className="px-3 py-2">Rôle</th>
                    <th className="px-3 py-2">Statut</th>
                    <th className="px-3 py-2 text-right">Reste dû</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => {
                    const status = statusOf(member.id);
                    const expected = expectedOf(member.id);
                    const paid = statuses.get(member.id)?.by_type.find((s) => s.payment_type === typeCode)?.amount_paid ?? 0;
                    const remaining = Math.max(expected - paid, 0);
                    return (
                      <tr key={member.id} className="border-t border-slate-100">
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={selected.has(member.id)}
                            disabled={status === 'paid'}
                            onChange={() => toggleMember(member.id, status === 'paid')}
                          />
                        </td>
                        <td className="px-3 py-2 font-medium">{member.first_name} {member.last_name}</td>
                        <td className="px-3 py-2 font-mono text-xs">{member.member_id}</td>
                        <td className="px-3 py-2">{MEMBER_ROLE_LABELS[member.role]}</td>
                        <td className="px-3 py-2">
                          <span className={`rounded-full px-2 py-1 text-xs font-semibold ${statusBadgeClass(status)}`}>
                            {statusLabel(status)}
                            {status === 'partial' ? ` (reste ${formatAmount(remaining)})` : ''}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right">{status === 'paid' ? '—' : formatAmount(remaining)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {members.length === 0 && (
                <p className="p-4 text-sm text-slate-500">Aucun membre dans ce pays.</p>
              )}
            </div>
          )}
          <p className="sticky bottom-0 mt-3 rounded-lg bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-800">
            {selectedIds.length} sélectionné(s)
          </p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">3. Prix et total</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-slate-700">
              Prix par personne (DZD)
              <input
                type="number"
                min="0.01"
                step="0.01"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                value={price}
                onChange={(event) => {
                  setPriceTouched(true);
                  setPrice(event.target.value);
                }}
              />
            </label>
            <label className="text-sm text-slate-700">
              Méthode de paiement
              <select
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                value={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod | '')}
              >
                <option value="">Optionnel</option>
                {PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>{PAYMENT_METHOD_LABELS[method]}</option>
                ))}
              </select>
            </label>
          </div>
          <input
            className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Référence externe"
            value={externalReference}
            onChange={(event) => setExternalReference(event.target.value)}
          />
          <textarea
            className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            rows={2}
            placeholder="Notes (obligatoires si des membres déjà payés sont inclus)"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
          <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={excludeAlreadyPaid}
              onChange={(event) => setExcludeAlreadyPaid(event.target.checked)}
            />
            Exclure automatiquement les membres déjà payés (défaut)
          </label>
          {!excludeAlreadyPaid && (
            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              {isAdmin ? (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={overrideConfirmed}
                    onChange={(event) => setOverrideConfirmed(event.target.checked)}
                  />
                  Je confirme inclure des membres déjà payés (override admin, notes obligatoires).
                </label>
              ) : (
                'Cette option est réservée aux administrateurs.'
              )}
            </div>
          )}
          <div className="mt-4 rounded-xl bg-slate-900 px-4 py-3 text-white">
            <p className="text-xs uppercase tracking-wide text-slate-300">Total à encaisser</p>
            <p className="mt-1 text-2xl font-bold">
              {selectedIds.length} × {formatAmount(Number(price || 0))} = {formatAmount(total)}
            </p>
            <p className="mt-1 text-xs text-slate-300">
              Le total sera recalculé et vérifié par le serveur.
            </p>
          </div>
        </section>

        {errorMessage && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            <p>{errorMessage}</p>
            {errorMembers.length > 0 && (
              <ul className="mt-2 list-inside list-disc">
                {errorMembers.map((member, index) => (
                  <li key={`${member.member_id ?? 'member'}-${index}`}>
                    {member.member_code ?? member.member_id}
                    {member.reason ? ` — ${member.reason}` : ''}
                    {member.amount_paid !== undefined ? ` — ${formatAmount(member.amount_paid)} payés` : ''}
                  </li>
                ))}
              </ul>
            )}
            {retryPayload && (
              <button
                type="button"
                onClick={() => void send(retryPayload)}
                className="mt-3 rounded-lg border border-rose-300 bg-white px-3 py-2 text-sm font-semibold text-rose-700"
              >
                Relancer en excluant les payés
              </button>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={selectedIds.length === 0 || Number(price) <= 0}
          className="rounded-lg bg-orange-600 px-5 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          Enregistrer le paiement collectif
        </button>
      </form>

      {result && (
        <section className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
          <h2 className="text-lg font-semibold text-emerald-800">Paiement collectif enregistré</h2>
          <p className="mt-1 text-sm text-emerald-900">
            Réf. <span className="font-mono font-semibold">{result.transaction.transaction_ref}</span> ·{' '}
            {result.transaction.participant_count} participants ·{' '}
            {formatAmount(result.transaction.total_amount)}
          </p>
          {result.warning && <p className="mt-2 text-sm text-amber-800">{result.warning}</p>}
          {result.excluded.length > 0 && (
            <details className="mt-3 text-sm text-emerald-900">
              <summary className="cursor-pointer font-semibold">
                Exclus (déjà payés) : {result.excluded.length}
              </summary>
              <ul className="mt-2 list-inside list-disc">
                {result.excluded.map((item) => (
                  <li key={item.member_id}>{item.member_code} — {item.reason}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              to={`/payments/transactions/${result.transaction.id}`}
              className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-sm font-semibold text-emerald-800"
            >
              Voir la transaction
            </Link>
            <button
              type="button"
              disabled
              title="Disponible en Phase 6"
              className="cursor-not-allowed rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-500"
            >
              Générer les reçus (Phase 6)
            </button>
            <button
              type="button"
              onClick={reset}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700"
            >
              Nouveau paiement collectif
            </button>
          </div>
        </section>
      )}

      {confirming && typeCode && countryId !== null && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Confirmer le paiement collectif</h2>
            <p className="mt-3 text-sm text-slate-700">
              {selectedIds.length} participant(s) · {PAYMENT_TYPE_LABELS[typeCode]} ·{' '}
              {formatAmount(Number(price))} par personne
            </p>
            <p className="mt-2 text-xl font-bold text-slate-900">{formatAmount(total)}</p>
            <p className="mt-2 text-xs text-slate-500">Le montant total sera recalculé par le serveur.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => void send(buildPayload(excludeAlreadyPaid))}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300"
              >
                {sending ? 'Enregistrement…' : 'Confirmer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
