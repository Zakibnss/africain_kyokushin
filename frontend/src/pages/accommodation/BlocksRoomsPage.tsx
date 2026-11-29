import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';
import { accommodationService } from '../../services/accommodationService';
import type { BlockDTO, RoomDTO } from '../../types/accommodation';
import { apiMessage } from '../../utils/apiMessage';

const blockSchema = z.object({
  name: z.string().trim().min(1, 'Le nom est requis.').max(120),
  description: z.string().trim().max(500).optional(),
});

const roomSchema = z.object({
  block_id: z.coerce.number().int().positive(),
  room_number: z.string().trim().min(1, 'Le numéro est requis.').max(50),
  capacity: z.coerce.number().int().min(1, 'Capacité minimale : 1.').max(20, 'Capacité maximale : 20.'),
});

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <button type="button" className="text-slate-500 hover:text-slate-800" onClick={onClose}>
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function BlocksRoomsPage(): React.JSX.Element {
  const queryClient = useQueryClient();
  const toastId = useRef(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<number | null>(null);
  const [blockModal, setBlockModal] = useState<{ mode: 'create' | 'edit'; block?: BlockDTO } | null>(
    null,
  );
  const [roomModal, setRoomModal] = useState<{ mode: 'create' | 'edit'; room?: RoomDTO } | null>(
    null,
  );
  const [blockForm, setBlockForm] = useState({ name: '', description: '' });
  const [roomForm, setRoomForm] = useState({ block_id: 0, room_number: '', capacity: '2' });
  const [formError, setFormError] = useState<string | null>(null);

  const blocksQuery = useQuery({ queryKey: ['accommodation', 'blocks'], queryFn: accommodationService.blocks });
  const roomsQuery = useQuery({ queryKey: ['accommodation', 'rooms'], queryFn: () => accommodationService.rooms() });

  const blocks = blocksQuery.data ?? [];
  const rooms = roomsQuery.data ?? [];
  const activeBlockId = selectedBlockId ?? blocks[0]?.id ?? null;
  const selectedBlock = blocks.find((block) => block.id === activeBlockId) ?? null;
  const blockRooms = useMemo(
    () => rooms.filter((room) => room.block.id === activeBlockId),
    [rooms, activeBlockId],
  );

  const pushToast = (kind: ToastKind, message: string): void => {
    toastId.current += 1;
    setToasts((previous) => [...previous, { id: toastId.current, kind, message }]);
  };
  const dismissToast = (id: number): void =>
    setToasts((previous) => previous.filter((toast) => toast.id !== id));

  const refresh = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['accommodation', 'blocks'] }),
      queryClient.invalidateQueries({ queryKey: ['accommodation', 'rooms'] }),
      queryClient.invalidateQueries({ queryKey: ['accommodation', 'occupancy'] }),
    ]);
  };

  const openBlockModal = (block?: BlockDTO): void => {
    setFormError(null);
    setBlockForm({ name: block?.name ?? '', description: block?.description ?? '' });
    setBlockModal(block ? { mode: 'edit', block } : { mode: 'create' });
  };

  const submitBlock = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setFormError(null);
    const parsed = blockSchema.safeParse(blockForm);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Formulaire invalide.');
      return;
    }
    try {
      if (blockModal?.mode === 'edit' && blockModal.block) {
        await accommodationService.updateBlock(blockModal.block.id, parsed.data);
        pushToast('success', 'Bloc mis à jour.');
      } else {
        await accommodationService.createBlock(parsed.data);
        pushToast('success', 'Bloc créé.');
      }
      setBlockModal(null);
      await refresh();
    } catch (error) {
      pushToast('error', apiMessage(error));
    }
  };

  const openRoomModal = (room?: RoomDTO): void => {
    setFormError(null);
    setRoomForm({
      block_id: room?.block.id ?? activeBlockId ?? blocks[0]?.id ?? 0,
      room_number: room?.room_number ?? '',
      capacity: String(room?.capacity ?? 2),
    });
    setRoomModal(room ? { mode: 'edit', room } : { mode: 'create' });
  };

  const submitRoom = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setFormError(null);
    const parsed = roomSchema.safeParse(roomForm);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Formulaire invalide.');
      return;
    }
    try {
      if (roomModal?.mode === 'edit' && roomModal.room) {
        await accommodationService.updateRoom(roomModal.room.id, {
          room_number: parsed.data.room_number,
          capacity: parsed.data.capacity,
        });
        pushToast('success', 'Chambre mise à jour.');
      } else {
        await accommodationService.createRoom(parsed.data);
        pushToast('success', 'Chambre créée.');
      }
      setRoomModal(null);
      await refresh();
    } catch (error) {
      pushToast('error', apiMessage(error));
    }
  };

  const deleteBlock = async (block: BlockDTO): Promise<void> => {
    if (!window.confirm(`Supprimer définitivement le bloc « ${block.name} » ?`)) return;
    try {
      await accommodationService.deleteBlock(block.id);
      setSelectedBlockId(null);
      pushToast('success', 'Bloc supprimé.');
      await refresh();
    } catch (error) {
      pushToast('error', apiMessage(error));
    }
  };

  const deleteRoom = async (room: RoomDTO): Promise<void> => {
    if (!window.confirm(`Supprimer définitivement la chambre ${room.room_number} ?`)) return;
    try {
      await accommodationService.deleteRoom(room.id);
      pushToast('success', 'Chambre supprimée.');
      await refresh();
    } catch (error) {
      pushToast('error', apiMessage(error));
    }
  };

  const isLoading = blocksQuery.isLoading || roomsQuery.isLoading;
  const canDeleteBlock = (block: BlockDTO): boolean => block.rooms_count === 0;
  const canDeleteRoom = (room: RoomDTO): boolean => !room.has_assignments && room.occupied === 0;

  return (
    <PageShell
      title="Blocs & chambres"
      subtitle="Créer, modifier et supprimer la structure d’hébergement"
      actions={
        <button
          type="button"
          onClick={() => openBlockModal()}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
        >
          Créer un bloc
        </button>
      }
    >
      <Toasts toasts={toasts} onDismiss={dismissToast} />
      {isLoading && <Spinner />}
      {(blocksQuery.isError || roomsQuery.isError) && (
        <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          Chargement impossible :{' '}
          {apiMessage(blocksQuery.error ?? roomsQuery.error)}.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
            Blocs ({blocks.length})
          </h2>
          <div className="space-y-2">
            {blocks.map((block) => (
              <button
                key={block.id}
                type="button"
                onClick={() => setSelectedBlockId(block.id)}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  block.id === activeBlockId
                    ? 'border-orange-300 bg-orange-50'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className="block font-semibold text-slate-900">{block.name}</span>
                <span className="mt-1 block text-xs text-slate-500">
                  {block.rooms_count} chambre(s) · {block.occupied_beds}/{block.total_capacity} lit(s)
                </span>
              </button>
            ))}
            {!isLoading && blocks.length === 0 && (
              <p className="text-sm text-slate-500">Aucun bloc pour le moment.</p>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {selectedBlock?.name ?? 'Sélectionnez un bloc'}
              </h2>
              {selectedBlock?.description && (
                <p className="text-sm text-slate-500">{selectedBlock.description}</p>
              )}
            </div>
            <div className="ml-auto flex gap-2">
              <button
                type="button"
                disabled={!selectedBlock}
                onClick={() => selectedBlock && openBlockModal(selectedBlock)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 disabled:opacity-40"
              >
                Modifier
              </button>
              <button
                type="button"
                disabled={!selectedBlock || !canDeleteBlock(selectedBlock)}
                title={
                  selectedBlock && !canDeleteBlock(selectedBlock)
                    ? 'Suppression impossible : le bloc contient encore des chambres.'
                    : undefined
                }
                onClick={() => selectedBlock && void deleteBlock(selectedBlock)}
                className="rounded-lg border border-rose-200 px-3 py-1.5 text-sm font-semibold text-rose-700 disabled:opacity-40"
              >
                Supprimer
              </button>
              <button
                type="button"
                disabled={!selectedBlock}
                onClick={() => openRoomModal()}
                className="rounded-lg bg-orange-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
              >
                Ajouter une chambre
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">N°</th>
                  <th className="px-3 py-2">Capacité</th>
                  <th className="px-3 py-2">Occupés</th>
                  <th className="px-3 py-2">Libres</th>
                  <th className="px-3 py-2">Statut</th>
                  <th className="px-3 py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {blockRooms.map((room) => (
                  <tr key={room.id}>
                    <td className="px-3 py-2 font-medium">{room.room_number}</td>
                    <td className="px-3 py-2">{room.capacity}</td>
                    <td className="px-3 py-2">{room.occupied}</td>
                    <td className="px-3 py-2">{room.free}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          room.is_full
                            ? 'bg-rose-100 text-rose-700'
                            : room.occupied > 0
                              ? 'bg-amber-100 text-amber-700'
                              : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {room.is_full ? 'Plein' : room.occupied > 0 ? 'Partiel' : 'Libre'}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-2">
                        <Link
                          to={`/accommodation/room/${room.id}`}
                          className="text-orange-700 hover:underline"
                        >
                          Voir
                        </Link>
                        <button
                          type="button"
                          onClick={() => openRoomModal(room)}
                          className="text-slate-600 hover:underline"
                        >
                          Modifier
                        </button>
                        <button
                          type="button"
                          disabled={!canDeleteRoom(room)}
                          title={
                            !canDeleteRoom(room)
                              ? 'Suppression impossible : résidents ou historique d’affectations.'
                              : undefined
                          }
                          onClick={() => void deleteRoom(room)}
                          className="text-rose-700 hover:underline disabled:opacity-40"
                        >
                          Supprimer
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {blockRooms.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                      Aucune chambre dans ce bloc.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {blockModal && (
        <Modal
          title={blockModal.mode === 'create' ? 'Créer un bloc' : 'Modifier le bloc'}
          onClose={() => setBlockModal(null)}
        >
          <form onSubmit={(event) => void submitBlock(event)} className="mt-4 space-y-4">
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Nom</span>
              <input
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                value={blockForm.name}
                onChange={(event) => setBlockForm({ ...blockForm, name: event.target.value })}
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Description (optionnelle)</span>
              <textarea
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                rows={3}
                value={blockForm.description}
                onChange={(event) =>
                  setBlockForm({ ...blockForm, description: event.target.value })
                }
              />
            </label>
            {formError && <p className="text-sm text-rose-600">{formError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
                onClick={() => setBlockModal(null)}
              >
                Annuler
              </button>
              <button
                type="submit"
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </Modal>
      )}

      {roomModal && (
        <Modal
          title={roomModal.mode === 'create' ? 'Ajouter une chambre' : 'Modifier la chambre'}
          onClose={() => setRoomModal(null)}
        >
          <form onSubmit={(event) => void submitRoom(event)} className="mt-4 space-y-4">
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Bloc</span>
              <select
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                value={roomForm.block_id}
                disabled={roomModal.mode === 'edit'}
                onChange={(event) => setRoomForm({ ...roomForm, block_id: Number(event.target.value) })}
              >
                {blocks.map((block) => (
                  <option key={block.id} value={block.id}>
                    {block.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Numéro de chambre</span>
              <input
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                value={roomForm.room_number}
                onChange={(event) => setRoomForm({ ...roomForm, room_number: event.target.value })}
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Capacité (1 à 20)</span>
              <input
                type="number"
                min={1}
                max={20}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                value={roomForm.capacity}
                onChange={(event) => setRoomForm({ ...roomForm, capacity: event.target.value })}
              />
            </label>
            {formError && <p className="text-sm text-rose-600">{formError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
                onClick={() => setRoomModal(null)}
              >
                Annuler
              </button>
              <button
                type="submit"
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </Modal>
      )}
    </PageShell>
  );
}
