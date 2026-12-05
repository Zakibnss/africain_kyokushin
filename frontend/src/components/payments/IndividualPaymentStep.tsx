import { useState, useCallback } from 'react';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { memberService } from '../../services/memberService';
import { paymentService } from '../../services/paymentService';
import { MEMBER_ROLE_LABELS, type MemberDTO } from '../../types/member';
import { PAYMENT_TYPE_LABELS, type PaymentCode } from '../../types/payment';
import { apiErrorCode, apiMessage } from '../../utils/apiMessage';
import { isUuid } from '../../utils/uuid';
import { QrMemberInput } from '../../components/scanner/QrMemberInput';

interface IndividualPaymentStepProps {
  onComplete: (results: Array<{ type: PaymentCode; transaction: any; error?: string }>) => void;
}

export function IndividualPaymentStep({ onComplete }: IndividualPaymentStepProps): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(['admin']);

  const [typeIndex, setTypeIndex] = useState(0);
  const [types, setTypes] = useState<PaymentCode[]>([]);
  const [selectedMember, setSelectedMember] = useState<MemberDTO | null>(null);
  const [amount, setAmount] = useState('');
  const [externalReference, setExternalReference] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [notes, setNotes] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [currentType, setCurrentType] = useState<PaymentCode | null>(null);
  const [stepResults, setStepResults] = useState<Array<{ type: PaymentCode; transaction: any; error?: string }>>([]);

  const pushToast = (kind: ToastKind, message: string): void => {
    // Toasts gérés par le parent
  };

  const loadMember = useCallback(async (rawCode: string): Promise<void> => {
    const code = rawCode.trim();
    if (!code) return;
    setSelectedMember(null);
    setAmount('');
    setExternalReference('');
    setPaymentMethod('');
    setNotes('');
    try {
      const response = await memberService.getById(code, isUuid(code) ? undefined : 'member_id');
      setSelectedMember(response.member);
    } catch {
      // ignored
    }
  }, []);

  const confirmPayment = useCallback(async (): Promise<void> => {
    if (!selectedMember || !currentType) return;
    if (Number(amount) <= 0) {
      return;
    }
    setSubmitting(true);
    setConfirming(false);
    try {
      const response = await paymentService.individual({
        member_id: selectedMember.id,
        payment_type_code: currentType,
        amount: Number(amount),
        payment_method: paymentMethod || undefined,
        external_reference: externalReference || undefined,
        notes: notes || undefined,
        override_already_paid: isAdmin,
      });
      setStepResults((prev) => [...prev, { type: currentType, transaction: response.transaction }]);
      setTypeIndex((prev) => prev + 1);
      setSelectedMember(null);
      setAmount('');
      setExternalReference('');
      setPaymentMethod('');
      setNotes('');
    } catch (error) {
      const code = apiErrorCode(error);
      if (code === 'already_paid') {
        setStepResults((prev) => [...prev, { type: currentType, error: 'already_paid' }]);
      } else {
        setStepResults((prev) => [...prev, { type: currentType, error: apiMessage(error) }]);
      }
      setTypeIndex((prev) => prev + 1);
      setSelectedMember(null);
      setAmount('');
      setExternalReference('');
      setPaymentMethod('');
      setNotes('');
    }
  }, [selectedMember, currentType, amount, paymentMethod, externalReference, notes, isAdmin]);

  // Render
  const typesLength = types.length;

  return (
    <PageShell
      title="Paiement individuel multi-types"
      subtitle="Séquentiel par type — Montant ajustable par type"
    >
      <Toasts toasts={[]} onDismiss={() => {}} />

      {typesLength === 0 ? (
        <p className="text-sm text-slate-500">Aucun type de paiement chargé.</p>
      ) : (
        <div className="space-y-4">
          {/* Étape actuelle */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">
              Type {typeIndex + 1} on {typesLength}: {PAYMENT_TYPE_LABELS[currentType ?? types[0]]}
            </h2>

            {/* Participant */}
            {currentType ? (
              selectedMember ? (
                <div className="mt-3 p-3 rounded-lg bg-slate-50">
                  <p className="font-semibold">
                    {selectedMember.first_name} {selectedMember.last_name}
                  </p>
                  <p className="text-sm text-slate-500">
                    {selectedMember.member_id}
                  </p>
                </div>
              ) : (
                <div className="mt-3">
                  <QrMemberInput
                    value={''}
                    onChange={() => {}}
                    onMemberScanned={(regId) => loadMember(regId)}
                    onSubmit={(regId) => loadMember(regId)}
                    placeholder="Scanner le QR ou saisir l'ID KYO-XXX"
                  />
                  <button
                    type="button"
                    onClick={() => memberService.list({ search: '' || undefined, page_size: 20 })}
                    className="mt-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                  >
                    Rechercher
                  </button>
                </div>
              )
            ) : (
              <p className="mt-3 text-sm text-slate-500">Sélectionnez d'abord un type.</p>
            )}

            {/* Montant */}
            {currentType && selectedMember ? (
              <div className="mt-3">
                <p className="text-sm text-slate-600">
                  Montant attendu :{' '}
                  {selectedMember.paymentHistory?.find(
                    (pt: any) => pt.payment_type === currentType,
                  )?.amount_expected ?? 0}
                </p>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {isAdmin ? (
                  <label className="mt-2 flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={false}
                      onChange={() => {}}
                    />
                    Forcer malgré paiement déjà complet
                  </label>
                ) : null}
              </div>
            ) : null}

            {/* Référence & notes */}
            {currentType && selectedMember ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <input
                  placeholder="Référence externe"
                  value={externalReference}
                  onChange={(e) => setExternalReference(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <textarea
                  placeholder="Notes internes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  rows={2}
                />
              </div>
            ) : null}

            {/* Bouton d'action */}
            {currentType ? (
              <button
                type="button"
                onClick={() => confirmPayment()}
                disabled={
                  submitting || !selectedMember || Number(amount) <= 0
                }
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {submitting ? 'Enregistrement…' : 'Enregistrer ce type'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                disabled={typesLength === 0}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                Commencer le paiement
              </button>
            )}

            {confirming && selectedMember && currentType ? (
              <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
                <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
                  <h2 className="text-lg font-semibold text-slate-900">Confirmer le paiement</h2>
                  <p className="mt-3 text-sm text-slate-700">
                    Paiement de{' '}
                    {formatAmount(Number(amount))} {' '}
                    {PAYMENT_TYPE_LABELS[currentType]} {' '}
                    de{' '}
                    {selectedMember.first_name} {selectedMember.last_name} ?{' '}
                  </p>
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
            </div>

            {/* Récapitulatif des types traités */}
            {typeIndex > 0 && stepResults.length > 0 ? (
              <div className="mt-6 p-4 rounded-lg border border-emerald-200 bg-emerald-50">
                <h3 className="text-sm font-semibold text-emerald-800">Types traités</h3>
                <p className="mt-2 text-sm text-slate-600">
                  {stepResults.length}/{typesLength} type(s) enregistré(s)
                </p>
                {stepResults.map((r, i) => (
                  <div key={i} className="mt-2 p-2 rounded-lg border border-emerald-200 bg-emerald-50">
                    <p className="text-xs text-slate-500">
                      {PAYMENT_TYPE_LABELS[r.type]}
                    </p>
                    {r.transaction ? (
                      <p className="mt-1 text-sm text-emerald-700">
                        Réf:{' '}{r.transaction.transaction_ref}
                      </p>
                    ) : (
                      <p className="mt-1 text-sm text-rose-700">
                        Erreur:{' '}{r.error ?? 'Inconnu'}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : null}

            {/* Terminé */}
            {typeIndex >= typesLength && stepResults.length > 0 ? (
              <div className="mt-6 p-4 rounded-lg border border-emerald-200 bg-emerald-50">
                <h3 className="text-sm font-semibold text-emerald-800">Paiement terminé</h3>
                <p className="mt-2 text-sm text-slate-600">
                  Tous les types ont été traités. Références générées côté serveur.
                </p>
                <button
                  type="button"
                  onClick={() => onComplete(stepResults)}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white mt-3"
                >
                  Terminé
                </button>
              </div>
            ) : null}
          </div>

          {/* Types sélectionnés */}
          {typesLength > 0 ? (
            <div className="mt-6 p-4 rounded-lg border border-emerald-200 bg-emerald-50">
              <h3 className="text-sm font-semibold text-emerald-800">Types sélectionnés</h3>
              <p className="mt-2 text-sm text-slate-600">
                {typesLength} type(s) au total
              </p>
            </div>
          ) : null}
        </div>
      )}
    </PageShell>
  );
}