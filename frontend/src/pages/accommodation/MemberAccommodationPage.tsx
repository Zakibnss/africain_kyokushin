import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { accommodationService } from '../../services/accommodationService';
import { apiMessage } from '../../utils/apiMessage';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('fr-FR') : '—';
}

interface NavigationState {
  toast?: string;
}

export function MemberAccommodationPage(): React.JSX.Element {
  const { id = '' } = useParams<{ id: string }>();
  const location = useLocation();
  const navigationState = location.state as NavigationState | null;

  const query = useQuery({
    queryKey: ['accommodation', 'member-view', id],
    queryFn: () => accommodationService.member(id, UUID_RE.test(id) ? undefined : 'member_id'),
    enabled: id.trim().length > 0,
    retry: false,
  });
  const data = query.data;

  return (
    <PageShell
      title="Hébergement du participant"
      subtitle="Affectation actuelle et historique"
      actions={
        data && (
          <Link
            to={`/members/${data.member.uuid}`}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
          >
            Voir la fiche membre complète
          </Link>
        )
      }
    >
      {navigationState?.toast && (
        <p className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {navigationState.toast}
        </p>
      )}
      {query.isLoading && <Spinner />}
      {query.isError && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {apiMessage(query.error)}
        </p>
      )}
      {data && (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">
              {data.member.last_name} {data.member.first_name}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {data.member.member_id} · {data.member.country?.name ?? '—'} · {data.member.role}
            </p>
          </section>

          <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-lg font-semibold text-slate-900">Affectation actuelle</h2>
              <Link
                to={
                  data.current
                    ? `/accommodation/assign?member_id=${encodeURIComponent(data.member.uuid)}&room_id=${data.current.room.id}`
                    : `/accommodation/assign?member_id=${encodeURIComponent(data.member.uuid)}`
                }
                className="ml-auto rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white"
              >
                {data.current ? 'Changer' : 'Affecter'}
              </Link>
            </div>
            {data.current ? (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                <p className="font-semibold">
                  {data.current.block.name} — Chambre {data.current.room.room_number} (
                  {data.current.room.capacity} place(s))
                </p>
                <p className="mt-1">
                  Depuis le {formatDate(data.current.assigned_at)} · par{' '}
                  {data.current.assigned_by?.display_name ?? '—'}
                </p>
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-600">Aucune affectation active.</p>
            )}
          </section>

          <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Historique</h2>
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {data.history.map((item) => (
                <li key={item.id} className="flex flex-wrap gap-3 py-2">
                  <span className="font-medium">
                    {item.block?.name ?? '—'} / {item.room?.room_number ?? '—'}
                  </span>
                  <span className="text-slate-500">{formatDate(item.assigned_at)}</span>
                  <span
                    className={
                      item.status === 'active'
                        ? 'font-semibold text-emerald-700'
                        : 'font-semibold text-slate-500'
                    }
                  >
                    {item.status === 'active' ? 'Actif' : 'Retiré'}
                  </span>
                  {item.cancelled_at && (
                    <span className="text-slate-500">fin : {formatDate(item.cancelled_at)}</span>
                  )}
                  {item.notes && <span className="text-slate-500">· {item.notes}</span>}
                </li>
              ))}
              {data.history.length === 0 && (
                <li className="py-2 text-slate-500">Aucune affectation enregistrée.</li>
              )}
            </ul>
          </section>
        </>
      )}
    </PageShell>
  );
}
