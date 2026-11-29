import { Link } from 'react-router-dom';
import { PageShell } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';

export function ReceiptsHomePage(): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const canWrite = hasAnyRole(['admin', 'cashier', 'finance_manager']);

  const cards = [
    {
      to: '/receipts/generate',
      title: 'Générer un reçu individuel',
      description: 'Sélectionner un participant et les prestations réellement payées.',
      tone: 'border-orange-200 bg-orange-50 text-orange-900',
    },
    {
      to: '/receipts/list',
      title: 'Rechercher un reçu',
      description: 'Historique par numéro, participant, transaction, statut ou période.',
      tone: 'border-sky-200 bg-sky-50 text-sky-900',
    },
  ];

  return (
    <PageShell
      title="Reçus"
      subtitle="Génération, consultation, réimpression et annulation — Africa/Algiers"
      actions={
        canWrite ? (
          <Link
            to="/receipts/generate"
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
          >
            Nouveau reçu
          </Link>
        ) : undefined
      }
    >
      {!canWrite ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          Vous n’avez pas les droits pour consulter les reçus.
        </p>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2">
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

          <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
              Règles de génération
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-slate-600">
              <li>Un reçu ne peut être généré que pour des paiements effectifs.</li>
              <li>Les paiements partiels sont attestés avec le reste dû affiché.</li>
              <li>
                Un reçu est lié à une transaction : plusieurs transactions donnent plusieurs reçus,
                imprimables ensemble.
              </li>
              <li>Les reçus émis ne peuvent pas être supprimés, seulement annulés.</li>
              <li>Annuler un reçu n’annule pas la transaction sous-jacente.</li>
            </ul>
          </section>
        </>
      )}
    </PageShell>
  );
}
