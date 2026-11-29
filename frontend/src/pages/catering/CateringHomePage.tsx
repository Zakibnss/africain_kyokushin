import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { formatAlgiersDateFr, useAlgiersDate } from '../../hooks/useAlgiersDate';
import { cateringService } from '../../services/cateringService';
import { MEAL_LABELS, MEAL_TYPES } from '../../types/catering';
import { apiMessage } from '../../utils/apiMessage';

export function CateringHomePage(): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const today = useAlgiersDate();
  const canScan = hasAnyRole(['admin', 'catering_manager']);
  const canReport = hasAnyRole(['admin', 'catering_manager', 'finance_manager']);

  const reportQuery = useQuery({
    queryKey: ['catering', 'reports', today],
    queryFn: () => cateringService.reports({ date: today }),
  });
  const report = reportQuery.data;

  const actions = (
    <div className="flex flex-wrap gap-2">
      {canScan && (
        <Link
          to="/catering/scan"
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
        >
          Ouvrir l’écran de scan
        </Link>
      )}
      {canReport && (
        <Link
          to="/catering/reports"
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Rapport du jour
        </Link>
      )}
    </div>
  );

  return (
    <PageShell
      title="Restauration"
      subtitle="Validation des repas et suivi des distributions"
      actions={actions}
    >
      <div className="mb-6 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <p className="text-sm font-medium text-slate-700">
          Date serveur : <span className="font-mono text-base">{today}</span>{' '}
          <span className="text-slate-500">(Africa/Algiers)</span>
        </p>
        <p className="mt-1 text-xs text-slate-500">Affichage : {formatAlgiersDateFr(today)}</p>
      </div>

      {reportQuery.isLoading && <Spinner />}
      {reportQuery.isError && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          Impossible de charger les totaux : {apiMessage(reportQuery.error)}.
        </p>
      )}

      {report && (
        <div className="grid gap-4 sm:grid-cols-3">
          {MEAL_TYPES.map((meal) => {
            const total = report.totals[meal];
            return (
              <div key={meal} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {MEAL_LABELS[meal]}
                </p>
                <p className="mt-2 text-3xl font-bold text-slate-900">
                  {total.distributed}/{total.total_expected}
                </p>
                <p className="mt-1 text-sm text-slate-500">distribués · {total.remaining} restants</p>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Validation</h2>
          <p className="mt-2 text-sm text-slate-600">
            Scannez le QR ou saisissez le code du participant, puis validez le repas du jour.
          </p>
          {canScan ? (
            <Link
              to="/catering/scan"
              className="mt-4 inline-flex rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
            >
              Aller à l’écran de scan →
            </Link>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              La validation est réservée aux administrateurs et agents restauration.
            </p>
          )}
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Rapports</h2>
          <p className="mt-2 text-sm text-slate-600">
            Consultez les listes de participants servis et non servis, puis exportez en XLSX.
          </p>
          {canReport ? (
            <Link
              to="/catering/reports"
              className="mt-4 inline-flex rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Ouvrir le rapport du jour →
            </Link>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              Les rapports sont accessibles aux administrateurs, agents restauration et finance.
            </p>
          )}
        </section>
      </div>
    </PageShell>
  );
}
