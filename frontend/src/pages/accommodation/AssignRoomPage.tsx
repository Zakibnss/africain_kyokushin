import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { QrMemberInput } from '../../components/scanner/QrMemberInput';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { accommodationService } from '../../services/accommodationService';
import { memberService } from '../../services/memberService';
import { MEMBER_ROLE_LABELS, type MemberDTO } from '../../types/member';
import { apiErrorCode, apiMessage } from '../../utils/apiMessage';
import { isUuid } from '../../utils/uuid';

export function AssignRoomPage(): React.JSX.Element {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(['admin', 'accommodation_manager']);

  const [searchTerm, setSearchTerm] = useState('');
  const [results, setResults] = useState<MemberDTO[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedMember, setSelectedMember] = useState<MemberDTO | null>(null);
  const [blockId, setBlockId] = useState<number | null>(null);
  const [roomId, setRoomId] = useState<number | null>(null);
  const [replace, setReplace] = useState(false);
  const [notes, setNotes] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [toastId, setToastId] = useState(0);

  const prefillMemberId = searchParams.get('member_id');
  const prefillRoomId = Number(searchParams.get('room_id') ?? '0');

  useEffect(() => {
    if (!prefillMemberId) return;
    memberService
      .getById(prefillMemberId)
      .then((response) => setSelectedMember(response.member))
      .catch(() => undefined);
  }, [prefillMemberId]);

  const blocksQuery = useQuery({
    queryKey: ['accommodation', 'blocks'],
    queryFn: accommodationService.blocks,
    enabled: canManage,
  });
  const blocks = blocksQuery.data ?? [];

  useEffect(() => {
    if (blockId === null && blocks.length > 0) setBlockId(blocks[0]!.id);
  }, [blocks, blockId]);

  const currentQuery = useQuery({
    queryKey: ['accommodation', 'member', selectedMember?.id],
    queryFn: () => accommodationService.member(selectedMember!.id),
    enabled: !!selectedMember,
  });
  const current = currentQuery.data?.current ?? null;

  const roomsQuery = useQuery({
    queryKey: ['accommodation', 'rooms', blockId],
    queryFn: () => accommodationService.rooms(blockId === null ? {} : { block_id: blockId }),
    enabled: blockId !== null,
  });
  const rooms = roomsQuery.data ?? [];

  useEffect(() => {
    if (prefillRoomId > 0 && rooms.some((room) => room.id === prefillRoomId)) {
      setRoomId(prefillRoomId);
    }
  }, [rooms, prefillRoomId]);

  const pushToast = (kind: ToastKind, message: string): void => {
    setToastId((previous) => previous + 1);
    setToasts((previous) => [...previous, { id: toastId + 1, kind, message }]);
  };

  const searchMembers = async (): Promise<void> => {
    setSearching(true);
    setErrorMessage(null);
    try {
      const response = await memberService.list({ search: searchTerm || undefined, page_size: 20 });
      setResults(response.data);
    } catch (error) {
      setErrorMessage(apiMessage(error));
    } finally {
      setSearching(false);
    }
  };

  const selectMember = (member: MemberDTO): void => {
    setSelectedMember(member);
    setResults([]);
    setReplace(false);
    setSearchTerm(member.member_id);
    setErrorMessage(null);
  };

  /** Scan QR ou saisie exacte : charge la fiche complète, puis le statut d’hébergement. */
  const loadMemberByCode = async (rawCode: string): Promise<void> => {
    const code = rawCode.trim();
    if (!code) return;
    setSearching(true);
    setErrorMessage(null);
    try {
      const response = await memberService.getById(code, isUuid(code) ? undefined : 'member_id');
      selectMember(response.member);
    } catch {
      try {
        const response = await memberService.list({ search: code, page_size: 20 });
        setResults(response.data);
        if (response.data.length === 0) {
          setErrorMessage('Participant introuvable. Vérifiez l’ID ou utilisez la recherche par nom.');
        }
      } catch (error) {
        setErrorMessage(apiMessage(error));
      }
    } finally {
      setSearching(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setErrorMessage(null);
    if (!selectedMember) {
      setErrorMessage('Sélectionnez d’abord un participant.');
      return;
    }
    if (roomId === null) {
      setErrorMessage('Sélectionnez une chambre.');
      return;
    }
    if (current && !replace) {
      setErrorMessage('Cochez « Remplacer l’affectation existante » pour continuer.');
      return;
    }

    try {
      const response = await accommodationService.assign({
        member_id: selectedMember.id,
        room_id: roomId,
        replace,
        notes: notes || undefined,
      });
      pushToast('success', response.replaced_previous ? 'Affectation remplacée.' : 'Membre affecté.');
      await Promise.all([
        currentQuery.refetch(),
        accommodationService.blocks().catch(() => []),
      ]);
      navigate(`/accommodation/member/${selectedMember.id}`, {
        state: { toast: response.replaced_previous ? 'Affectation remplacée.' : 'Membre affecté.' },
      });
    } catch (error) {
      const code = apiErrorCode(error);
      if (code === 'member_already_assigned') {
        setReplace(true);
        setErrorMessage('Ce membre est déjà affecté. La case « Remplacer » a été cochée.');
      } else if (code === 'room_capacity_exceeded') {
        setErrorMessage('La chambre est pleine : choisissez une autre chambre.');
      } else {
        setErrorMessage(apiMessage(error));
      }
    }
  };

  if (!canManage) {
    return (
      <PageShell title="Affecter une chambre">
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          Vous n’avez pas les droits pour affecter une chambre.
        </p>
      </PageShell>
    );
  }

  return (
    <PageShell title="Affecter une chambre" subtitle="Une seule affectation active par membre">
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
      <form onSubmit={(event) => void submit(event)} className="space-y-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">1. Participant</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <div className="min-w-64 flex-1">
              <QrMemberInput
                value={searchTerm}
                onChange={setSearchTerm}
                onMemberScanned={(registrationId) => void loadMemberByCode(registrationId)}
                onSubmit={(registrationId) => void loadMemberByCode(registrationId)}
                placeholder="Scanner le QR ou saisir l’ID KYO-XXX / nom…"
              />
            </div>
            <button
              type="button"
              onClick={() => void searchMembers()}
              className="h-fit rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            >
              {searching ? 'Recherche…' : 'Rechercher'}
            </button>
          </div>

          {results.length > 0 && (
            <div className="mt-3 max-h-52 overflow-y-auto rounded-lg border border-slate-200">
              {results.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => {
                    selectMember(member);
                  }}
                  className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-sm last:border-0 hover:bg-slate-50"
                >
                  <span className="font-medium">
                    {member.last_name} {member.first_name}
                  </span>
                  <span className="text-slate-500">
                    {member.member_id} · {member.country?.iso2 ?? '—'} ·{' '}
                    {MEMBER_ROLE_LABELS[member.role]}
                  </span>
                </button>
              ))}
            </div>
          )}

          {selectedMember && (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
              <p className="font-semibold text-slate-900">
                {selectedMember.last_name} {selectedMember.first_name} ({selectedMember.member_id})
              </p>
              <p className="text-slate-600">
                {selectedMember.country?.name ?? 'Pays inconnu'} ·{' '}
                {MEMBER_ROLE_LABELS[selectedMember.role]}
              </p>
            </div>
          )}

          {current && (
            <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p>
                Déjà affecté à <strong>{current.block.name}</strong> — chambre{' '}
                <strong>{current.room.room_number}</strong>.
              </p>
              <label className="mt-2 flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={replace}
                  onChange={(event) => setReplace(event.target.checked)}
                />
                Remplacer l’affectation existante
              </label>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">2. Chambre</h2>
          {blocksQuery.isLoading && <Spinner />}
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Bloc</span>
              <select
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                value={blockId ?? ''}
                onChange={(event) => {
                  setBlockId(Number(event.target.value));
                  setRoomId(null);
                }}
              >
                <option value="">— Choisir —</option>
                {blocks.map((block) => (
                  <option key={block.id} value={block.id}>
                    {block.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Chambre</span>
              <select
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                value={roomId ?? ''}
                disabled={blockId === null}
                onChange={(event) => setRoomId(Number(event.target.value))}
              >
                <option value="">— Choisir —</option>
                {rooms.map((room) => {
                  const isCurrentRoom = current?.room.id === room.id;
                  const disabled = room.free === 0 && !isCurrentRoom;
                  return (
                    <option key={room.id} value={room.id} disabled={disabled}>
                      Chambre {room.room_number} — {room.occupied}/{room.capacity} occupée(s)
                      {room.is_full && !isCurrentRoom ? ' (pleine)' : ''}
                    </option>
                  );
                })}
              </select>
            </label>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">3. Notes (optionnel)</h2>
          <textarea
            className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </section>

        {errorMessage && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {errorMessage}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            className="rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-orange-700"
          >
            Affecter
          </button>
        </div>
      </form>
    </PageShell>
  );
}
