import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import {
  formatAlgiersDateFr,
  formatAlgiersTime,
  useAlgiersDate,
} from '../../hooks/useAlgiersDate';
import { cateringService } from '../../services/cateringService';
import {
  MEAL_LABELS,
  MEAL_TYPES,
  type MealType,
  type NotDistributedDTO,
  type ReportedDistributionDTO,
} from '../../types/catering';
import { apiMessage } from '../../utils/apiMessage';

const PAGE_SIZE = 20;

export function CateringReportsPage(): React.JSX.Element {
  const today = useAlgiersDate();
  const { hasAnyRole } = useAuth();
  const canScan = hasAnyRole(['admin', 'catering_manager']);
  const [date, setDate] = useState<string>(today);
  const [meal, setMeal] = useState<MealType | 'all'>('all');
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<'distributed' | 'missing'>('distributed');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    setDate(today);
  }, [today]);

  useEffect(() => {
    setPage(1);
  }, [date, meal]);

  const reportQuery = useQuery({
    queryKey: ['catering', 'reports', date, meal, page],
    queryFn: () =>
      cateringService.reports({
        date,
        meal: meal === 'all' ? undefined : meal,
        page,
        page_size: PAGE_SIZE,
      }),
  });
  const report = reportQuery.data;
  const pagination = report?.pagination;
  const rows: Array<ReportedDistributionDTO | NotDistributedDTO> =
    tab === 'distributed' ? report?.distributions ?? [] : report?.not_distributed ?? [];
  const totalRows =
    tab === 'distributed' ? pagination?.total_distributed ?? 0 : pagination?.total_not_distributed ?? 0;

  const actions = (
    <div className="flex flex-wrap gap-2">
      {canScan && (
        <Link
          to="/catering/scan"
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Aller au scan
        </Link>
      )}
      <button
        type="button"
        disabled={meal === 'all' || exporting}
        onClick={() => {
          if (meal === 'all') return;
          setExporting(true);
          setExportError(null);
          void cateringService
            .downloadExport(date, meal)
            .catch((error: unknown) => setExportError(apiMessage(error, 'Export impossible.')))
            .finally(() => setExporting(false));
        }}
        className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
        title={meal === 'all' ? 'Sélectionnez un repas pour exporter' : 'Télécharger le fichier XLSX'}
      >
        {exporting ? 'Export…' : 'Exporter XLSX'}
      </button>
    </div>
  );

  return (
    <PageShell
      title="Rapport de restauration"
      subtitle="Distributions par repas et liste des participants non servis"
      actions={actions}
    >
      <div className="mb-6 flex flex-wrap items-end gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
          Date (Africa/Algiers)
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
          Repas
          <select
            value={meal}
            onChange={(event) => setMeal(event.target.value as MealType | 'all')}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
          >
            <option value="all">Tous</option>
            {MEAL_TYPES.map((item) => (
              <option key={item} value={item}>
                {MEAL_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <p className="ml-auto text-sm text-slate-500">
          {formatAlgiersDateFr(date)} · fuseau Africa/Algiers
        </p>
      </div>

      {reportQuery.isLoading && <Spinner />}
      {reportQuery.isError && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          Impossible de charger le rapport : {apiMessage(reportQuery.error)}.
        </p>
      )}
      {exportError && (
        <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {exportError}
        </p>
      )}

      {report && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {MEAL_TYPES.map((item) => {
              const total = report.totals[item];
              return (
                <div key={item} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {MEAL_LABELS[item]}
                  </p>
                  <p className="mt-2 text-3xl font-bold text-slate-900">
                    {total.distributed}/{total.total_expected}
                  </p>
                  <p
                    className={`mt-1 text-sm ${total.remaining < 0 ? 'text-rose-600' : 'text-slate-500'}`}
                  >
                    {total.remaining} restant{total.remaining > 1 ? 's' : ''}
                  </p>
                </div>
              );
            })}
          </div>

          {meal === 'all' ? (
            <p className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              Sélectionnez un repas pour afficher les listes et exporter le fichier XLSX.
            </p>
          ) : (
            <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setTab('distributed')}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                    tab === 'distributed'
                      ? 'bg-orange-600 text-white'
                      : 'border border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  Distribués ({pagination?.total_distributed ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('missing')}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                    tab === 'missing'
                      ? 'bg-orange-600 text-white'
                      : 'border border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  Non distribués ({pagination?.total_not_distributed ?? 0})
                </button>
              </div>

              {rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">Aucune ligne à afficher.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="text-xs uppercase text-slate-500">
                      <tr>
                        <th className="py-2">ID</th>
                        <th className="py-2">Prénom</th>
                        <th className="py-2">Nom</th>
                        <th className="py-2">Pays</th>
                        <th className="py-2">Rôle</th>
                        {tab === 'distributed' && (
                          <>
                            <th className="py-2">Heure</th>
                            <th className="py-2">Validé par</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.member_id} className="border-t border-slate-100">
                          <td className="py-2 font-mono">{row.member_code}</td>
                          <td className="py-2">{row.first_name}</td>
                          <td className="py-2">{row.last_name}</td>
                          <td className="py-2">{row.country?.name ?? '—'}</td>
                          <td className="py-2">{row.role}</td>
                          {tab === 'distributed' && (
                            <>
                              <td className="py-2 font-mono">
                                {'validated_at' in row ? formatAlgiersTime(row.validated_at) : '—'}
                              </td>
                              <td className="py-2">
                                {'validated_by_name' in row ? row.validated_by_name : '—'}
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
                <span>
                  {totalRows} ligne{totalRows > 1 ? 's' : ''} · page {pagination?.page ?? 1}/
                  {pagination?.total_pages ?? 1}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((value) => Math.max(1, value - 1))}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
                  >
                    Précédent
                  </button>
                  <button
                    type="button"
                    disabled={!pagination || page >= pagination.total_pages}
                    onClick={() => setPage((value) => value + 1)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
                  >
                    Suivant
                  </button>
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </PageShell>
  );
}
