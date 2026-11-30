import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { formatAlgiersDateFr, useAlgiersDate } from '../../hooks/useAlgiersDate';
import { useAuth } from '../../hooks/useAuth';
import { memberService } from '../../services/memberService';
import { paymentService } from '../../services/paymentService';
import { reportService } from '../../services/reportService';
import { MEMBER_ROLE_LABELS, type CountryDTO } from '../../types/member';
import { PAYMENT_TYPE_LABELS } from '../../types/payment';
import {
  MEMBER_ROLES,
  PAYMENT_CODES,
  type MemberRole,
  type PaymentCode,
} from '../../types/participant';
import type { ReportQuery } from '../../types/report';
import { apiMessage } from '../../utils/apiMessage';
import { CountryBreakdownTable } from './CountryBreakdownTable';
import { ReportSummaryCards } from './ReportSummaryCards';
import { TypeBreakdownTable } from './TypeBreakdownTable';

interface ReportDraft {
  codes: PaymentCode[];
  isos: string[];
  role: MemberRole | '';
  from: string;
  to: string;
  includeZero: boolean;
  includeDetails: boolean;
}

const ALL_CODES: PaymentCode[] = [...PAYMENT_CODES];

function parseCodes(raw: string | null): PaymentCode[] {
  if (!raw) return ALL_CODES;
  const codes = raw
    .split(',')
    .map((code) => code.trim())
    .filter((code): code is PaymentCode => PAYMENT_CODES.includes(code as PaymentCode));
  return codes.length ? codes : ALL_CODES;
}

function draftFromParams(params: URLSearchParams): ReportDraft {
  const role = params.get('role') ?? '';
  return {
    codes: parseCodes(params.get('types')),
    isos: (params.get('countries') ?? '')
      .split(',')
      .map((iso) => iso.trim().toLowerCase())
      .filter(Boolean),
    role: MEMBER_ROLES.includes(role as MemberRole) ? (role as MemberRole) : '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    includeZero: ['1', 'true', 'oui'].includes((params.get('zero') ?? '').toLowerCase()),
    includeDetails: ['1', 'true', 'oui'].includes((params.get('details') ?? '').toLowerCase()),
  };
}

function toQuery(draft: ReportDraft, countries: CountryDTO[]): ReportQuery {
  return {
    payment_type_codes: draft.codes.length === PAYMENT_CODES.length ? undefined : draft.codes,
    country_ids: draft.isos.length
      ? countries
          .filter((country) => draft.isos.includes(country.iso2.toLowerCase()))
          .map((country) => country.id)
      : undefined,
    member_role: draft.role || undefined,
    from_date: draft.from || undefined,
    to_date: draft.to || undefined,
    include_zero: draft.includeZero,
    include_details: draft.includeDetails,
  };
}

function toggle<T>(values: T[], value: T): T[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}

