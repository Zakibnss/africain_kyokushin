import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { memberService } from '../../services/memberService';
import { paymentService } from '../../services/paymentService';
import { MEMBER_ROLE_LABELS } from '../../types/member';
import { formatAmount, type GlobalPaymentStatus, type PaymentStatusParams, type PaymentStatusRow } from '../../types/payment';
import {
  MEMBER_ROLES,
  PAYMENT_CODES,
  type MemberRole,
  type PaymentCode,
} from '../../types/participant';
import { apiMessage } from '../../utils/apiMessage';
import {
  GLOBAL_STATUS_LABELS,
  GLOBAL_STATUS_STYLES,
  PAYMENT_TYPE_COLORS,
  STATUS_FILTER_LABELS,
  TYPE_HEADER_LABELS,
  TYPE_LEGEND_LABELS,
  TYPE_ORDER,
  type StatusFilterValue,
} from './constants';
import { MemberStatusDetailModal } from './MemberStatusDetailModal';
import { TypeStatusBadge } from './TypeStatusBadge';

const PAGE_SIZES = [25, 50, 100];
const STATUS_FILTERS: StatusFilterValue[] = ['all', 'none', 'partial', 'paid'];

type FilterMode = 'all' | 'country' | 'role';

function GlobalStatusBadge({ status }: { status: GlobalPaymentStatus }): React.JSX.Element {
  const style = GLOBAL_STATUS_STYLES[status];
  return (
    <span
      role="status"
      aria-label={`Statut global : ${GLOBAL_STATUS_LABELS[status]}`}
      style={{ backgroundColor: style.background, color: style.text }}
      className="inline-flex rounded-full px-2 py-1 text-xs font-semibold"
    >
      {GLOBAL_STATUS_LABELS[status]}
    </span>
  );
}

