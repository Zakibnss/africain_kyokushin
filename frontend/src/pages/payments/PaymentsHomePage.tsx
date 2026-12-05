import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { PageShell } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { paymentService } from '../../services/paymentService';
import { formatAmount } from '../../types/payment';
import { apiMessage } from '../../utils/apiMessage';

export function PaymentsHomePage(): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const canWrite = hasAnyRole(['admin', 'cashier', 'finance_manager']);
  const canManageRates = hasAnyRole(['admin', 'finance_manager']);
  const canViewStatus = hasAnyRole([
    'admin',
    'cashier',
    'finance_manager',
    'member_manager',
  ]);
  const canViewAccounting = hasAnyRole(['admin', 'finance_manager', 'cashier']);

  const summaryQuery = useQuery({
    queryKey: ['payments', 'summary'],
    queryFn: () => paymentService.status({ summary: true, page_size: 1 }),
    enabled: canWrite,
  });
  const summary = summaryQuery.data?.summary;

  const cards = [
    {
      to: '/payments/individual',
      title: 'Paiement individuel',
      description: 'Enregistrer le paiement d’un participant pour un type donné.',
      tone: 'border-orange-200 bg-orange-50 text-orange-800',
    },
    {
      to: '/payments/collective',
      title: 'Paiement collectif',
      description: 'Payer plusieurs membres d’un pays avec un prix par personne.',
      tone: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    },
    {
      to: '/payments/new',
      title: 'Nouveau paiement multi-types',
      description: 'Paiement individuel ou collectif avec plusieurs types de paiement.',
      tone: 'border-purple-200 bg-purple-50 text-purple-800',
    },
    {
      to: '/payments/member',
      title: 'Historique d’un membre',
      description: 'Consulter les transactions, les montants et les statuts par type.',
      tone: 'border-sky-200 bg-sky-50 text-sky-800',
    },
  ];
  if (canViewStatus) {
    cards.push({
      to: '/payment-status',
      title: 'État global des paiements',
      description: 'Tableau color-coded par membre, filtres partageables et fiche détaillée.',
      tone: 'border-slate-200 bg-slate-50 text-slate-800',
    });
  }
  if (canManageRates) {
    cards.push({
      to: '/payments/rates',
      title: 'Configurer les tarifs',
      description: 'Définir les montants attendus par type, pays et rôle.',
      tone: 'border-violet-200 bg-violet-50 text-violet-800',
    });
  }

  return (
    <PageShell
      title="Paiements"
      subtitle="Encaissements individuels et collectifs — Africa/Algiers"
      actions={
        <div className="flex flex-wrap gap-2">
          {canViewStatus && (
            <Link
              to="/payment-status"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              État global
            </Link>
          )}
          {canViewAccounting && (
            <Link
              to="/accounting"
              className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-100"
            >
              Voir le dashboard comptable
            </Link>
          )}
          {canWrite && (
            <Link
              to="/payments/individual"
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
            >
              Nouveau paiement
            </Link>
          )}
        </div>
      }
    >
      {!canWrite ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          Vous n’avez pas les droits pour consulter les paiements.
        </p>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Encaissé aujourd’hui
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {summary ? formatAmount(summary.total_amount) : '—'}
              </p>
              <p className="mt-1 text-sm text-slate-500">
                {summary?.date ?? 'Date serveur en cours de chargement'}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Transactions validées aujourd’hui
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-900">{summary?.count ?? '—'}</p>
              <p className="mt-1 text-sm text-slate-500">Annulations exclues</p>
            </div>
          </section>
          {summaryQuery.isError && (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              KPI indisponibles : {apiMessage(summaryQuery.error)}
            </p>
          )}

          <section className="mt-6 grid gap-4 sm:grid-cols-2">
            {cards.map((card) => (
              <Link
                key={card.to}
                to={card.to}
                className={`rounded-2xl border p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${card.tone}`}
              >
                <h2 className="text-lg font-semibold">{card.title}</h2>
                <p className="mt-2 text-sm opacity-80">{card.description}</p>
                <span className="mt-4 inline-block text-sm font-semibold">Ouvrir →</span>
              </Link>
            ))}
          </section>

          <p className="mt-6 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
            Le total d’un paiement collectif est toujours recalculé par le serveur. Les reçus
            se génèrent depuis la fiche d’une transaction validée ou depuis le menu « Reçus ».
          </p>
        </>
      )}
    </PageShell>
  );
}
