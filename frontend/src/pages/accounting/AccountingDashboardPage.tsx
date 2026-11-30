import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCard } from '../../components/accounting/AlertCard';
import { HorizontalBarChart } from '../../components/accounting/HorizontalBarChart';
import { KpiCard } from '../../components/accounting/KpiCard';
import { PeriodTabs } from '../../components/accounting/PeriodTabs';
import { RecentCancellationsTable } from '../../components/accounting/RecentCancellationsTable';
import { RecentTransactionsTable } from '../../components/accounting/RecentTransactionsTable';
import { PageShell, Spinner } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { accountingService } from '../../services/accountingService';
import { formatAmount } from '../../types/payment';
import type { AccountingDashboardQuery, AccountingPeriod } from '../../types/accounting';
import { apiMessage } from '../../utils/apiMessage';

function DashboardSkeleton(): React.JSX.Element {
  return (
    <div className="animate-pulse space-y-4" aria-label="Chargement du dashboard comptable">
      <div className="h-16 rounded-2xl bg-slate-200" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="h-36 rounded-2xl bg-slate-200" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-64 rounded-2xl bg-slate-200" />
        <div className="h-64 rounded-2xl bg-slate-200" />
      </div>
      <div className="h-80 rounded-2xl bg-slate-200" />
    </div>
  );
}

export function AccountingDashboardPage(): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const [period, setPeriod] = useState<AccountingPeriod>('all');
  const [customActive, setCustomActive] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [applied, setApplied] = useState<Pick<AccountingDashboardQuery, 'from_date' | 'to_date'>>({});
  const [debounced, setDebounced] = useState<AccountingDashboardQuery>({ period: 'all' });
  const [isVisible, setIsVisible] = useState(!document.hidden);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebounced({ period, ...applied }),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [period, applied]);

  const query = useQuery({
    queryKey: [
      'accounting',
      'dashboard',
      debounced.period,
      debounced.from_date ?? null,
      debounced.to_date ?? null,
    ],
    queryFn: () => accountingService.dashboard(debounced),
    refetchInterval: isVisible ? 60_000 : false,
    placeholderData: (previous) => previous,
  });

  const wasHidden = useRef(document.hidden);
  useEffect(() => {
    const onVisibilityChange = (): void => {
      const visible = !document.hidden;
      setIsVisible(visible);
      if (!visible) {
        wasHidden.current = true;
        return;
      }
      if (wasHidden.current) {
        wasHidden.current = false;
        void query.refetch();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [query.refetch]);

  const canExport = hasAnyRole(['admin', 'finance_manager']);
  const data = query.data;
  const isEmpty =
    data !== undefined &&
    data.kpis.transactions_validated + data.kpis.transactions_cancelled === 0;

  return (
    <PageShell
      title="Comptabilité"
      subtitle="Vue d'ensemble financière de la compétition."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <Link
              to="/reports"
              className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-100"
            >
              Exporter via Rapports ↗
            </Link>
          )}
          <button
            type="button"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
          >
            {query.isFetching ? <Spinner label="Actualisation…" /> : 'Actualiser'}
          </button>
        </div>
      }
    >
      <PeriodTabs
        period={period}
        customActive={customActive}
        from={from}
        to={to}
        busy={query.isFetching}
        onPeriodChange={(next) => {
          setPeriod(next);
          setCustomActive(false);
          setApplied({});
        }}
        onOpenCustom={() => {
          setCustomActive(true);
          setApplied({});
        }}
        onFromChange={setFrom}
        onToChange={setTo}
        onApplyCustom={() => setApplied({ from_date: from, to_date: to })}
      />

      <div className="mt-4">
        {query.isLoading ? (
          <DashboardSkeleton />
        ) : query.isError || !data ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6" role="alert">
            <p className="text-sm font-semibold text-rose-800">
              {apiMessage(query.error, 'Impossible de charger le dashboard comptable.')}
            </p>
            <button
              type="button"
              onClick={() => void query.refetch()}
              className="mt-3 rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800"
            >
              Réessayer
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                Période : <strong className="text-slate-700">{data.period.label}</strong> ·{' '}
                {data.period.from} → {data.period.to}
              </span>
              <span>
                Aujourd’hui ({data.today.date}) : {formatAmount(data.today.total_received)} ·{' '}
                {data.today.transactions_count} transaction(s)
                {data.today.last_transaction_at ? ` · dernière à ${data.today.last_transaction_at}` : ''}
              </span>
            </div>

            {isEmpty && (
              <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
                Aucune transaction sur cette période.
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard
                icon="DA"
                label="Total reçu"
                value={formatAmount(data.kpis.total_received)}
                subtitle={`Aujourd’hui : ${formatAmount(data.today.total_received)}`}
                tone="emerald"
                href="/reports?types=all&countries=all"
              />
              <KpiCard
                icon="TX"
                label="Transactions"
                value={`${data.kpis.transactions_validated} validées`}
                subtitle={`${data.kpis.transactions_cancelled} annulée(s)`}
                tone="sky"
                href="/payments?status=cancelled"
              />
              <KpiCard
                icon="RC"
                label="Reçus émis"
                value={`${data.kpis.receipts_issued} émis`}
                subtitle={`${data.kpis.receipts_cancelled} annulé(s)`}
                tone="amber"
              />
              <KpiCard
                icon="MB"
                label="Membres"
                value={`${data.kpis.members_paid} payés`}
                subtitle={`${data.kpis.members_partial} partiels · ${data.kpis.members_unpaid} impayés`}
                tone="violet"
                href="/payment-status?status=none"
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <HorizontalBarChart
                title="Revenus par type"
                rows={data.by_payment_type.map((row) => ({
                  label: row.label,
                  value: row.received,
                  hint: `${row.transactions_count} transaction(s) · attendu ${formatAmount(row.expected)}`,
                }))}
              />
              <HorizontalBarChart
                title="Revenus par pays"
                rows={data.by_country.map((row) => ({
                  label: row.iso2 ? `${row.country_name} (${row.iso2})` : row.country_name,
                  value: row.received,
                  hint: `${row.paid_count}/${row.members_count} membre(s) payé(s)`,
                }))}
                emptyLabel="Aucun pays configuré."
              />
            </div>

            {data.alerts.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-sm font-bold text-slate-900">Alertes</h2>
                {data.alerts.map((alert, index) => (
                  <AlertCard key={`${alert.type}-${index}`} alert={alert} />
                ))}
              </section>
            )}

            <RecentTransactionsTable rows={data.recent_transactions} />
            <RecentCancellationsTable rows={data.recent_cancellations} />
          </div>
        )}
      </div>
    </PageShell>
  );
}
