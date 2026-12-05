import { useState, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { paymentService } from '../../services/paymentService';
import { MEMBER_ROLE_LABELS, type MemberDTO } from '../../types/member';
import { PAYMENT_TYPE_LABELS, type PaymentCode } from '../../types/payment';
import { apiErrorCode, apiMessage } from '../../utils/apiMessage';
import { isUuid } from '../../utils/uuid';
import { QrMemberInput } from '../../components/scanner/QrMemberInput';
import { PaymentTypeSelector } from '../../components/payments/PaymentTypeSelector';
import { IndividualPaymentStep } from '../../components/payments/IndividualPaymentStep';
import { CollectivePaymentStep } from '../../components/payments/CollectivePaymentStep';

export function NewPaymentPage(): React.JSX.Element {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [step, setStep] = useState(1);
  const [types, setTypes] = useState<PaymentCode[]>([]);
  const [mode, setMode] = useState<'individual' | 'collective'>('individual');
  const [individualResults, setIndividualResults] = useState<
    Array<{ type: PaymentCode; transaction: any; error?: string }>
  >([]);
  const [collectiveResults, setCollectiveResults] = useState<
    Array<{ type: PaymentCode; response: any; error?: string }>
  >([]);

  const pushToast = (kind: ToastKind, message: string): void => {
    // Toasts gérés globalement
  };

  // Étape 1 : sélection des types
  const handleTypesSelect = useCallback((selectedTypes: PaymentCode[]): void => {
    setTypes(selectedTypes);
    setStep(2);
  }, []);

  // Étape 2 : choix du mode
  const handleModeSelect = useCallback((selectedMode: 'individual' | 'collective'): void => {
    setMode(selectedMode);
    setStep(3);
  }, []);

  // Réinitialiser tout
  const reset = useCallback(() => {
    setStep(1);
    setTypes([]);
    setMode('individual');
    setIndividualResults([]);
    setCollectiveResults([]);
  }, []);

  return (
    <PageShell
      title="Nouveau paiement"
      subtitle="Multi-types — 3 étapes : types → mode → formulaires"
    >
      <Toasts toasts={[]} onDismiss={() => {}} />

      {step === 1 ? (
        <PaymentTypeSelector onTypesSelect={handleTypesSelect} />
      ) : step === 2 ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Choisissez le mode de paiement :
          </p>
          <div className="flex gap-4">
            <button
              type="button"
              onClick={() => handleModeSelect('individual')}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
            >
              Individuel (1 membre · N types)
            </button>
            <button
              type="button"
              onClick={() => handleModeSelect('collective')}
              className="rounded-lg border border-orange-600 px-4 py-2 text-sm font-semibold text-orange-800 hover:bg-orange-100"
            >
              Collectif (N membres · 1 pays · N types)
            </button>
          </div>
        </div>
      ) : step === 3 ? (
        <div>
          {mode === 'individual' ? (
            <IndividualPaymentStep
              onComplete={(results) => {
                setIndividualResults(results);
                setStep(4);
              }}
              types={types}
            />
          ) : mode === 'collective' && (
            <CollectivePaymentStep
              onComplete={(results) => {
                setCollectiveResults(results);
                setStep(4);
              }}
              initialTypes={types}
            />
          )}

          {/* Récapitulatif final */}
          {step === 4 && (
            <div className="mt-6 p-6 rounded-lg border border-slate-200 bg-white shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">Récapitulatif</h2>

              {mode === 'individual' && individualResults.length > 0 ? (
                <div className="mb-4">
                  <h3 className="text-sm font-semibold text-slate-600">
                    Paiement individuel — {individualResults.length}/{types.length} type(s) traité(s)
                  </h3>
                  {individualResults.map((r, i) => (
                    <div key={i} className="mt-2 p-2 rounded-lg border border-emerald-200 bg-emerald-50">
                      <p className="text-xs text-slate-500">{PAYMENT_TYPE_LABELS[r.type]}</p>
                      {r.transaction ? (
                        <p className="mt-1 text-sm text-emerald-700">
                          Référence: {r.transaction.transaction_ref}
                        </p>
                      ) : (
                        <p className="mt-1 text-sm text-rose-700">Erreur: {r.error ?? 'Inconnu'}</p>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => reset()}
                    className="mt-3 rounded-lg bg-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Nouveau paiement
                  </button>
                </div>
              ) : mode === 'collective' && collectiveResults.length > 0 ? (
                <div className="mb-4">
                  <h3 className="text-sm font-semibold text-slate-600">
                    Paiement collectif — {collectiveResults.length}/{types.length} type(s) traité(s)
                  </h3>
                  {collectiveResults.map((r, i) => (
                    <div key={i} className="mt-2 p-2 rounded-lg border border-emerald-200 bg-emerald-50">
                      <p className="text-xs text-slate-500">{PAYMENT_TYPE_LABELS[r.type]}</p>
                      {r.response ? (
                        <p className="mt-1 text-sm text-emerald-700">
                          Référence: {r.response.transaction.transaction_ref}
                        </p>
                      ) : (
                        <p className="mt-1 text-sm text-rose-700">Erreur: {r.error ?? 'Inconnu'}</p>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => reset()}
                    className="mt-3 rounded-lg bg-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Nouveau paiement
                  </button>
                </div>
              ) : (
                <p className="text-sm text-slate-500">En attente de traitement…</p>
              )}
            </div>
          )}
        </div>
      </div>
    </PageShell>
  );
}