import { useState, useCallback } from 'react';
import { useAlgiersDate, formatAlgiersDateFr } from '../../hooks/useAlgiersDate';
import { cateringService, scanErrorKind, duplicatePayload } from '../../services/cateringService';
import { MEAL_TYPES, MEAL_LABELS, type MealType } from '../../types/catering';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { memberService } from '../../services/memberService';
import { CateringMemberDTO, CateringCountryDTO, type ValidateMealRequest } from '../../types/catering';
import { apiErrorCode, apiMessage } from '../../utils/apiMessage';
import { UUID_RE } from '../../pages/catering/CateringScanPage';

interface CateringMemberListProps {
  onValidate: (memberId: string, memberCode: string, meal: MealType, mealDate: string) => void;
  onBatchValidate: (memberIds: string[], memberCodes: string[], meal: MealType, mealDate: string) => void;
}

export function CateringMemberList({ onValidate, onBatchValidate }: CateringMemberListProps): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(['admin', 'catering_manager']);
  const today = useAlgiersDate();
  const [date, setDate] = useState<string>(today);
  const [meal, setMeal] = useState<MealType>('breakfast');
  const [countryId, setCountryId] = useState<number | null>(null);
  const [selectedMembers, setSelectedMembers] = useState<Set<string>>(new Set());
  const [membersByCountry, setMembersByCountry] = useState<Map<number, CateringMemberDTO[]>>(new Map());
  const [statuses, setStatuses] = useState<Map<string, 'distributed' | 'not_distributed' | null>>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMembersByCountry = useCallback(async (countryId: number): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const members = await memberService.list({ country_id: countryId, page_size: 200 });
      const membersDto: CateringMemberDTO[] = members.data.map((m: any) => ({
        member_id: m.id,
        member_code: m.member_id,
        first_name: m.first_name,
        last_name: m.last_name,
        country: m.country,
        role: m.role,
      }));
      setMembersByCountry(new Map([[countryId, membersDto]]));
      // Charger les statuts de repas du jour
      const statusResp = await cateringService.status({ member_id: undefined, member_code: undefined, meal_date: date, meal });
      const statusMap = new Map<string, 'distributed' | 'not_distributed' | null>();
      for (const row of statusResp.data ?? []) {
        statusMap.set(row.member_id, row.status);
      }
      setStatuses(statusMap);
    } catch (err) {
      const kind = scanErrorKind(err);
      if (kind === 'network') {
        setError('Connexion perdue — réessayez.');
      } else {
        setError(apiMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, [date, meal]);

  const toggleMember = useCallback((memberId: string): void => {
    setSelectedMembers((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  }, []);

  const validateSelected = useCallback(async (): Promise<void> => {
    if (selectedMembers.size === 0) return;
    const memberIds = Array.from(selectedMembers);
    const memberCodes = memberIds.map((id) => {
      // Trouver le code membre
      const m = membersByCountry.get(countryId ?? -1)?.find((mm: any) => mm.member_id === id);
      return m?.member_code ?? '';
    });
    onBatchValidate(memberIds, memberCodes, meal, date);
    setSelectedMembers(new Set());
  }, [selectedMembers, countryId, meal, date, onBatchValidate]);

  return (
    <PageShell
      title="Validation par liste de membres"
      subtitle="Sélectionnez les membres par pays et validez leurs repas"
    >
      <Toasts toasts={[]} onDismiss={() => {}} />

      <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Date (Africa/Algiers)
            <input
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                loadMembersByCountry(countryId ?? 0);
              }}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Repas
            <select
              value={meal}
              onChange={(e) => {
                const mealVal = e.target.value as MealType;
                setMeal(mealVal);
                loadMembersByCountry(countryId ?? 0);
              }}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
            >
              {MEAL_TYPES.map((item) => (
                <option key={item} value={item}>
                  {MEAL_LABELS[item]}
                </option>
              ))}
            </select>
          </label>
          {countryId !== null && (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Pays
              <select
                value={countryId ?? ''}
                onChange={(e) => {
                  const countryVal = e.target.value ? Number(e.target.value) : null;
                  setCountryId(countryVal);
                  if (countryVal) {
                    loadMembersByCountry(countryVal);
                  }
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
              >
                <option value="">Choisir un pays…</option>
                {loadMembersByCountry.name ? [] : []}
                {/* Les pays seront chargés dynamiquement */}
              </select>
            </label>
          )}
        </div>
      </div>

      {countryId === null ? (
        <p className="mt-3 text-sm text-slate-500">Choisissez d'abord un pays.</p>
      ) : loading ? (
        <p className="mt-3 text-sm text-slate-500">Chargement des membres…</p>
      ) : error ? (
        <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">✓</th>
                <th className="px-3 py-2">Nom</th>
                <th className="px-3 py-2">ID</th>
                <th className="px-3 py-2">Rôle</th>
                <th className="px-3 py-2">Statut repas</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {membersByCountry.get(countryId ?? -1)?.map((member) => {
                const status = statuses.get(member.member_id) ?? 'not_distributed';
                const isSelected = selectedMembers.has(member.member_id);
                return (
                  <tr key={member.member_id} className="border-b border-slate-100">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleMember(member.member_id)}
                        className="rounded w-4 h-4"
                      />
                    </td>
                    <td className="px-3 py-2 font-medium">
                      {member.last_name.toUpperCase()} {member.first_name}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-slate-500">
                      {member.member_code}
                    </td>
                    <td className="px-3 py-2">
                      {MEMBER_ROLE_LABELS[member.role]}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-semibold ${status === 'distributed' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}
                      >
                        {status === 'distributed' ? 'Distribué' : 'Non distribué'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {isSelected ? (
                        <span className="text-rose-600 text-xs">Retiré</span>
                      ) : (
                        <span className="text-emerald-600 text-xs">Valider</span>
                      )}
                    </td>
                  </tr>
                );
              }) || (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                    Aucun membre dans ce pays.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Boutons d'action */}
      {countryId !== null && (
        <div className="mt-4 flex gap-3">
          <button
            type="button"
            onClick={validateSelected}
            disabled={selectedMembers.size === 0}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-emerald-300"
          >
            Valider les repas sélectionnés
          </button>
          <button
            type="button"
            onClick={() => setSelectedMembers(new Set())}
            disabled={selectedMembers.size === 0}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Vider la sélection
          </button>
        </div>
      )}
    </PageShell>
  );
}