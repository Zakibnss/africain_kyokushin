import { useState } from 'react';
import { PageShell } from '../../components/ui';
import { PAYMENT_TYPE_LABELS, type PaymentCode } from '../../types/payment';

interface PaymentTypeSelectorProps {
  onTypesSelect: (types: PaymentCode[]) => void;
  preSelected?: PaymentCode[];
}

export function PaymentTypeSelector({ onTypesSelect, preSelected }: PaymentTypeSelectorProps): React.JSX.Element {
  const [selectedTypes, setSelectedTypes] = useState<PaymentCode[]>(() => {
    if (preSelected && preSelected.length > 0) return preSelected;
    return [];
  });

  return (
    <PageShell title="Types de paiement" subtitle="Cochez un ou plusieurs types">
      <form
        className="space-y-4 p-6 rounded-lg border border-slate-200 bg-white shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          onTypesSelect(selectedTypes);
        }}
      >
        <p className="text-sm text-slate-600">
          Sélectionnez les types de paiement concernés (plusieurs possibles) :
        </p>
        <div className="grid grid-cols-2 gap-2">
          {Object.entries(PAYMENT_TYPE_LABELS).map(([code, label]) => (
            <label key={code} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={selectedTypes.includes(code as PaymentCode)}
                onChange={(e) => {
                  const next = selectedTypes.includes(code as PaymentCode)
                    ? selectedTypes.filter((t) => t !== code as PaymentCode)
                    : [...selectedTypes, code as PaymentCode];
                  setSelectedTypes(next);
                }}
                className="rounded border-slate-300 focus:ring-orange-500"
              />
              <span className="text-sm text-slate-800">{label}</span>
            </label>
          ))}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="submit"
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
          >
            Continuer
          </button>
          <button
            type="button"
            onClick={() => setSelectedTypes([])}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Réinitialiser
          </button>
        </div>
      </form>
    </PageShell>
  );
}