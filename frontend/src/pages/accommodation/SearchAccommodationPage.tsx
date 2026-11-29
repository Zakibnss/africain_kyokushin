import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { accommodationService } from '../../services/accommodationService';
import type { MemberAccommodationDTO, RoomDetailDTO } from '../../types/accommodation';
import { apiMessage } from '../../utils/apiMessage';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('fr-FR') : '—';
}

export function SearchAccommodationPage(): React.JSX.Element {
  const [tab, setTab] = useState<'member' | 'room'>('member');
  const [memberInput, setMemberInput] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const [roomNumber, setRoomNumber] = useState('');
  const [roomBlockId, setRoomBlockId] = useState<number | null>(null);
  const [includeHistory, setIncludeHistory] = useState(true);
  const [roomQuery, setRoomQuery] = useState<{ block_id: number; room_number: string } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const blocksQuery = useQuery({
    queryKey: ['accommodation', 'blocks'],
    queryFn: accommodationService.blocks,
  });
  const blocks = blocksQuery.data ?? [];

  const memberResultQuery = useQuery({
    queryKey: ['accommodation', 'search-member', memberQuery, refreshKey],
    queryFn: () =>
      accommodationService.member(memberQuery, UUID_RE.test(memberQuery) ? undefined : 'member_id'),
    enabled: memberQuery.trim().length > 0,
    retry: false,
  });

  const roomResultQuery = useQuery({
    queryKey: ['accommodation', 'search-room', roomQuery, includeHistory, refreshKey],
    queryFn: () =>
      accommodationService.room({
        block_id: roomQuery!.block_id,
        room_number: roomQuery!.room_number,
        include_history: includeHistory,
      }),
    enabled: roomQuery !== null,
    retry: false,
  });

  const submitMember = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setMemberQuery(memberInput.trim());
    setRefreshKey((value) => value + 1);
  };

  const submitRoom = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (roomBlockId === null || !roomNumber.trim()) return;
    setRoomQuery({ block_id: roomBlockId, room_number: roomNumber.trim() });
    setRefreshKey((value) => value + 1);
  };

  const memberData: MemberAccommodationDTO | undefined = memberResultQuery.data;
  const roomData: RoomDetailDTO | undefined = roomResultQuery.data;

  return (
    <PageShell title="Rechercher un hébergement" subtitle="Par participant ou par chambre">
      <div className="mb-6 flex gap-2">
        <button
          type="button"
          onClick={() => setTab('member')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === 'member' ? 'bg-orange-600 text-white' : 'border border-slate-300 bg-white text-slate-700'
          }`}
        >
          Par ID participant
        </button>
        <button
          type="button"
          onClick={() => setTab('room')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === 'room' ? 'bg-orange-600 text-white' : 'border border-slate-300 bg-white text-slate-700'
          }`}
        >
          Par chambre
        </button>
      </div>

      {tab === 'member' && (
        <div className="space-y-5">
          <form onSubmit={submitMember} className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <input
              className="min-w-64 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="KYO-001 ou UUID"
              value={memberInput}
              onChange={(event) => setMemberInput(event.target.value)}
            />
            <button type="submit" className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white">
              Rechercher
            </button>
            <button
              type="button"
              onClick={() => setRefreshKey((value) => value + 1)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Actualiser
            </button>
          </form>

          {memberResultQuery.isFetching && <Spinner />}
          {memberResultQuery.isError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              {apiMessage(memberResultQuery.error)}
            </p>
          )}
          {memberData && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    {memberData.member.last_name} {memberData.member.first_name}
                  </h2>
                  <p className="text-sm text-slate-500">
                    {memberData.member.member_id} · {memberData.member.country?.name ?? '—'} ·{' '}
                    {memberData.member.role}
                  </p>
                </div>
                <Link
                  to={`/accommodation/member/${memberData.member.uuid}`}
                  className="ml-auto text-sm font-semibold text-orange-700 hover:underline"
                >
                  Voir la vue hébergement →
                </Link>
              </div>
              <p className="mt-4 text-sm">
                {memberData.current ? (
                  <>
                    Affectation actuelle :{' '}
                    <strong>
                      {memberData.current.block.name} — chambre {memberData.current.room.room_number}
                    </strong>{' '}
                    depuis le {formatDate(memberData.current.assigned_at)}.
                  </>
                ) : (
                  <span className="text-slate-600">Aucune affectation active.</span>
                )}
              </p>
              <h3 className="mt-5 text-sm font-semibold uppercase tracking-wide text-slate-500">
                Historique
              </h3>
              <ul className="mt-2 divide-y divide-slate-100 text-sm">
                {memberData.history.map((item) => (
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
                  </li>
                ))}
                {memberData.history.length === 0 && (
                  <li className="py-2 text-slate-500">Aucune affectation enregistrée.</li>
                )}
              </ul>
            </section>
          )}
        </div>
      )}

      {tab === 'room' && (
        <div className="space-y-5">
          <form onSubmit={submitRoom} className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <select
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={roomBlockId ?? ''}
              onChange={(event) => setRoomBlockId(Number(event.target.value))}
            >
              <option value="">— Bloc —</option>
              {blocks.map((block) => (
                <option key={block.id} value={block.id}>
                  {block.name}
                </option>
              ))}
            </select>
            <input
              className="min-w-40 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="N° de chambre"
              value={roomNumber}
              onChange={(event) => setRoomNumber(event.target.value)}
            />
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={includeHistory}
                onChange={(event) => setIncludeHistory(event.target.checked)}
              />
              Historique
            </label>
            <button type="submit" className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white">
              Rechercher
            </button>
            <button
              type="button"
              onClick={() => setRefreshKey((value) => value + 1)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Actualiser
            </button>
          </form>

          {roomResultQuery.isFetching && <Spinner />}
          {roomResultQuery.isError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              {apiMessage(roomResultQuery.error)}
            </p>
          )}
          {roomData && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-lg font-semibold text-slate-900">
                  {roomData.room.block.name} — Chambre {roomData.room.room_number}
                </h2>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                  {roomData.room.occupied}/{roomData.room.capacity} · {roomData.room.free} libre(s)
                </span>
                <Link
                  to={`/accommodation/room/${roomData.room.id}`}
                  className="ml-auto text-sm font-semibold text-orange-700 hover:underline"
                >
                  Détail de la chambre →
                </Link>
              </div>
              <h3 className="mt-5 text-sm font-semibold uppercase tracking-wide text-slate-500">
                Résidents
              </h3>
              <ul className="mt-2 divide-y divide-slate-100 text-sm">
                {roomData.residents.map((resident) => (
                  <li key={resident.member_uuid} className="flex flex-wrap gap-3 py-2">
                    <Link
                      to={`/accommodation/member/${resident.member_uuid}`}
                      className="font-medium text-orange-700 hover:underline"
                    >
                      {resident.last_name} {resident.first_name}
                    </Link>
                    <span className="text-slate-500">{resident.member_id}</span>
                    <span className="text-slate-500">{resident.country?.iso2 ?? '—'}</span>
                    <span className="text-slate-500">{formatDate(resident.assigned_at)}</span>
                  </li>
                ))}
                {roomData.residents.length === 0 && (
                  <li className="py-2 text-slate-500">Aucun résident actif.</li>
                )}
              </ul>
              {roomData.history && (
                <>
                  <h3 className="mt-5 text-sm font-semibold uppercase tracking-wide text-slate-500">
                    Historique
                  </h3>
                  <ul className="mt-2 divide-y divide-slate-100 text-sm">
                    {roomData.history.map((item) => (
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
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
        </div>
      )}
    </PageShell>
  );
}
