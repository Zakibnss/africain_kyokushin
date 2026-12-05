import { useState, useCallback } from 'react';
import { QrMemberInput } from '../../components/scanner/QrMemberInput';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { accommodationService } from '../../services/accommodationService';
import { memberService } from '../../services/memberService';
import { MEMBER_ROLE_LABELS, type MemberDTO } from '../../types/member';
import { apiErrorCode, apiMessage } from '../../utils/apiMessage';
import { isUuid } from '../../utils/uuid';

interface MemberEntry {
  member: MemberDTO;
  replaced: boolean;
}

interface RoomAssignListProps {
  roomId: number;
  onClose: () => void;
}

export function RoomAssignList({ roomId }: RoomAssignListProps): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(['admin', 'accommodation_manager']);
  const [input, setInput] = useState('');
  const [members, setMembers] = useState<MemberEntry[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [toastId, setToastId] = useState(0);
  const [scanning, setScanning] = useState(false);

  const pushToast = (kind: ToastKind, message: string): void => {
    const next = toastId + 1;
    setToastId(next);
    setToasts((prev) => [...prev, { id: next, kind, message }]);
  };

  // Charger la chambre pour obtenir la capacité
  const roomQuery = useQuery({
    queryKey: ['accommodation', 'room', roomId],
    queryFn: () => accommodationService.room({ block_id: 0, room_number: '', include_history: false }),
    enabled: false, // Will be set manually
  });

  // Liste des membres non affectés (optionnel, par search)
  const memberListQuery = useQuery({
    queryKey: ['members', 'list', { search: input || undefined, page_size: 200 }],
    queryFn: () => memberService.list({ search: input || undefined, page_size: 200 }),
    enabled: !!input,
  });

  const addMember = useCallback(async (registrationId: string): Promise<void> => {
    const code = registrationId.trim();
    if (!code) return;

    // Vérifier si le membre existe déja dans la liste
    if (members.some((m) => m.member.member_id === code || m.member.id === code)) {
      pushToast('error', 'Ce membre est déjà dans la liste.');
      return;
    }

    let memberId: string;
    let memberCode: string;

    if (isUuid(code)) {
      memberId = code;
      memberCode = code;
    } else {
      // Essayer comme code membre (KYO-XXX)
      const lookup = await memberService.getById(code, 'member_id');
      memberId = lookup.member.id;
      memberCode = lookup.member.member_id;
    }

    if (!memberId) {
      pushToast('error', 'Participant introuvable.');
      return;
    }

    // Vérifier l'affectation active existante (simulation proche du backend)
    // Ici on vérifie simplement si le membre a déjà une affectation active ailleurs
    // Le backend gère la vérification détaillée via FOR UPDATE
    const alreadyInList = members.some((m) => m.member.id === memberId);
    if (alreadyInList) {
      pushToast('error', 'Ce membre est déjà dans la liste d\'affectation.');
      return;
    }

    // Ajouter le membre à la liste
    setMembers((prev) => [...prev, { member: lookup.member, replaced: false }]);
    setInput('');
    pushToast('success', `Membre ${lookup.member.first_name} ${lookup.member.last_name} ajouté.`);
  }, [members]);

  const removeMember = useCallback((memberId: string): void => {
    setMembers((prev) => prev.filter((m) => m.member.id !== memberId));
  }, []);

  const handleScan = useCallback(async (registrationId: string): Promise<void> => {
    await addMember(registrationId);
  }, [addMember]);

  return (
    <PageShell
      title="Affectation de participants"
      subtitle="Saisie manuelle ou scan QR — ajouter des membres à la chambre"
    >
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((items) => items.filter((t) => t.id !== id))} />

      {/* Compteur capacité */}
      {roomQuery.isLoading ? (
        <p>Chargement de la chambre…</p>
      ) : (
        <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs uppercase text-slate-500">Capacité de la chambre</p>
          <p className="text-2xl font-bold">{roomQuery.data?.capacity ?? '—'}</p>
          <p className="text-sm text-slate-500">lits au total</p>
          <p className="mt-1 text-slate-400">Occupés : {members.length} / {roomQuery.data?.capacity ?? 0}</p>
        </div>
      )}

      {/* Mode ajout */}
      <div className="mb-4 flex flex-col gap-3">
        <QrMemberInput
          value={input}
          onChange={setInput}
          onMemberScanned={handleScan}
          onSubmit={handleScan}
          placeholder="Scanner le QR ou saisir l'ID (KYO-001)"
          disabled={scanning}
          keepOpenOnScan
        />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void memberService.list({ search: input || undefined, page_size: 20 })}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            disabled={scanning}
          >
            {searching ? 'Recherche…' : 'Rechercher'}
          </button>
          {memberListQuery.isLoading && <Spinner label="Recherche…" />}
        </div>
      </div>

      {/* Liste des membres ajoutés */}
      {members.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Membre</th>
                <th className="px-3 py-2">ID</th>
                <th className="px-3 py-2">Pays</th>
                <th className="px-3 py-2">Rôle</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {members.map((entry, idx) => (
                <tr key={idx} className="border-b border-slate-100">
                  <td className="px-3 py-2 font-medium">
                    {entry.member.first_name} {entry.member.last_name}
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-500">
                    {entry.member.member_id}
                  </td>
                  <td className="px-3 py-2">
                    {entry.member.country?.iso2 ?? '—'}
                  </td>
                  <td className="px-3 py-2">
                    {MEMBER_ROLE_LABELS[entry.member.role]}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => removeMember(entry.member.id)}
                      className="rounded bg-rose-100 text-rose-700 px-2 py-1 text-xs"
                    >
                      Retirer
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {members.length > 0 && (
            <p className="mt-3 text-sm text-slate-500">
              {members.length} participant(s) dans la liste
            </p>
          )}
        </div>
      )}

      {/* Bouton de confirmation */}
      {canManage && members.length > 0 && (
        <button
          type="button"
          onClick={() => setMembers([])}
          className="mt-3 rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          Confirmer les affectations ({members.length})
        </button>
      )} || {canManage && <p className="mt-3 text-sm text-slate-500">Aucun participant ajouté.</p>}

      {/* Bouton de fermeture */}
      {canManage && (
        <button
          type="button"
          onClick={onClose}
          className="mt-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Fermer
        </button>
      )}
    </PageShell>
  );
}