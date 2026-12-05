import { useState, useCallback } from 'react';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { memberService } from '../../services/memberService';
import { paymentService } from '../../services/paymentService';
import { MEMBER_ROLE_LABELS, type MemberDTO } from '../../types/member';
import { PAYMENT_TYPE_LABELS, type PaymentCode } from '../../types/payment';
import { apiErrorCode, apiMessage, apiErrorData } from '../../utils/apiMessage';
import { isUuid } from '../../utils/uuid';
import { QrMemberInput } from '../../components/scanner/QrMemberInput';

interface CollectivePaymentStepProps {
  onComplete: (results: Array<{ type: PaymentCode; response: any; error?: string }>) => void;
  initialTypes?: PaymentCode[];
}

export function CollectivePaymentStep({ onComplete, initialTypes }: CollectivePaymentStepProps): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(['admin']);

  const [typeIndex, setTypeIndex] = useState(0);
  const [types, setTypes] = useState<PaymentCode[]>(() => initialTypes ?? []);
  const [countryId, setCountryId] = useState<number | null>(null);
  const [selectedMembers, setSelectedMembers] = useState<MemberDTO[]>([]);
  const [addedMemberIds, setAddedMemberIds] = useState<Set<string>>(new Set());
  const [scanValue, setScanValue] = useState('');
  const [price, setPrice] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [externalReference, setExternalReference] = useState('');
  const [notes, setNotes] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [currentType, setCurrentType] = useState<PaymentCode | null>(types[typeIndex]);
  const [stepResults, setStepResults] = useState<Array<{ type: PaymentCode; response: any; error?: string }>>([]);

  // Charger les pays
  const countriesQuery = useQuery({
    queryKey: ['members', 'countries'],
    queryFn: () => memberService.countries(),
  });

  // Statut des membres par type
  const statusQuery = useQuery({
    queryKey: ['payments', 'status', countryId, currentType],
    queryFn: () =>
      paymentService.status({
        country_id: countryId,
        payment_type_codes: [currentType as PaymentCode],
        page_size: 200,
      }),
    enabled: countryId !== null && currentType !== undefined,
  });

  const pushToast = (kind: ToastKind, message: string): void => {
    // Géré par le parent
  };

  // Ajouter un membre par scan/saisie
  const addMember = useCallback(async (rawCode: string): Promise<void> => {
    const code = rawCode.trim();
    if (!code || !types.length || !countryId) return;

    let memberId: string;
    let memberCode: string;

    if (isUuid(code)) {
      memberId = code;
      memberCode = code;
    } else {
      const lookup = await memberService.getById(code, isUuid(code) ? undefined : 'member_id');
      memberId = lookup.member.id;
      memberCode = lookup.member.member_id;
    }

    if (!memberId) {
      // toast error
      return;
    }

    // Vérifier que le membre appartient au pays
    const memberLookup = await memberService.getById(memberId, 'member_id');
    const m = memberLookup.member;
    if (m.country?.id !== countryId) {
      // toast error: membre autre pays
      return;
    }

    // Vérifier doublon dans la sélection
    if (addedMemberIds.has(memberId)) {
      // toast error: déjà sélectionné
      return;
    }

    // Ajouter à la sélection
    setAddedMemberIds((prev) => new Set(prev).add(memberId));
    setScanValue('');
    // Re-charger le statut
    setSelectedMembers((prev) => {
      const already = prev.find((m) => m.id === memberId);
      if (already) return prev;
      // On doit récupérer le nouveau membre avec son statut
      const newMember = [...prev, m];
      return newMember;
    });
  }, [types, countryId]);

  // Retirer un membre
  const removeMember = useCallback((memberId: string): void => {
    setAddedMemberIds((prev) => {
      const next = new Set(prev);
      next.delete(memberId);
      return next;
    });
    setSelectedMembers((prev) => prev.filter((m) => m.id !== memberId));
  }, []);

  // Passer au type suivant
  const nextType = useCallback(() => {
    setTypeIndex((prev) => prev + 1);
    setAddedMemberIds(new Set());
    setSelectedMembers([]);
    setPrice('');
    setExternalReference('');
    setPaymentMethod('');
    setNotes('');
  }, []);

  // Confirmer le type courant
  const confirmType = useCallback(async (): Promise<void> => {
    if (!currentType || addedMemberIds.size === 0 || Number(price) <= 0) return;

    setSending(true);
    setConfirming(false);

    const payload = {
      payment_type_code: currentType as PaymentCode,
      country_id: countryId!,
      member_ids: Array.from(addedMemberIds),
      price_per_person: Number(price),
      payment_method: paymentMethod || undefined,
      external_reference: externalReference || undefined,
      notes: notes || undefined,
      exclude_already_paid: true,
      override_confirmed: isAdmin,
    };

    try {
      const response = await paymentService.collective(payload);
      setStepResults((prev) => [...prev, { type: currentType, response }]);
      // Passer au type suivant
      nextType();
    } catch (error) {
      const code = apiErrorCode(error);
      let errorMsg = apiMessage(error);
      if (code === 'members_already_paid') {
        errorMsg = 'Des membres sont déjà payés. Relancez en excluant ou en override.';
      }
      setStepResults((prev) => [...prev, { type: currentType, error: errorMsg }]);
      // Continuer quand même
      nextType();
    }
  }, [currentType, addedMemberIds, price, paymentMethod, externalReference, notes, isAdmin, nextType]);

  // Au chargement
  useState(() => {
    if (types.length > 0 && !countryId && countriesQuery.data) {
      setCountryId(countriesQuery.data.data?.[0]?.id ?? null);
    }
  });

  return (
    <PageShell
      title="Paiement collectif multi-types"
      subtitle="Par type et par pays — prix par personne par type"
    >
      <Toasts toasts={[]} onDismiss={() => {}} />

      {!types.length ? (
        <p className="text-sm text-slate-500">Aucun type de paiement sélectionné.</p>
      ) : (
        <div className="space-y-4">
          {/* Étape actuelle par type */}
          {types.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">
                Type {typeIndex + 1} sur {types.length}: {PAYMENT_TYPE_LABELS[currentType ?? types[0]]}
              </h2>

              {/* Pays */}
              {typeIndex === 0 && countriesQuery.isLoading ? (
                <p>Chargement des pays…</p>
              ) : (
                <div className="mt-3">
                  {countryId !== null ? (
                    <p className="text-sm text-slate-500">Pays : {countriesQuery.data?.data?.find((c: any) => c.id === countryId)?.name ?? '—'}</p>
                  ) : (
                    <select
                      value={countryId ?? ''}
                      onChange={(e) => setCountryId(e.target.value ? Number(e.target.value) : null)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="">Choisir un pays…</option>
                      {countriesQuery.data?.data?.map((c: any) => (
                        <option key={c.id} value={c.id}>{c.name} ({c.iso2})</option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {/* Statut des membres */}
              {countryId !== null && statusQuery.isLoading ? (
                <p>Chargement des statuts…</p>
              ) : (
                <div className="mt-3 max-h-80 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3 text-sm">
                  <p className="text-xs uppercase text-slate-500">Participants ({addedMemberIds.size})</p>
                  <ul className="space-y-1">
                    {addedMemberIds.size > 0 && selectedMembers.length > 0 ? (
                      selectedMembers.map((m) => (
                        <li key={m.id} className="flex items-center gap-2 border-b border-slate-100 pb-1">
                          <span className="font-medium text-slate-800">{m.first_name} {m.last_name}</span>
                          <span className="text-slate-500">{m.member_id}</span>
                          <span className="ml-2 rounded px-1.5 text-xs font-semibold">
                            {statusQuery.data?.data?.find((s: any) => s.member_id === m.id)?.by_type?.find((bt: any) => bt.payment_type === currentType)?.status ?? 'none'}
                          </span>
                        </li>
                      ))
                    ) : (
                      <p className="text-slate-400">Aucun membre ajouté.</p>
                    )}
                  </ul>
                </div>
              )}

              {/* Ajouter membre */}
              <div className="mt-3 flex flex-col gap-2">
                <QrMemberInput
                  value={scanValue}
                  onChange={setScanValue}
                  onMemberScanned={(regId) => addMember(regId)}
                  onSubmit={(regId) => addMember(regId)}
                  placeholder="Scanner le QR ou saisir l'ID (KYO-001)"
                  disabled={sending}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => memberService.list({ search: scanValue || undefined, page_size: 20 })}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700"
                  >
                    Rechercher
                  </button>
                </div>
              </div>

              {/* Participants sélectionnés */}
              {addedMemberIds.size > 0 && (
                <div className="mt-3 p-3 rounded-lg border border-slate-200 bg-slate-50">
                  <p className="text-xs uppercase text-slate-500">Sélectionnés : {addedMemberIds.size}</p>
                  <ul className="space-y-1">
                    {selectedMembers?.map((m) => (
                      <li key={m.id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={true}
                          disabled
                          className="rounded border-slate-300"
                        />
                        <span>{m.first_name} {m.last_name} ({m.member_id})</span>
                        <span className="ml-2 text-slate-500">×</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Prix */}
              {typeIndex === 0 && (
                <div className="mt-3">
                  <label className="text-sm text-slate-700">
                    Prix par personne (DZD)
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="mt-2 text-sm text-slate-700">
                    Méthode de paiement
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as string)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="">Optionnel</option>
                      {['cash', 'bank_transfer', 'check', 'mobile'].map((m: any) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                  <input
                    placeholder="Référence externe"
                    value={externalReference}
                    onChange={(e) => setExternalReference(e.target.value)}
                    className="mt-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <textarea
                    placeholder="Notes (obligatoires si override)"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="mt-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    rows={2}
                  />
                </div>
              )}

              {/* Bouton d'action */}
              {currentType ? (
                <button
                  type="button"
                  onClick={() => confirmType()}
                  disabled={sending || addedMemberIds.size === 0 || Number(price) <= 0}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {sending ? 'Enregistrement…' : 'Confirmer ce type'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  disabled={types.length === 0}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  Commencer le paiement
                </button>
              )}

              {confirming && currentType && addedMemberIds.size > 0 && Number(price) > 0 && (
                <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
                  <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
                    <h2 className="text-lg font-semibold text-slate-900">Confirmer le paiement</h2>
                    <p className="mt-3 text-sm text-slate-700">
                      {addedMemberIds.size} participant(s) · {PAYMENT_TYPE_LABELS[currentType!]} · {formatAmount(Number(price))} par personne
                    </p>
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
                        onClick={() => void confirmType()}
                        className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300"
                      >
                        {sending ? 'Enregistrement…' : 'Confirmer'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Résultat partiel */}
              {typeIndex > 0 && (
                <div className="mt-6 p-4 rounded-lg border border-emerald-200 bg-emerald-50">
                  <h3 className="text-sm font-semibold text-emerald-800">Types traités</h3>
                  <p className="mt-2 text-sm text-slate-600">
                    {stepResults.length}/{types.length} type(s) enregistré(s)
                  </p>
                  {stepResults.map((r, i) => (
                    <div key={i} className="mt-2 p-2 rounded-lg border border-emerald-200 bg-emerald-50">
                      <p className="text-xs text-slate-500">{PAYMENT_TYPE_LABELS[r.type]}</p>
                      {r.response ? (
                        <p className="mt-1 text-sm text-emerald-700">Réf: {r.response.transaction.transaction_ref}</p>
                      ) : (
                        <p className="mt-1 text-sm text-rose-700">Erreur: {r.error ?? 'Inconnu'}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Terminé */}
              {typeIndex >= types.length && stepResults.length > 0 && (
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
              )}
            </div>
          )}
        </div>
      )}
    </PageShell>
  );
}