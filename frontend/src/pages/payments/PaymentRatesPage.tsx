import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import {
  PageShell,
  Spinner,
  Toasts,
  type Toast,
  type ToastKind,
} from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { useAlgiersDate } from '../../hooks/useAlgiersDate';
import { memberService } from '../../services/memberService';
import { paymentService } from '../../services/paymentService';
import { MEMBER_ROLE_LABELS } from '../../types/member';
import {
  MEMBER_ROLES,
  PAYMENT_CODES,
  type MemberRole,
  type PaymentCode,
} from '../../types/participant';
import {
  formatAmount,
  PAYMENT_CURRENCIES,
  PAYMENT_CURRENCY_LABELS,
  PAYMENT_TYPE_LABELS,
  type PaymentCurrency,
  type PaymentRateDTO,
} from '../../types/payment';
import { apiMessage } from '../../utils/apiMessage';

interface RateForm {
  payment_type_code: PaymentCode;
  country_id: string;
  member_role: MemberRole | '';
  amount: string;
  currency: PaymentCurrency;
  valid_from: string;
  valid_to: string;
}

interface QuickCurrencyValues {
  local: PaymentCurrency;
  foreign: PaymentCurrency;
}

export function PaymentRatesPage(): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(['admin', 'finance_manager']);
  const today = useAlgiersDate();
  const queryClient = useQueryClient();

  const [typeFilter, setTypeFilter] = useState<PaymentCode | ''>('');
  const [countryFilter, setCountryFilter] = useState('');
  const [activeOnly, setActiveOnly] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PaymentRateDTO | null>(null);
  const [form, setForm] = useState<RateForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickValues, setQuickValues] = useState<Record<string, { local: string; foreign: string }>>({});
  const [quickCurrencies, setQuickCurrencies] = useState<Record<string, QuickCurrencyValues>>({});
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);

  const typesQuery = useQuery({ queryKey: ['payments', 'types'], queryFn: paymentService.types });
  const countriesQuery = useQuery({ queryKey: ['countries'], queryFn: memberService.countries });
  const quickRatesQuery = useQuery({
    queryKey: ['payments', 'rates', 'quick'],
    queryFn: () => paymentService.rates(),
    enabled: canManage,
  });
  const ratesQuery = useQuery({
    queryKey: ['payments', 'rates', typeFilter, countryFilter, activeOnly],
    queryFn: () =>
      paymentService.rates({
        payment_type_code: typeFilter || undefined,
        country_id: countryFilter ? Number(countryFilter) : undefined,
        active: activeOnly || undefined,
      }),
  });

  const types = typesQuery.data?.data ?? [];
  const countries = countriesQuery.data?.data ?? [];
  const rates = ratesQuery.data?.data ?? [];
  const quickRates = quickRatesQuery.data?.data ?? [];
  const localCountryId = countries.find((country) => country.iso2 === 'DZ')?.id ?? null;

  const pushToast = (kind: ToastKind, message: string): void => {
    toastId.current += 1;
    setToasts((previous) => [...previous, { id: toastId.current, kind, message }]);
  };

  const openCreate = (): void => {
    setEditing(null);
    setForm({
      payment_type_code: types[0]?.code ?? 'kata',
      country_id: '',
      member_role: '',
      amount: '',
      currency: 'DZD',
      valid_from: today,
      valid_to: '',
    });
    setErrorMessage(null);
    setModalOpen(true);
  };

  const openEdit = (rate: PaymentRateDTO): void => {
    setEditing(rate);
    setForm({
      payment_type_code: rate.payment_type.code,
      country_id: rate.country ? String(rate.country.id) : '',
      member_role: rate.member_role ?? '',
      amount: String(rate.amount),
      currency: rate.currency ?? 'DZD',
      valid_from: rate.valid_from,
      valid_to: rate.valid_to ?? '',
    });
    setErrorMessage(null);
    setModalOpen(true);
  };

  const save = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!form || !canManage) return;
    setSaving(true);
    setErrorMessage(null);
    try {
      if (editing) {
        await paymentService.updateRate(editing.id, {
          amount: Number(form.amount),
          currency: form.currency,
          valid_from: form.valid_from,
          valid_to: form.valid_to || null,
          active: editing.active,
        });
        pushToast('success', 'Tarif mis à jour.');
      } else {
        await paymentService.createRate({
          payment_type_code: form.payment_type_code,
          country_id: form.country_id ? Number(form.country_id) : null,
          member_role: form.member_role || null,
          amount: Number(form.amount),
          currency: form.currency,
          valid_from: form.valid_from || today,
          valid_to: form.valid_to || null,
        });
        pushToast('success', 'Tarif créé.');
      }
      setModalOpen(false);
      await ratesQuery.refetch();
    } catch (error) {
      setErrorMessage(apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const deactivate = async (rate: PaymentRateDTO): Promise<void> => {
    if (!window.confirm(`Désactiver le tarif #${rate.id} ? Aucune donnée ne sera supprimée.`)) return;
    try {
      await paymentService.deactivateRate(rate.id);
      pushToast('success', 'Tarif désactivé.');
      await ratesQuery.refetch();
    } catch (error) {
      setErrorMessage(apiMessage(error));
    }
  };

  /** Tarif actif et valide aujourd'hui pour un type et une portée donnés. */
  const findQuickRate = (
    code: PaymentCode,
    countryId: number | null,
    source: PaymentRateDTO[] = quickRates,
  ): PaymentRateDTO | undefined =>
    source
      .filter(
        (rate) =>
          rate.payment_type.code === code &&
          rate.member_role === null &&
          rate.active &&
          rate.valid_from <= today &&
          (rate.valid_to === null || rate.valid_to >= today) &&
          (countryId === null ? rate.country === null : rate.country?.id === countryId),
      )
      .sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0];

  const openQuick = async (): Promise<void> => {
    const countriesResult = countriesQuery.isLoading ? await countriesQuery.refetch() : null;
    const ratesResult = await quickRatesQuery.refetch();
    const source = ratesResult.data?.data ?? [];
    const allCountries = countriesResult?.data?.data ?? countriesQuery.data?.data ?? [];
    const dzId = allCountries.find((country) => country.iso2 === 'DZ')?.id ?? null;
    const values: Record<string, { local: string; foreign: string }> = {};
    const currencies: Record<string, QuickCurrencyValues> = {};
    for (const code of PAYMENT_CODES) {
      const localRate = findQuickRate(code, dzId, source);
      const foreignRate = findQuickRate(code, null, source);
      values[code] = {
        local: String(localRate?.amount ?? ''),
        foreign: String(foreignRate?.amount ?? ''),
      };
      currencies[code] = {
        local: localRate?.currency ?? 'DZD',
        foreign: foreignRate?.currency ?? 'EUR',
      };
    }
    setQuickValues(values);
    setQuickCurrencies(currencies);
    setQuickError(null);
    setQuickOpen(true);
  };

  const saveQuick = async (): Promise<void> => {
    if (!canManage) return;
    if (localCountryId === null) {
      setQuickError('Pays local (Algérie) introuvable dans la liste des pays.');
      return;
    }

    const entries: Array<{
      code: PaymentCode;
      countryId: number | null;
      amount: string;
      currency: PaymentCurrency;
    }> = [];
    for (const code of PAYMENT_CODES) {
      const value = quickValues[code];
      if (!value) continue;
      if (value.local.trim()) {
        entries.push({
          code,
          countryId: localCountryId,
          amount: value.local,
          currency: quickCurrencies[code]?.local ?? 'DZD',
        });
      }
      if (value.foreign.trim()) {
        entries.push({
          code,
          countryId: null,
          amount: value.foreign,
          currency: quickCurrencies[code]?.foreign ?? 'EUR',
        });
      }
    }
    for (const entry of entries) {
      const amount = Number(entry.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        setQuickError(
          `Montant invalide pour ${PAYMENT_TYPE_LABELS[entry.code]} (${entry.countryId === null ? 'étranger' : 'local'}).`,
        );
        return;
      }
    }

    setQuickSaving(true);
    setQuickError(null);
    try {
      for (const entry of entries) {
        const amount = Number(entry.amount);
        const existing = findQuickRate(entry.code, entry.countryId);
        if (existing) {
          await paymentService.updateRate(existing.id, { amount, currency: entry.currency });
        } else {
          await paymentService.createRate({
            payment_type_code: entry.code,
            country_id: entry.countryId,
            member_role: null,
            amount,
            currency: entry.currency,
            valid_from: today,
          });
        }
      }
      pushToast('success', 'Tarifs enregistrés.');
      setQuickOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['payments'] });
      await quickRatesQuery.refetch();
    } catch (error) {
      setQuickError(apiMessage(error));
    } finally {
      setQuickSaving(false);
    }
  };

  if (!canManage) {
    return (
      <PageShell title="Tarifs de paiement">
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          La configuration des tarifs est réservée aux administrateurs et au service financier.
        </p>
      </PageShell>
    );
  }

  return (
    <PageShell
      title="Tarifs de paiement"
      subtitle="Résolution : (pays, rôle) → (pays, tous rôles) → (tous pays, rôle) → défaut"
      actions={
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void openQuick()}
            className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-100"
          >
            Tarif
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white"
          >
            Nouveau tarif
          </button>
        </div>
      }
    >
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />

      <section className="mb-5 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-800">
        <p className="font-semibold">Aide à la résolution</p>
        <p className="mt-1">
          Un tarif avec <strong>Pays</strong> et <strong>Rôle</strong> NULL est le tarif par défaut,
          utilisé en dernier recours. Les tarifs doivent être actifs et valides à la date du jour
          (Africa/Algiers). Deux tarifs actifs ne peuvent pas chevaucher la même période pour le
          même triplet type/pays/rôle. Les tarifs peuvent être en DZD ou en EUR ; les transactions
          et les statuts de paiement restent en DZD (aucune conversion automatique).
        </p>
      </section>

      <section className="mb-5 flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <select
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value as PaymentCode | '')}
        >
          <option value="">Tous les types</option>
          {types.map((type) => (
            <option key={type.id} value={type.code}>{type.label}</option>
          ))}
        </select>
        <select
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          value={countryFilter}
          onChange={(event) => setCountryFilter(event.target.value)}
        >
          <option value="">Tous les pays</option>
          {countries.map((country) => (
            <option key={country.id} value={country.id}>{country.name}</option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={activeOnly}
            onChange={(event) => setActiveOnly(event.target.checked)}
          />
          Actifs uniquement
        </label>
      </section>

      {errorMessage && (
        <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{errorMessage}</p>
      )}
      {ratesQuery.isLoading && <Spinner />}
      {ratesQuery.isError && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {apiMessage(ratesQuery.error)}
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2">Type</th>
                <th className="px-4 py-2">Pays</th>
                <th className="px-4 py-2">Rôle</th>
                <th className="px-4 py-2 text-right">Montant</th>
                <th className="px-4 py-2">Validité</th>
                <th className="px-4 py-2">Actif</th>
                <th className="px-4 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rates.map((rate) => (
                <tr key={rate.id} className={`border-t border-slate-100 ${rate.active ? '' : 'text-slate-400'}`}>
                  <td className="px-4 py-2">{PAYMENT_TYPE_LABELS[rate.payment_type.code]}</td>
                  <td className="px-4 py-2">{rate.country?.name ?? 'Tous'}</td>
                  <td className="px-4 py-2">{rate.member_role ? MEMBER_ROLE_LABELS[rate.member_role] : 'Tous'}</td>
                  <td className="px-4 py-2 text-right font-semibold">
                    {formatAmount(rate.amount, rate.currency)}
                  </td>
                  <td className="px-4 py-2">
                    {rate.valid_from} → {rate.valid_to ?? '∞'}
                  </td>
                  <td className="px-4 py-2">{rate.active ? 'Oui' : 'Non'}</td>
                  <td className="px-4 py-2">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(rate)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700"
                      >
                        Éditer
                      </button>
                      {rate.active && (
                        <button
                          type="button"
                          onClick={() => void deactivate(rate)}
                          className="rounded border border-rose-300 px-2 py-1 text-xs font-semibold text-rose-700"
                        >
                          Désactiver
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rates.length === 0 && !ratesQuery.isLoading && (
            <p className="p-5 text-sm text-slate-500">Aucun tarif ne correspond aux filtres.</p>
          )}
        </div>
      </section>

      {modalOpen && form && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={(event) => void save(event)}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 className="text-lg font-semibold text-slate-900">
              {editing ? `Modifier le tarif #${editing.id}` : 'Nouveau tarif'}
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm text-slate-700">
                Type
                <select
                  disabled={!!editing}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  value={form.payment_type_code}
                  onChange={(event) => setForm({ ...form, payment_type_code: event.target.value as PaymentCode })}
                >
                  {types.map((type) => (
                    <option key={type.id} value={type.code}>{type.label}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-slate-700">
                Montant
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  value={form.amount}
                  onChange={(event) => setForm({ ...form, amount: event.target.value })}
                />
              </label>
              <label className="text-sm text-slate-700">
                Devise
                <select
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  value={form.currency}
                  onChange={(event) =>
                    setForm({ ...form, currency: event.target.value as PaymentCurrency })
                  }
                >
                  {PAYMENT_CURRENCIES.map((currency) => (
                    <option key={currency} value={currency}>
                      {PAYMENT_CURRENCY_LABELS[currency]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-slate-700">
                Pays (vide = tous)
                <select
                  disabled={!!editing}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  value={form.country_id}
                  onChange={(event) => setForm({ ...form, country_id: event.target.value })}
                >
                  <option value="">Tous les pays</option>
                  {countries.map((country) => (
                    <option key={country.id} value={country.id}>{country.name}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-slate-700">
                Rôle (vide = tous)
                <select
                  disabled={!!editing}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  value={form.member_role}
                  onChange={(event) => setForm({ ...form, member_role: event.target.value as MemberRole | '' })}
                >
                  <option value="">Tous les rôles</option>
                  {MEMBER_ROLES.map((role) => (
                    <option key={role} value={role}>{MEMBER_ROLE_LABELS[role]}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-slate-700">
                Valide à partir du
                <input
                  type="date"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  value={form.valid_from}
                  onChange={(event) => setForm({ ...form, valid_from: event.target.value })}
                />
              </label>
              <label className="text-sm text-slate-700">
                Valide jusqu’au (optionnel)
                <input
                  type="date"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  value={form.valid_to}
                  onChange={(event) => setForm({ ...form, valid_to: event.target.value })}
                />
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving || Number(form.amount) <= 0}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300"
              >
                {saving ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {quickOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Saisie rapide des tarifs</h2>
            <p className="mt-1 text-sm text-slate-500">
              Un montant et une devise par type de paiement. <strong>Local</strong> = Algérie
              (DZD par défaut), <strong>Étranger</strong> = tarif appliqué aux autres pays
              (EUR par défaut). La devise est modifiable pour chaque montant.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Type de paiement</th>
                    <th className="px-3 py-2">Local (DZD)</th>
                    <th className="px-3 py-2">Étranger (DZD)</th>
                  </tr>
                </thead>
                <tbody>
                  {PAYMENT_CODES.map((code) => (
                    <tr key={code} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium text-slate-700">{PAYMENT_TYPE_LABELS[code]}</td>
                      <td className="px-3 py-2">
                        <div className="flex gap-2">
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            aria-label={`Tarif local ${PAYMENT_TYPE_LABELS[code]}`}
                            className="w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2"
                            value={quickValues[code]?.local ?? ''}
                            onChange={(event) =>
                              setQuickValues((previous) => ({
                                ...previous,
                                [code]: {
                                  ...(previous[code] ?? { local: '', foreign: '' }),
                                  local: event.target.value,
                                },
                              }))
                            }
                          />
                          <select
                            aria-label={`Devise locale ${PAYMENT_TYPE_LABELS[code]}`}
                            className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
                            value={quickCurrencies[code]?.local ?? 'DZD'}
                            onChange={(event) =>
                              setQuickCurrencies((previous) => ({
                                ...previous,
                                [code]: {
                                  ...(previous[code] ?? { local: 'DZD', foreign: 'EUR' }),
                                  local: event.target.value as PaymentCurrency,
                                },
                              }))
                            }
                          >
                            {PAYMENT_CURRENCIES.map((currency) => (
                              <option key={currency} value={currency}>{currency}</option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex gap-2">
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            aria-label={`Tarif étranger ${PAYMENT_TYPE_LABELS[code]}`}
                            className="w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2"
                            value={quickValues[code]?.foreign ?? ''}
                            onChange={(event) =>
                              setQuickValues((previous) => ({
                                ...previous,
                                [code]: {
                                  ...(previous[code] ?? { local: '', foreign: '' }),
                                  foreign: event.target.value,
                                },
                              }))
                            }
                          />
                          <select
                            aria-label={`Devise étrangère ${PAYMENT_TYPE_LABELS[code]}`}
                            className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
                            value={quickCurrencies[code]?.foreign ?? 'EUR'}
                            onChange={(event) =>
                              setQuickCurrencies((previous) => ({
                                ...previous,
                                [code]: {
                                  ...(previous[code] ?? { local: 'DZD', foreign: 'EUR' }),
                                  foreign: event.target.value as PaymentCurrency,
                                },
                              }))
                            }
                          >
                            {PAYMENT_CURRENCIES.map((currency) => (
                              <option key={currency} value={currency}>{currency}</option>
                            ))}
                          </select>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {quickError && (
              <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                {quickError}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void saveQuick()}
                disabled={quickSaving}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300"
              >
                {quickSaving ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
