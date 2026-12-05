import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { accommodationService } from '../../services/accommodationService';
import { apiMessage } from '../../utils/apiMessage';

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('fr-FR') : '—';
}

export function RoomDetailPage(): React.JSX.Element {
  const { id = '' } = useParams<{ id: string }>();
  const roomId = Number(id);
  const queryClient = useQueryClient();
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(['admin', 'accommodation_manager']);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [toastId, setToastId] = useState(0);

  const summaryQuery = useQuery({
    queryKey: ['accommodation', 'rooms', 'detail', roomId],
    queryFn: () => accommodationService.rooms({ include: 'residents' }),
    enabled: Number.isSafeInteger(roomId) && roomId > 0,
  });
  const summary = summaryQuery.data?.find((room) => room.id === roomId);

  const detailQuery = useQuery({
    queryKey: [
      'accommodation',
      'room',
      summary?.block.id,
      summary?.room_number,
    ],
    queryFn: () =>
      accommodationService.room({
        block_id: summary!.block.id,
        room_number: summary!.room_number,
        include_history: true,
      }),
    enabled: !!summary,
  });
  const detail = detailQuery.data;

  const pushToast = (kind: ToastKind, message: string): void => {
    const next = toastId + 1;
    setToastId(next);
    setToasts((previous) => [...previous, { id: next, kind, message }]);
  };

  const removeResident = async (assignmentId: string, label: string): Promise<void> => {
    const reason = window.prompt(`Motif du retrait de ${label} (optionnel) :`) ?? undefined;
    try {
      await accommodationService.cancelAssignment(assignmentId, reason || undefined);
      pushToast('success', `Affectation de ${label} annulée.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accommodation', 'rooms'] }),
        queryClient.invalidateQueries({ queryKey: ['accommodation', 'room'] }),
        queryClient.invalidateQueries({ queryKey: ['accommodation', 'occupancy'] }),
      ]);
    } catch (error) {
      pushToast('error', apiMessage(error));
    }
  };

  if (!Number.isSafeInteger(roomId) || roomId <= 0) {
    return (
      <PageShell title="Chambre">
        <p className="text-sm text-rose-600">Identifiant de chambre invalide.</p>
      </PageShell>
    );
  }

  const room = detail?.room ?? summary;
  const residents = detail?.residents ?? summary?.residents ?? [];

  return (
    <PageShell
      title={room ? `${room.block.name} — Chambre ${room.room_number}` : 'Chambre'}
      subtitle="Résidents, capacité et historique"
      actions={
        canManage ? (
          <>
            <Link
              to="/accommodation/blocks"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Modifier la chambre
            </Link>
            <Link
              to={`/accommodation/room/${roomId}/assign-multi`}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white ml-3"
            >
              Affecter des participants
            </Link>
          </>
        ) : undefined
      }
    >
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
      {(summaryQuery.isLoading || detailQuery.isLoading) && <Spinner />}
      {summaryQuery.isError && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {apiMessage(summaryQuery.error)}
        </p>
      )}
      {!summaryQuery.isLoading && !summary && (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          Chambre introuvable. <Link to="/accommodation/search" className="underline">Rechercher</Link>
        </p>
      )}

      {room && (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase text-slate-500">Capacité</p>
              <p className="text-xl font-bold">{room.capacity}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase text-slate-500">Occupés</p>
              <p className="text-xl font-bold">{room.occupied}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase text-slate-500">Libres</p>
              <p className="text-xl font-bold">{room.free}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase text-slate-500">Statut</p>
              <p className="mt-1 font-semibold">
                {'is_full' in room && room.is_full ? 'Plein' : room.occupied > 0 ? 'Partiel' : 'Libre'}
              </p>
            </div>
          </div>

          <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Résidents</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Nom</th>
                    <th className="px-3 py-2">ID</th>
                    <th className="px-3 py-2">Pays</th>
                    <th className="px-3 py-2">Rôle</th>
                    <th className="px-3 py-2">Depuis</th>
                    {canManage && <th className="px-3 py-2">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {residents.map((resident) => (
                    <tr key={resident.assignment_id}>
                      <td className="px-3 py-2 font-medium">
                        <Link
                          to={`/accommodation/member/${resident.member_uuid}`}
                          className="text-orange-700 hover:underline"
                        >
                          {resident.last_name} {resident.first_name}
                        </Link>
                      </td>
                      <td className="px-3 py-2">{resident.member_id}</td>
                      <td className="px-3 py-2">{resident.country?.iso2 ?? '—'}</td>
                      <td className="px-3 py-2">{resident.role ?? '—'}</td>
                      <td className="px-3 py-2">{formatDate(resident.assigned_at)}</td>
                      {canManage && (
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            className="text-rose-700 hover:underline"
                            onClick={() =>
                              void removeResident(
                                resident.assignment_id,
                                `${resident.first_name} ${resident.last_name}`,
                              )
                            }
                          >
                            Retirer
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {residents.length === 0 && (
                    <tr>
                      <td colSpan={canManage ? 6 : 5} className="px-3 py-8 text-center text-slate-500">
                        Aucun résident actif.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <details className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <summary className="cursor-pointer text-sm font-semibold text-slate-800">
              Historique de la chambre
            </summary>
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {(detail?.history ?? []).map((item) => (
                <li key={item.id} className="flex flex-wrap gap-3 py-2">
                  <span>
                    {item.last_name} {item.first_name} ({item.member_id})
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
                </li>
              ))}
              {(detail?.history ?? []).length === 0 && (
                <li className="py-2 text-slate-500">Aucun historique.</li>
              )}
            </ul>
          </details>
        </>
      )}
    </PageShell>
  );
}
