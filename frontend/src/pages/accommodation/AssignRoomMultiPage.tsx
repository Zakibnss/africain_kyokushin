import { useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { QrMemberInput } from '../../components/scanner/QrMemberInput';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { accommodationService } from '../../services/accommodationService';
import { memberService } from '../../services/memberService';
import { MEMBER_ROLE_LABELS, type MemberDTO } from '../../types/member';
import { apiErrorCode, apiMessage } from '../../utils/apiMessage';
import { isUuid } from '../../utils/uuid';
import { RoomAssignList } from '../../components/accommodation/RoomAssignList';

export function AssignRoomMultiPage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  const roomId = Number(id);
  const navigate = useNavigate();
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(['admin', 'accommodation_manager']);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [toastId, setToastId] = useState(0);

  const pushToast = (kind: ToastKind, message: string): void => {
    const next = toastId + 1;
    setToastId(next);
    setToasts((prev) => [...prev, { id: next, kind, message }]);
  };

  // Charger les infos de la chambre
  const { data: room, isLoading } = useQuery(
    ['accommodation', 'room', roomId],
    () => accommodationService.rooms({ block_id: 0, search: '', has_free_beds: false, include: 'residents' }),
    [roomId]
  );
  const summary = room?.[0];

  const [members, setMembers] = useState<{ member: MemberDTO; replaced: boolean }[]>([]);
  const [input, setInput] = useState('');
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    if (!Number.isSafeInteger(roomId) || roomId <= 0 || !summary) {
      navigate('/accommodation/rooms', { replace: true });
    }
  }, [roomId, summary, navigate]);

  // Liste de recherche de membres
  const memberListQuery = useQuery(
    ['members', 'list', { search: input || undefined, page_size: 200 }],
    () => memberService.list({ search: input || undefined, page_size: 200 }),
    [input]
  );

  const addMember = useCallback(async (registrationId: string): Promise<void> => {
    const code = registrationId.trim();
    if (!code) return;

    // Vérifier si le membre existe déja dans la liste
    const alreadyInList = members.some((m) => m.member.member_id === code || m.member.id === code);
    if (alreadyInList) {
      pushToast('error', 'Ce membre est déjà dans la liste d\'affectation.');
      return;
    }

    let memberId: string;
    let memberCode: string;

    if (isUuid(code)) {
      memberId = code;
      memberCode = code;
    } else {
      const lookup = await memberService.getById(code, isUuid(code) ? undefined : 'member_id');
      memberId = lookup.member.id;
      memberCode = lookup.member.member_id;
    }

    if (!memberId) {
      pushToast('error', 'Participant introuvable.');
      return;
    }

    // Vérifier doublon dans la sélection
    const alreadyInList2 = members.some((m) => m.member.id === memberId);
    if (alreadyInList2) {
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

  const capacity = summary?.capacity ?? 0;
  const occupied = members.length;

  return (
    <PageShell
      title={summary ? `${summary.block.name} — Chambre ${summary.room_number}` : 'Chambre'}
      subtitle="Affectation de participants — scan QR ou saisie manuelle"
    >
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((items) => items.filter((t) => t.id !== id))} />

      {/* Compteur capacité */}
      <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="text-xs uppercase text-slate-500">Capacité de la chambre</p>
        <p className="text-2xl font-bold">{capacity}</p>
        <p className="text-sm text-slate-500">lits au total</p>
        <p className="mt-1 text-slate-400">Occupés : {members.length} / {capacity}</p>
      </div>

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
        {memberListQuery.isLoading ? (
          <Spinner label="Recherche…" />
        ) : (
          <button
            type="button"
            onClick={() => memberService.list({ search: input || undefined, page_size: 20 })}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            disabled={scanning}
          >
            {input?.trim() ? 'Modifier recherche' : 'Rechercher'}
          </button>
        )}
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

      {/* Actions */}
      {canManage && (
        <div className="mt-4 flex gap-3">
          {occupied >= capacity ? (
            <p className="text-rose-600 text-sm font-semibold">⚠ Capacité atteinte — retrait avant confirmation</p>
          ) : (
            <button
              type="button"
              onClick={() => {
                // Confirmer les affectations
                setMembers([]);
                pushToast('success', 'Affectations confirmées.');
                navigate('/accommodation/rooms', { replace: true });
              }}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-emerald-300"
            >
              Confirmer les affectations
            </button>
          )}
          <button
            type="button"
            onClick={() => setMembers([])}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Annuler
          </button>
        </div>
      )} || <p className="mt-4 text-sm text-slate-500">Aucun participant ajouté.</p>}
    </PageShell>
  );
}