export function ReportsPage(): React.JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams();
  const paramsKey = searchParams.toString();
  const [draft, setDraft] = useState<ReportDraft>(() => draftFromParams(new URLSearchParams(paramsKey)));
  const [generated, setGenerated] = useState<ReportQuery | null>(null);
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState<'xlsx' | 'pdf' | null>(null);
  const { hasAnyRole } = useAuth();
  const canExport = hasAnyRole(['admin', 'finance_manager']);
  const canViewAccounting = hasAnyRole(['admin', 'finance_manager', 'cashier']);
  const today = useAlgiersDate();

  const countriesQuery = useQuery({
    queryKey: ['countries'],
    queryFn: () => memberService.countries(),
  });
  const typesQuery = useQuery({
    queryKey: ['payments', 'types'],
    queryFn: () => paymentService.types(),
  });
  const countries = countriesQuery.data?.data ?? [];
  const types = typesQuery.data?.data ?? [];

  useEffect(() => {
    setDraft(draftFromParams(new URLSearchParams(paramsKey)));
  }, [paramsKey]);

  const reportQuery = useQuery({
    queryKey: ['reports', 'financial', generated],
    queryFn: () => reportService.get(generated!),
    enabled: generated !== null,
  });
  const report = reportQuery.data;

  const updateUrl = (nextDraft: ReportDraft): void => {
    setSearchParams(
      () => {
        const params = new URLSearchParams();
        if (nextDraft.codes.length !== PAYMENT_CODES.length) {
          params.set('types', nextDraft.codes.join(','));
        }
        if (nextDraft.isos.length) params.set('countries', nextDraft.isos.join(','));
        if (nextDraft.role) params.set('role', nextDraft.role);
        if (nextDraft.from) params.set('from', nextDraft.from);
        if (nextDraft.to) params.set('to', nextDraft.to);
        if (nextDraft.includeZero) params.set('zero', '1');
        if (nextDraft.includeDetails) params.set('details', '1');
        return params;
      },
      { replace: false },
    );
  };

  const generate = (): void => {
    if (draft.codes.length === 0) return;
    const query = toQuery(draft, countries);
    updateUrl(draft);
    setGenerated(query);
    setExportError('');
  };

  const reset = (): void => {
    const initial = draftFromParams(new URLSearchParams());
    setDraft(initial);
    setGenerated(null);
    setExportError('');
    setSearchParams(new URLSearchParams(), { replace: true });
  };

  const download = async (format: 'xlsx' | 'pdf'): Promise<void> => {
    if (!generated || !report) return;
    setExporting(format);
    setExportError('');
    try {
      await reportService.download(generated, format);
    } catch (error) {
      setExportError(
        apiMessage(error, error instanceof Error ? error.message : 'Export impossible.'),
      );
    } finally {
      setExporting(null);
    }
  };

  const isBusy = reportQuery.isLoading || countriesQuery.isLoading;
  const isEmpty = Boolean(report && report.summary.participants_count === 0);
  const allCountriesSelected = draft.isos.length === 0;
  const allTypesSelected = draft.codes.length === PAYMENT_CODES.length;

  return (
    <div className="reports-print">
      <PageShell
        title="Rapports financiers"
        subtitle="Analyse agrégée des paiements par pays et par type."
        actions={
          <div className="no-print flex flex-wrap items-center gap-2">
            {canViewAccounting && (
              <Link
                to="/accounting"
                className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-100"
              >
                Voir le dashboard comptable
              </Link>
            )}
            {canExport && report && (
              <>
                <button
                  type="button"
                  disabled={Boolean(exporting) || reportQuery.isFetching}
                  onClick={() => void download('xlsx')}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
                >
                  {exporting === 'xlsx' ? 'Export…' : '⬇ Exporter Excel'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(exporting) || reportQuery.isFetching}
                  onClick={() => void download('pdf')}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-50"
                >
                  {exporting === 'pdf' ? 'Export…' : '⬇ Exporter PDF'}
                </button>
              </>
            )}
            {!canExport && (
              <span className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600">
                Export réservé aux responsables financiers
              </span>
            )}
            {report && (
              <button
                type="button"
                onClick={() => window.print()}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                🖨 Imprimer
              </button>
            )}
          </div>
        }
      >
        <div className="reports-sticky sticky top-0 z-20">
          <section className="no-print mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <fieldset className="rounded-lg border border-slate-200 p-3">
                <legend className="px-1 text-xs font-semibold text-slate-600">Types de paiement</legend>
                <label className="mb-1 flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={allTypesSelected}
                    onChange={() => setDraft((current) => ({ ...current, codes: ALL_CODES }))}
                  />
                  Tous
                </label>
                <div className="max-h-36 space-y-1 overflow-y-auto">
                  {PAYMENT_CODES.map((code) => (
                    <label key={code} className="flex items-center gap-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={draft.codes.includes(code)}
                        onChange={() => setDraft((current) => ({ ...current, codes: toggle(current.codes, code) }))}
                      />
                      {types.find((type) => type.code === code)?.label ?? PAYMENT_TYPE_LABELS[code]}
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="rounded-lg border border-slate-200 p-3">
                <legend className="px-1 text-xs font-semibold text-slate-600">Pays</legend>
                <label className="mb-1 flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={allCountriesSelected}
                    onChange={() => setDraft((current) => ({ ...current, isos: [] }))}
                  />
                  Tous
                </label>
                <div className="max-h-36 space-y-1 overflow-y-auto">
                  {countries.map((country) => {
                    const iso = country.iso2.toLowerCase();
                    return (
                      <label key={country.id} className="flex items-center gap-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={allCountriesSelected || draft.isos.includes(iso)}
                          onChange={() =>
                            setDraft((current) => {
                              const effective = allCountriesSelected ? countries.map((item) => item.iso2.toLowerCase()) : current.isos;
                              const next = toggle(effective, iso);
                              return {
                                ...current,
                                isos: next.length === countries.length ? [] : next,
                              };
                            })
                          }
                        />
                        {country.name}
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  Rôle
                  <select
                    value={draft.role}
                    onChange={(event) => setDraft((current) => ({ ...current, role: event.target.value as MemberRole | '' }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">Tous les rôles</option>
                    {MEMBER_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {MEMBER_ROLE_LABELS[role]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  Du
                  <input
                    type="date"
                    value={draft.from}
                    onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  Au
                  <input
                    type="date"
                    value={draft.to}
                    onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <div className="flex flex-col gap-3">
                <label className="flex items-start gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={draft.includeZero}
                    onChange={(event) => setDraft((current) => ({ ...current, includeZero: event.target.checked }))}
                    className="mt-1"
                  />
                  Inclure les pays et types à zéro
                </label>
                <label className="flex items-start gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={draft.includeDetails}
                    onChange={(event) => setDraft((current) => ({ ...current, includeDetails: event.target.checked }))}
                    className="mt-1"
                  />
                  Inclure les détails par membre (export)
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={generate}
                    disabled={draft.codes.length === 0 || isBusy}
                    className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-50"
                  >
                    Générer le rapport
                  </button>
                  <button
                    type="button"
                    onClick={reset}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Réinitialiser
                  </button>
                </div>
                {reportQuery.isFetching && <Spinner label="Génération…" />}
              </div>
            </div>
          </section>
        </div>

        {exportError && (
          <p role="alert" className="no-print mb-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {exportError}
          </p>
        )}

        {!generated && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="text-lg font-medium text-slate-700">Sélectionnez des filtres et lancez la génération.</p>
            <p className="mt-2 text-sm text-slate-500">
              Les filtres sont enregistrés dans l’URL ; aucun appel n’est effectué avant le bouton « Générer ».
            </p>
            <Link to="/payment-status" className="mt-4 inline-block text-sm font-semibold text-orange-700 hover:underline">
              Voir l’état des paiements par membre →
            </Link>
          </div>
        )}

        {generated && reportQuery.isLoading && (
          <div className="space-y-3" aria-busy="true">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="h-24 animate-pulse rounded-2xl bg-slate-200" />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-slate-200" />
          </div>
        )}

        {generated && reportQuery.isError && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            <span>Impossible de générer le rapport : {apiMessage(reportQuery.error)}.</span>
            <button
              type="button"
              onClick={() => void reportQuery.refetch()}
              className="rounded-lg border border-rose-300 px-3 py-1 font-semibold hover:bg-rose-100"
            >
              Réessayer
            </button>
          </div>
        )}

        {generated && report && (
          <div className="space-y-4">
            <div className="reports-header-print flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                Rapport financier — {formatAlgiersDateFr(today)}
              </h2>
              <p className="text-sm text-slate-500">
                Généré à partir des transactions validées — devise DZD
              </p>
            </div>

            {report.summary.participants_count > 2000 && (
              <p className="no-print rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
                Rapport volumineux ({report.summary.participants_count} participants), l’export PDF peut prendre quelques secondes.
              </p>
            )}

            {isEmpty ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-500">
                Aucune donnée pour ces filtres.
              </div>
            ) : (
              <>
                <ReportSummaryCards summary={report.summary} />
                <CountryBreakdownTable report={report} />
                <TypeBreakdownTable report={report} />
                {report.details && report.details.length > 0 && (
                  <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <div className="overflow-x-auto">
                      <table className="reports-table w-full text-left text-xs">
                        <caption className="px-3 py-3 text-left text-sm font-semibold text-slate-700">
                          Détail par membre ({report.details.length} lignes)
                        </caption>
                        <thead className="bg-slate-50 text-slate-500">
                          <tr>
                            <th scope="col" className="px-3 py-2">ID</th>
                            <th scope="col" className="px-3 py-2">Nom</th>
                            <th scope="col" className="px-3 py-2">Pays</th>
                            <th scope="col" className="px-3 py-2">Rôle</th>
                            <th scope="col" className="px-3 py-2">Type</th>
                            <th scope="col" className="px-3 py-2">Statut</th>
                            <th scope="col" className="px-3 py-2 text-right">Attendu</th>
                            <th scope="col" className="px-3 py-2 text-right">Payé</th>
                            <th scope="col" className="px-3 py-2 text-right">Reste</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {report.details.map((detail, index) => (
                            <tr key={`${detail.member_id}-${detail.payment_type_code}-${index}`}>
                              <td className="px-3 py-2 font-medium text-slate-900">{detail.member_code}</td>
                              <td className="px-3 py-2">{detail.member_name}</td>
                              <td className="px-3 py-2">{detail.country_name}</td>
                              <td className="px-3 py-2">{MEMBER_ROLE_LABELS[detail.member_role]}</td>
                              <td className="px-3 py-2">{detail.payment_type_label}</td>
                              <td className="px-3 py-2">{detail.status === 'paid' ? 'Payé' : detail.status === 'partial' ? 'Partiel' : 'Non payé'}</td>
                              <td className="px-3 py-2 text-right">{detail.expected.toLocaleString('fr-FR')} DZD</td>
                              <td className="px-3 py-2 text-right">{detail.received.toLocaleString('fr-FR')} DZD</td>
                              <td className="px-3 py-2 text-right">{detail.remaining.toLocaleString('fr-FR')} DZD</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        )}
      </PageShell>
    </div>
  );
}
