import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
import type { PaymentCode } from '../../types/participant';
import {
  formatAmount,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_TYPE_LABELS,
  statusBadgeClass,
  statusLabel,
  type IndividualPaymentResponse,
  type MemberPaymentStatusDTO,
  type PaymentMethod,
} from '../../types/payment';
import { apiErrorData, apiErrorCode, apiMessage } from '../../utils/apiMessage';
import { isUuid } from '../../utils/uuid';

export function IndividualPaymentPage(): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(['admin']);
  const [searchParams] = useSearchParams();
  const prefill = searchParams.get('member_id');

  const typesQuery = useQuery({ queryKey: ['payments', 'types'], queryFn: paymentService.types });
  const types = typesQuery.data?.data ?? [];
  const [typeCode, setTypeCode] = useState<PaymentCode | ''>('');

  const [searchTerm, setSearchTerm] = useState('');
  const [results, setResults] = useState<MemberDTO[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedMember, setSelectedMember] = useState<MemberDTO | null>(null);
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | ''>('');
  const [externalReference, setExternalReference] = useState('');
  const [notes, setNotes] = useState('');
  const [override, setOverride] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<IndividualPaymentResponse | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  useEffect(() => {
    if (types.length > 0 && !typeCode) setTypeCode(types[0]!.code);
  }, [types, typeCode]);

  useEffect(() => {
    if (!prefill) return;
    memberService
      .getById(prefill, isUuid(prefill) ? undefined : 'member_id')
      .then((response) => setSelectedMember(response.member))
      .catch(() => undefined);
  }, [prefill]);

  const historyQuery = useQuery({
    queryKey: ['payments', 'member-history', selectedMember?.id],
    queryFn: () => paymentService.history(selectedMember!.id),
    enabled: !!selectedMember,
  });
  const current: MemberPaymentStatusDTO | undefined = historyQuery.data?.summary.by_type.find(
    (item) => item.payment_type === typeCode,
  );

  useEffect(() => {
    if (!current) return;
    const remaining = Math.max(current.amount_expected - current.amount_paid, 0);
    setAmount(String(remaining > 0 ? remaining : current.amount_expected));
  }, [selectedMember?.id, typeCode, current?.amount_expected, current?.amount_paid]);

  const pushToast = (kind: ToastKind, message: string): void => {
    toastId.current += 1;
    setToasts((previous) => [...previous, { id: toastId.current, kind, message }]);
  };

  const searchMembers = async (): Promise<void> => {
    setSearching(true);
    setErrorMessage(null);
    try {
      const response = await memberService.list({ search: searchTerm || undefined, page_size: 20 });
      setResults(response.data);
    } catch (error) {
      setErrorMessage(apiMessage(error));
    } finally {
      setSearching(false);
    }
  };

  const selectMember = (member: MemberDTO): void => {
    setSelectedMember(member);
    setResults([]);
    setResult(null);
    setSearchTerm(member.member_id);
    setErrorMessage(null);
  };

  /** Scan QR ou saisie exacte : charge la fiche puis l’historique/statut courant. */
  const loadMemberByCode = async (rawCode: string): Promise<void> => {
    const code = rawCode.trim();
    if (!code) return;
    setSearching(true);
    setErrorMessage(null);
    try {
      const response = await memberService.getById(code, isUuid(code) ? undefined : 'member_id');
      selectMember(response.member);
    } catch {
      try {
        const response = await memberService.list({ search: code, page_size: 20 });
        setResults(response.data);
        if (response.data.length === 0) {
          setErrorMessage('Participant introuvable. Vérifiez l’ID ou utilisez la recherche par nom.');
        }
      } catch (error) {
        setErrorMessage(apiMessage(error));
      }
    } finally {
      setSearching(false);
    }
  };

  const openConfirmation = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setErrorMessage(null);
    if (!selectedMember || !typeCode) {
      setErrorMessage('Sélectionnez un participant et un type de paiement.');
      return;
    }
    if (Number(amount) <= 0) {
      setErrorMessage('Le montant doit être supérieur à 0.');
      return;
    }
    if (current?.status === 'paid' && !isAdmin) {
      setErrorMessage('Ce participant est déjà payé. Seul un admin peut enregistrer un override.');
      return;
    }
    setConfirming(true);
  };

  const confirmPayment = async (): Promise<void> => {
    if (!selectedMember || !typeCode) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const response = await paymentService.individual({
        member_id: selectedMember.id,
        payment_type_code: typeCode,
        amount: Number(amount),
        payment_method: paymentMethod || undefined,
        external_reference: externalReference || undefined,
        notes: notes || undefined,
        override_already_paid: override,
      });
      setResult(response);
      setConfirming(false);
      pushToast('success', `Paiement enregistré — ${response.transaction.transaction_ref}`);
      await historyQuery.refetch();
    } catch (error) {
      const code = apiErrorCode(error);
      if (code === 'already_paid') {
        const data = apiErrorData<{ current?: { amount_paid: number; amount_expected: number } }>(error);
        const details = data?.current;
        setErrorMessage(
          `Déjà payé : ${details ? `${formatAmount(details.amount_paid)} / ${formatAmount(details.amount_expected)}` : 'statut payé'}. ` +
            (isAdmin ? 'Cochez « Forcer » pour enregistrer malgré tout.' : 'Override réservé aux admins.'),
        );
        void historyQuery.refetch();
      } else if (code === 'override_forbidden') {
        setErrorMessage('Le dépassement de paiement est réservé aux administrateurs.');
      } else {
        setErrorMessage(apiMessage(error));
      }
      setConfirming(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageShell title="Paiement individuel" subtitle="Un participant · un type · un montant">
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
      <form onSubmit={(event) => void openConfirmation(event)} className="space-y-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">1. Type de paiement</h2>
          {typesQuery.isLoading && <p className="mt-2"><Spinner /></p>}
          <select
            className="mt-3 w-full max-w-sm rounded-lg border border-slate-300 px-3 py-2 text-sm"
            value={typeCode}
            onChange={(event) => setTypeCode(event.target.value as PaymentCode)}
          >
            {types.map((type) => (
              <option key={type.id} value={type.code}>{type.label}</option>
            ))}
          </select>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">2. Participant</h2>
          <div className="mt-3 flex flex-wrap items-start gap-2">
            <div className="min-w-64 flex-1">
              <QrMemberInput
                value={searchTerm}
                onChange={setSearchTerm}
                onMemberScanned={(registrationId) => void loadMemberByCode(registrationId)}
                onSubmit={(registrationId) => void loadMemberByCode(registrationId)}
                placeholder="Scanner le QR ou saisir l’ID KYO-XXX / nom…"
              />
            </div>
            <button
              type="button"
              onClick={() => void searchMembers()}
              className="h-fit rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            >
              {searching ? 'Recherche…' : 'Rechercher'}
            </button>
          </div>
          {results.length > 0 && (
            <div className="mt-3 max-h-52 overflow-y-auto rounded-lg border border-slate-200">
              {results.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => {
                    selectMember(member);
                  }}
                  className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-sm last:border-0 hover:bg-slate-50"
                >
                  <span className="font-medium">{member.first_name} {member.last_name}</span>
                  <span className="text-slate-500">
                    {member.member_id} · {member.country?.iso2 ?? '—'} · {MEMBER_ROLE_LABELS[member.role]}
                  </span>
                </button>
              ))}
            </div>
          )}
          {selectedMember && (
            <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
              <span className="font-semibold">{selectedMember.first_name} {selectedMember.last_name}</span>
              <span className="ml-2 text-slate-500">
                {selectedMember.member_id} · {selectedMember.country?.name ?? '—'} ·{' '}
                {MEMBER_ROLE_LABELS[selectedMember.role]}
              </span>
              {historyQuery.isLoading && <span className="ml-2"><Spinner label="Statut…" /></span>}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">3. Montant</h2>
          {current && (
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
              <span>Tarif attendu : <strong>{formatAmount(current.amount_expected)}</strong></span>
              <span>Déjà payé : {formatAmount(current.amount_paid)}</span>
              <span className={`rounded-full px-2 py-1 text-xs font-semibold ${statusBadgeClass(current.status)}`}>
                {statusLabel(current.status)}
              </span>
              {current.status === 'partial' && (
                <button
                  type="button"
                  onClick={() => setAmount(String(Math.max(current.amount_expected - current.amount_paid, 0)))}
                  className="rounded-lg border border-orange-300 px-3 py-1 text-xs font-semibold text-orange-700"
                >
                  Payer le reste ({formatAmount(current.amount_expected - current.amount_paid)})
                </button>
              )}
            </div>
          )}
          <input
            type="number"
            min="0.01"
            step="0.01"
            className="mt-3 w-full max-w-sm rounded-lg border border-slate-300 px-3 py-2 text-sm"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
          {current?.status === 'paid' && (
            <p className={`mt-2 text-sm ${isAdmin ? 'text-amber-700' : 'text-rose-700'}`}>
              {isAdmin
                ? 'Statut « payé » : cochez « Forcer » uniquement en cas de double paiement volontaire.'
                : 'Statut « payé » : l’enregistrement est bloqué pour les non-admins.'}
            </p>
          )}
          {isAdmin && (
            <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={override} onChange={(event) => setOverride(event.target.checked)} />
              Forcer malgré un paiement déjà complet (override admin)
            </label>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">4. Détails de l’encaissement</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <select
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={paymentMethod}
              onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod | '')}
            >
              <option value="">Méthode (optionnel)</option>
              {PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>{PAYMENT_METHOD_LABELS[method]}</option>
              ))}
            </select>
            <input
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="Référence externe"
              value={externalReference}
              onChange={(event) => setExternalReference(event.target.value)}
            />
          </div>
          <textarea
            className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            rows={3}
            placeholder="Notes internes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </section>

        {errorMessage && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{errorMessage}</p>
        )}

        <button
          type="submit"
          disabled={!selectedMember || !typeCode || Number(amount) <= 0}
          className="rounded-lg bg-orange-600 px-5 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          Valider le paiement
        </button>
      </form>

      {result && (
        <section className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
          <h2 className="text-lg font-semibold text-emerald-800">Paiement enregistré</h2>
          <p className="mt-1 text-sm text-emerald-900">
            Réf. <span className="font-mono font-semibold">{result.transaction.transaction_ref}</span> ·{' '}
            {formatAmount(result.allocation.amount)} · nouveau statut :{' '}
            <strong>{statusLabel(result.new_status)}</strong>
          </p>
          {result.warning && <p className="mt-2 text-sm text-amber-800">{result.warning}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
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
              Générer un reçu (Phase 6)
            </button>
          </div>
        </section>
      )}

      {confirming && selectedMember && typeCode && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Confirmer le paiement</h2>
            <p className="mt-3 text-sm text-slate-700">
              Paiement de <strong>{formatAmount(Number(amount))}</strong> pour{' '}
              <strong>{PAYMENT_TYPE_LABELS[typeCode]}</strong> de{' '}
              <strong>{selectedMember.first_name} {selectedMember.last_name}</strong> ?
            </p>
            {override && <p className="mt-2 text-sm text-amber-700">Override admin activé.</p>}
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
                disabled={submitting}
                onClick={() => void confirmPayment()}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300"
              >
                {submitting ? 'Enregistrement…' : 'Confirmer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
