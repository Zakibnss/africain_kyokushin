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
import { QrMemberInput } from '../../components/scanner/QrMemberInput';
import { useAuth } from '../../hooks/useAuth';
import { memberService } from '../../services/memberService';
import { paymentService } from '../../services/paymentService';
import { MEMBER_ROLE_LABELS, type MemberDTO } from '../../types/member';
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
  type PaymentStatusRow,
} from '../../types/payment';
import { apiErrorData, apiErrorCode, apiMessage } from '../../utils/apiMessage';
import { isUuid } from '../../utils/uuid';

interface ErrorMember {
  member_id?: string;
  member_code?: string;
  reason?: string;
  amount_paid?: number;
  country_id?: number | null;
}

interface AddedMemberEntry {
  member: MemberDTO;
  statusRow?: PaymentStatusRow;
}

/** Badge de sélection : vert « déjà payé », orange « partiel », gris sinon. */
function memberBadgeClass(status: PaymentStatusValue): string {
  if (status === 'paid') return 'bg-emerald-100 text-emerald-700';
  if (status === 'partial') return 'bg-amber-100 text-amber-700';
  return 'bg-slate-200 text-slate-600';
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
  const [addedMembers, setAddedMembers] = useState<Record<string, AddedMemberEntry>>({});
  const [scanValue, setScanValue] = useState('');
  const [addingMember, setAddingMember] = useState(false);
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
    setAddedMembers({});
    setScanValue('');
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
  const statusRowOf = (memberId: string): PaymentStatusRow | undefined =>
    statuses.get(memberId) ?? addedMembers[memberId]?.statusRow;
  const statusOf = (memberId: string): PaymentStatusValue =>
    statusRowOf(memberId)?.by_type.find((item) => item.payment_type === typeCode)?.status ?? 'none';
  const expectedOf = (memberId: string): number =>
    statusRowOf(memberId)?.by_type.find((item) => item.payment_type === typeCode)?.amount_expected ?? 0;
  const paidOf = (memberId: string): number =>
    statusRowOf(memberId)?.by_type.find((item) => item.payment_type === typeCode)?.amount_paid ?? 0;

  const displayMembers = useMemo(() => {
    const byId = new Map<string, MemberDTO>();
    for (const member of members) byId.set(member.id, member);
    for (const entry of Object.values(addedMembers)) {
      if (!byId.has(entry.member.id)) byId.set(entry.member.id, entry.member);
    }
    return [...byId.values()];
  }, [members, addedMembers]);
  const memberById = useMemo(
    () => new Map(displayMembers.map((member) => [member.id, member])),
    [displayMembers],
  );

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

  const toggleMember = (memberId: string): void => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  };

  const removeMember = (memberId: string): void => {
    setSelected((previous) => {
      const next = new Set(previous);
      next.delete(memberId);
      return next;
    });
    setAddedMembers((previous) => {
      const next = { ...previous };
      delete next[memberId];
      return next;
    });
  };

  /**
   * Ajout par scan QR ou saisie exacte de l’ID. Le pays est vérifié côté
   * client pour un retour immédiat ; le backend reste l’autorité finale.
   */
  const addMemberByCode = async (rawCode: string): Promise<void> => {
    const code = rawCode.trim();
    if (!code || addingMember) return;
    if (!typeCode || countryId === null) {
      setErrorMessage('Choisissez d’abord un type de paiement et un pays.');
      return;
    }

    setAddingMember(true);
    setErrorMessage(null);
    setErrorMembers([]);
    try {
      const response = await memberService.getById(code, isUuid(code) ? undefined : 'member_id');
      const member = response.member;

      if (member.country?.id !== countryId) {
        setErrorMessage(
          `${member.first_name} ${member.last_name} (${member.member_id}) n’appartient pas au pays sélectionné.`,
        );
        return;
      }
      if (selected.has(member.id)) {
        setErrorMessage(
          `${member.first_name} ${member.last_name} (${member.member_id}) est déjà sélectionné.`,
        );
        return;
      }

      let statusRow: PaymentStatusRow | undefined = statuses.get(member.id);
      if (!statusRow) {
        try {
          const statusResponse = await paymentService.status({
            country_id: countryId,
            payment_type_codes: [typeCode as PaymentCode],
            search: member.member_id,
            page_size: 1,
          });
          statusRow = statusResponse.data.find((row) => row.member_id === member.id);
        } catch {
          // Badge indisponible : la validation finale reste côté serveur.
        }
      }

      setAddedMembers((previous) => ({ ...previous, [member.id]: { member, statusRow } }));
      setSelected((previous) => new Set(previous).add(member.id));
      setScanValue('');
    } catch {
      setErrorMessage('Participant introuvable. Vérifiez l’ID ou scannez le QR code.');
    } finally {
      setAddingMember(false);
    }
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
      pushToast('success', `Paiement collectif enregistré — Réf. ${response.transaction.transaction_ref}`);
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
    setAddedMembers({});
    setScanValue('');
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
          <h2 className="text-lg font-semibold text-slate-900">
            Ajouter un participant par scan ou saisie
          </h2>
          <div className="mt-3">
            <QrMemberInput
              value={scanValue}
              onChange={setScanValue}
              onMemberScanned={(registrationId) => void addMemberByCode(registrationId)}
              onSubmit={(registrationId) => void addMemberByCode(registrationId)}
              placeholder="Scanner le QR ou saisir l’ID (KYO-001)"
              disabled={addingMember}
            />
          </div>
          {addingMember && (
            <p className="mt-2 text-sm text-slate-500">
              <Spinner label="Recherche du participant…" />
            </p>
          )}
          {selectedIds.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Participants sélectionnés">
              {selectedIds.map((memberId) => {
                const member = memberById.get(memberId);
                const status = statusOf(memberId);
                const remaining = Math.max(expectedOf(memberId) - paidOf(memberId), 0);
                const label = member
                  ? `${member.last_name.toUpperCase()} ${member.first_name}`
                  : memberId;
                return (
                  <li
                    key={memberId}
                    className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
                  >
                    <span className="font-semibold text-slate-800">{label}</span>
                    <span className="font-mono text-slate-500">{member?.member_id ?? '—'}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-semibold ${memberBadgeClass(status)}`}
                    >
                      {status === 'paid'
                        ? 'Déjà payé'
                        : status === 'partial'
                          ? `Partiel (reste ${formatAmount(remaining)})`
                          : statusLabel(status)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeMember(memberId)}
                      aria-label={`Retirer ${label}`}
                      className="rounded-full px-1.5 font-bold text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                    >
                      ×
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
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
                  {displayMembers.map((member) => {
                    const status = statusOf(member.id);
                    const expected = expectedOf(member.id);
                    const paid = paidOf(member.id);
                    const remaining = Math.max(expected - paid, 0);
                    return (
                      <tr key={member.id} className="border-t border-slate-100">
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={selected.has(member.id)}
                            onChange={() => toggleMember(member.id)}
                          />
                        </td>
                        <td className="px-3 py-2 font-medium">{member.first_name} {member.last_name}</td>
                        <td className="px-3 py-2 font-mono text-xs">{member.member_id}</td>
                        <td className="px-3 py-2">{MEMBER_ROLE_LABELS[member.role]}</td>
                        <td className="px-3 py-2">
                          <span className={`rounded-full px-2 py-1 text-xs font-semibold ${statusBadgeClass(status)}`}>
                            {status === 'paid' ? 'Déjà payé' : statusLabel(status)}
                            {status === 'partial' ? ` (reste ${formatAmount(remaining)})` : ''}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right">{status === 'paid' ? '—' : formatAmount(remaining)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {displayMembers.length === 0 && (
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
            Réf. <span className="font-mono font-semibold">{result.transaction.transaction_ref}</span>
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-white/70 px-3 py-2">
              <p className="text-xs uppercase tracking-wide text-emerald-700">Participants</p>
              <p className="text-xl font-bold text-emerald-900">{result.transaction.participant_count}</p>
            </div>
            <div className="rounded-xl bg-white/70 px-3 py-2">
              <p className="text-xs uppercase tracking-wide text-emerald-700">Prix / personne</p>
              <p className="text-xl font-bold text-emerald-900">{formatAmount(result.price_per_person)}</p>
            </div>
            <div className="rounded-xl bg-white/70 px-3 py-2">
              <p className="text-xs uppercase tracking-wide text-emerald-700">Total encaissé</p>
              <p className="text-xl font-bold text-emerald-900">{formatAmount(result.transaction.total_amount)}</p>
            </div>
          </div>

          {result.warning && <p className="mt-2 text-sm text-amber-800">{result.warning}</p>}

          <div className="mt-4 overflow-x-auto rounded-xl border border-emerald-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-emerald-50 text-xs uppercase text-emerald-700">
                <tr>
                  <th className="px-3 py-2">ID</th>
                  <th className="px-3 py-2">Nom</th>
                  <th className="px-3 py-2 text-right">Montant</th>
                  <th className="px-3 py-2">Ancien statut</th>
                  <th className="px-3 py-2">Nouveau statut</th>
                </tr>
              </thead>
              <tbody>
                {(result.per_member_status ?? []).map((item) => {
                  const member = memberById.get(item.member_id);
                  return (
                    <tr key={item.member_id} className="border-t border-emerald-100">
                      <td className="px-3 py-2 font-mono text-xs">{item.member_code}</td>
                      <td className="px-3 py-2">
                        {member ? `${member.last_name.toUpperCase()} ${member.first_name}` : '—'}
                      </td>
                      <td className="px-3 py-2 text-right">{formatAmount(item.amount_allocated)}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-1 text-xs font-semibold ${memberBadgeClass(item.previous_status)}`}
                        >
                          {statusLabel(item.previous_status)}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-1 text-xs font-semibold ${memberBadgeClass(item.new_status)}`}
                        >
                          {statusLabel(item.new_status)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {result.excluded.length > 0 && (
            <details className="mt-3 text-sm text-emerald-900">
              <summary className="cursor-pointer font-semibold">
                Exclus (déjà payés) : {result.excluded.length}
              </summary>
              <ul className="mt-2 list-inside list-disc">
                {result.excluded.map((item) => {
                  const member = memberById.get(item.member_id);
                  return (
                    <li key={item.member_id}>
                      {item.member_code}
                      {member ? ` — ${member.last_name.toUpperCase()} ${member.first_name}` : ''} —{' '}
                      {item.reason === 'already_paid' ? 'déjà payé' : item.reason}
                    </li>
                  );
                })}
              </ul>
            </details>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              to={`/receipts/collective/${result.transaction.id}`}
              className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-sm font-semibold text-emerald-800"
            >
              Générer les reçus
            </Link>
            <button
              type="button"
              onClick={reset}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700"
            >
              Nouveau paiement collectif
            </button>
            <Link
              to={`/payments/transactions/${result.transaction.id}`}
              className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-sm font-semibold text-emerald-800"
            >
              Voir la transaction
            </Link>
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
