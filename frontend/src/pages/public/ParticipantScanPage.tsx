import { useParams } from 'react-router-dom';
import { AccommodationInfo } from '../../components/participant/AccommodationInfo';
import { DailyMeals } from '../../components/participant/DailyMeals';
import { PaymentStatus } from '../../components/participant/PaymentStatus';
import { usePublicParticipant } from '../../hooks/usePublicParticipant';
import type { MemberRole } from '../../types/participant';

const ROLE_LABELS: Record<MemberRole, string> = {
  athlete: 'Athlète',
  coach: 'Coach',
  referee: 'Arbitre',
  organizer: 'Organisateur',
  vip: 'VIP',
  doctor: 'Médecin',
  companion: 'Accompagnant',
};

function MessageScreen({ title, detail }: { title: string; detail: string }): React.JSX.Element {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        <p className="mt-2 text-sm text-slate-600">{detail}</p>
      </div>
    </div>
  );
}

export function ParticipantScanPage(): React.JSX.Element {
  const { registration_id: registrationId } = useParams<{ registration_id: string }>();
  const { data, isLoading, error, errorCode, isFetching, refetch } =
    usePublicParticipant(registrationId);

  if (isLoading) {
    return <MessageScreen title="Lecture du QR code…" detail="Veuillez patienter." />;
  }

  if (errorCode === 'invalid_format') {
    return <MessageScreen title="Identifiant invalide." detail="Vérifiez le numéro inscrit sur la carte." />;
  }

  if (errorCode === 'invalid_registration') {
    return <MessageScreen title="QR code invalide ou révoqué." detail="Demandez une nouvelle carte au staff." />;
  }

  if (errorCode === 'rate_limit_exceeded') {
    return <MessageScreen title="Trop de scans, réessayez dans une minute." detail="Patientez puis réessayez." />;
  }

  if (error || !data) {
    return <MessageScreen title="Impossible d'afficher la fiche." detail="Réessayez dans un instant." />;
  }

  const { participant, payments, meals_today, accommodation } = data;

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="rounded-2xl bg-slate-900 p-6 text-white shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-semibold uppercase tracking-[0.3em] text-orange-400">
              Participant
            </span>
            <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-400/30">
              QR valide
            </span>
          </div>
          <h1 className="mt-4 text-3xl font-bold uppercase tracking-wide">
            {participant.first_name} {participant.last_name}
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            {participant.member_id} · {participant.country.name} · {ROLE_LABELS[participant.role]}
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="mt-5 rounded-lg border border-slate-600 px-3 py-1.5 text-sm text-slate-200 hover:bg-white/10 disabled:opacity-50"
          >
            {isFetching ? 'Actualisation…' : 'Actualiser'}
          </button>
        </header>

        <PaymentStatus payments={payments} />
        <DailyMeals meals={meals_today} />
        <AccommodationInfo accommodation={accommodation} />

        <p className="pb-4 text-center text-xs text-slate-400">
          Fiche publique — aucun montant ni donnée personnelle supplémentaire n'est affiché.
        </p>
      </div>
    </div>
  );
}