export function PaymentStatusPage(): React.JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams();
  const [selected, setSelected] = useState<PaymentStatusRow | null>(null);
  const { hasAnyRole } = useAuth();
  const canReadReports = hasAnyRole(['admin', 'finance_manager', 'cashier']);

  const countriesQuery = useQuery({
    queryKey: ['countries'],
    queryFn: () => memberService.countries(),
  });
  const countries = countriesQuery.data?.data ?? [];

  const countryParam = searchParams.get('country') ?? '';
  const country = countryParam
    ? countries.find((item) => item.iso2.toLowerCase() === countryParam.toLowerCase()) ??
      countries.find((item) => String(item.id) === countryParam)
    : undefined;
  const countryId = country ? String(country.id) : '';

  const roleParam = searchParams.get('role') ?? '';
  const role = MEMBER_ROLES.includes(roleParam as MemberRole) ? (roleParam as MemberRole) : '';

  const modeParam = searchParams.get('mode');
  const mode: FilterMode =
    modeParam === 'all' || modeParam === 'country' || modeParam === 'role'
      ? modeParam
      : countryId
        ? 'country'
        : role
          ? 'role'
          : 'all';

  const statusParam = searchParams.get('status') ?? 'all';
  const statusFilter: StatusFilterValue = STATUS_FILTERS.includes(statusParam as StatusFilterValue)
    ? (statusParam as StatusFilterValue)
    : 'all';

  const typeParam = searchParams.get('type') ?? '';
  const selectedTypes = typeParam
    .split(',')
    .filter((code): code is PaymentCode => PAYMENT_CODES.includes(code as PaymentCode));

  const search = searchParams.get('search') ?? '';
  const [searchDraft, setSearchDraft] = useState(search);
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const requestedSize = Number(searchParams.get('page_size') ?? '50');
  const pageSize = PAGE_SIZES.includes(requestedSize) ? requestedSize : 50;

  const query: PaymentStatusParams = {
    country_id: countryId ? Number(countryId) : undefined,
    role: role || undefined,
    search: search || undefined,
    status_filter: statusFilter,
    payment_type_codes: selectedTypes.length ? selectedTypes : undefined,
    page,
    page_size: pageSize,
  };

  const statusQuery = useQuery({
    queryKey: ['payments', 'status', countryId, role, search, statusFilter, typeParam, page, pageSize],
    queryFn: () => paymentService.getStatusList(query),
    enabled: !countriesQuery.isLoading,
  });

  const updateQuery = (mutate: (next: URLSearchParams) => void, replace = true): void => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        mutate(next);
        return next;
      },
      { replace },
    );
  };

  useEffect(() => setSearchDraft(search), [search]);
  useEffect(() => {
    if (searchDraft === search) return;
    const timer = window.setTimeout(() => {
      updateQuery((next) => {
        if (searchDraft) next.set('search', searchDraft);
        else next.delete('search');
        next.delete('page');
      });
    }, 300);
    return () => window.clearTimeout(timer);
    // `updateQuery` est volontairement exclu : il est recréé à chaque rendu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchDraft, search]);

  const closeModal = useCallback(() => setSelected(null), []);

  const changeMode = (next: FilterMode): void => {
    updateQuery((params) => {
      params.delete('mode');
      params.delete('country');
      params.delete('role');
      params.delete('page');
      if (next !== 'all') params.set('mode', next);
      if (next === 'role' && role) params.set('role', role);
    });
  };

  const resetFilters = (): void => {
    setSearchDraft('');
    setSearchParams(new URLSearchParams());
  };

  const rows = statusQuery.data?.data ?? [];
  const total = statusQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const firstRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastRow = Math.min(page * pageSize, total);

  return (
    <div className="payment-status-print">
      <PageShell
        title="État des paiements"
        subtitle="Vue d'ensemble des paiements par membre. Source : transactions validées."
        actions={
          canReadReports ? (
            <Link
              to="/reports"
              className="no-print rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-100"
            >
              Rapports financiers →
            </Link>
          ) : undefined
        }
      >
        <div className="payment-status-sticky sticky top-0 z-20">
          <section className="no-print mb-3 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-end gap-3 p-4">
              <div className="flex rounded-lg bg-slate-100 p-1" role="group" aria-label="Mode de filtrage">
                {(['all', 'country', 'role'] as FilterMode[]).map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={mode === item}
                    onClick={() => changeMode(item)}
                    className={clsx(
                      'rounded-md px-3 py-1.5 text-sm font-medium',
                      mode === item ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600',
                    )}
                  >
                    {item === 'all' ? 'Tous les membres' : item === 'country' ? 'Par pays' : 'Par rôle'}
                  </button>
                ))}
              </div>

              {mode !== 'all' && (
                <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
                  {mode === 'country' ? 'Pays' : 'Rôle'}
                  <select
                    aria-label={mode === 'country' ? 'Filtrer par pays' : 'Filtrer par rôle'}
                    value={mode === 'country' ? countryId : role}
                    onChange={(event) =>
                      updateQuery((next) => {
                        next.delete('page');
                        if (!event.target.value) next.delete(mode === 'country' ? 'country' : 'role');
                        else if (mode === 'country') {
                          const selectedCountry = countries.find((item) => String(item.id) === event.target.value);
                          if (selectedCountry) next.set('country', selectedCountry.iso2.toLowerCase());
                        } else next.set('role', event.target.value);
                      })
                    }
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">{mode === 'country' ? 'Tous les pays' : 'Tous les rôles'}</option>
                    {mode === 'country'
                      ? countries.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))
                      : MEMBER_ROLES.map((item) => (
                          <option key={item} value={item}>
                            {MEMBER_ROLE_LABELS[item]}
                          </option>
                        ))}
                  </select>
                </label>
              )}

              <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
                Type de paiement (Ctrl+clic pour plusieurs)
                <select
                  multiple
                  size={3}
                  aria-label="Type de paiement"
                  value={selectedTypes.length ? selectedTypes : ['']}
                  onChange={(event) =>
                    updateQuery((next) => {
                      const codes = Array.from(event.target.selectedOptions, (option) => option.value)
                        .filter((value): value is PaymentCode => PAYMENT_CODES.includes(value as PaymentCode));
                      if (codes.length) next.set('type', codes.join(','));
                      else next.delete('type');
                      next.delete('page');
                    })
                  }
                  className="rounded-lg border border-slate-300 px-2 py-1 text-sm text-slate-900"
                >
                  <option value="">Tous types</option>
                  {PAYMENT_CODES.map((code) => (
                    <option key={code} value={code}>
                      {TYPE_HEADER_LABELS[code]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
                Statut
                <select
                  aria-label="Statut global"
                  value={statusFilter}
                  onChange={(event) =>
                    updateQuery((next) => {
                      if (event.target.value === 'all') next.delete('status');
                      else next.set('status', event.target.value);
                      next.delete('page');
                    })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                >
                  {STATUS_FILTERS.map((value) => (
                    <option key={value} value={value}>
                      {STATUS_FILTER_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
                Recherche (ID ou nom)
                <input
                  type="search"
                  aria-label="Rechercher un membre par ID ou par nom"
                  value={searchDraft}
                  onChange={(event) => setSearchDraft(event.target.value)}
                  placeholder="K001, Dupont…"
                  className="w-56 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>

              <button
                type="button"
                onClick={resetFilters}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Réinitialiser
              </button>
              {statusQuery.isFetching && <Spinner label="…" />}
            </div>
          </section>

          <section
            aria-label="Légende des couleurs et des statuts"
            className="payment-status-legend mb-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-slate-700">
              {TYPE_ORDER.map((code) => (
                <li key={code} className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: PAYMENT_TYPE_COLORS[code].legend }}
                    className="size-3 rounded-full ring-1 ring-slate-300"
                  />
                  {TYPE_LEGEND_LABELS[code]}
                </li>
              ))}
              <li className="flex items-center gap-2">
                <span aria-hidden="true" style={{ backgroundColor: '#dc2626' }} className="size-3 rounded-full" />
                Aucun paiement : rouge
              </li>
            </ul>
            <p className="mt-2 text-xs text-slate-500">
              Libellés : Payé = intégral · Partiel = en cours · — = non payé · N/A = sans tarif.
              Statut global : Complet / Incomplet / Aucun paiement / N/A. La couleur n’est jamais le
              seul porteur d’information.
            </p>
          </section>
        </div>

        {statusQuery.isError && (
          <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            <span>Impossible de charger l’état des paiements : {apiMessage(statusQuery.error)}.</span>
            <button
              type="button"
              onClick={() => void statusQuery.refetch()}
              className="rounded-lg border border-rose-300 px-3 py-1 font-semibold hover:bg-rose-100"
            >
              Réessayer
            </button>
          </div>
        )}

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="payment-status-table w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-3 py-3">ID</th>
                  <th scope="col" className="px-3 py-3">Nom</th>
                  <th scope="col" className="px-3 py-3">Pays</th>
                  <th scope="col" className="px-3 py-3">Rôle</th>
                  {TYPE_ORDER.map((code) => (
                    <th scope="col" key={code} className="px-2 py-3 text-center">
                      {TYPE_HEADER_LABELS[code]}
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-3 text-right">Payé</th>
                  <th scope="col" className="px-3 py-3 text-right">Reste</th>
                  <th scope="col" className="px-3 py-3">Statut</th>
                  <th scope="col" className="no-print px-3 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {statusQuery.isLoading &&
                  Array.from({ length: 5 }, (_, index) => (
                    <tr key={`skeleton-${index}`}>
                      <td colSpan={13} className="px-3 py-4">
                        <div className="h-6 w-full animate-pulse rounded bg-slate-100" />
                      </td>
                    </tr>
                  ))}
                {!statusQuery.isLoading && rows.length === 0 && (
                  <tr>
                    <td colSpan={13} className="px-4 py-10 text-center text-slate-500">
                      Aucun membre ne correspond aux filtres.
                    </td>
                  </tr>
                )}
                {rows.map((row) => {
                  const byType = new Map(row.by_type.map((status) => [status.payment_type, status]));
                  const remaining = Math.max(0, row.total_expected - row.total_paid);
                  const rowBackground = GLOBAL_STATUS_STYLES[row.global_status].rowBackground;
                  return (
                    <tr key={row.member_id} style={rowBackground ? { backgroundColor: rowBackground } : undefined} className="hover:brightness-[0.98]">
                      <td className="whitespace-nowrap px-3 py-3 font-medium text-slate-900">{row.member_code}</td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {row.first_name} {row.last_name}
                      </td>
                      <td className="px-3 py-3">{row.country?.name ?? '—'}</td>
                      <td className="px-3 py-3">{MEMBER_ROLE_LABELS[row.role]}</td>
                      {TYPE_ORDER.map((code) => (
                        <td key={code} className="px-2 py-3 text-center">
                          <TypeStatusBadge code={code} status={byType.get(code)} />
                        </td>
                      ))}
                      <td className="whitespace-nowrap px-3 py-3 text-right">
                        {row.total_expected > 0 ? formatAmount(row.total_paid) : '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right">
                        {row.total_expected > 0 ? formatAmount(remaining) : '—'}
                      </td>
                      <td className="px-3 py-3"><GlobalStatusBadge status={row.global_status} /></td>
                      <td className="no-print px-3 py-3">
                        <div className="flex flex-wrap gap-2 text-xs font-semibold text-orange-700">
                          <button type="button" onClick={() => setSelected(row)} className="hover:underline">
                            Détail
                          </button>
                          <Link to={`/members/${encodeURIComponent(row.member_id)}`} className="hover:underline">
                            Fiche
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="no-print flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
            <span className="mr-auto">
              {firstRow}–{lastRow} sur {total}
            </span>
            <label htmlFor="payment-status-page-size" className="text-slate-500">
              Par page
            </label>
            <select
              id="payment-status-page-size"
              value={pageSize}
              onChange={(event) =>
                updateQuery((next) => {
                  next.set('page_size', event.target.value);
                  next.delete('page');
                })
              }
              className="rounded-lg border border-slate-300 px-2 py-1"
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => updateQuery((next) => next.set('page', String(page - 1)))}
              className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
            >
              Précédent
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => updateQuery((next) => next.set('page', String(page + 1)))}
              className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
            >
              Suivant
            </button>
          </div>
        </section>
      </PageShell>

      {selected && <MemberStatusDetailModal member={selected} onClose={closeModal} />}
    </div>
  );
}
