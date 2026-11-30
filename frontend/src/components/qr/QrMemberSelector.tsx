import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { MemberFilters, type MemberFilterValues } from '../members/MemberFilters';
import { memberService } from '../../services/memberService';
import { MEMBER_ROLE_LABELS, type MemberDTO } from '../../types/member';
import type { MemberRole } from '../../types/participant';
import { Spinner } from '../ui';

function QrBadge({ member }: { member: Pick<MemberDTO, 'has_active_qr' | 'qr_revoked_at'> }): React.JSX.Element {
  const state = member.has_active_qr
    ? { label: 'QR actif', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' }
    : member.qr_revoked_at
      ? { label: 'QR révoqué', className: 'bg-orange-50 text-orange-700 ring-orange-200' }
      : { label: 'Pas de QR', className: 'bg-slate-100 text-slate-600 ring-slate-200' };

  return (
    <span className={clsx('rounded-full px-2.5 py-1 text-xs font-medium ring-1', state.className)}>
      {state.label}
    </span>
  );
}

function publicScanUrl(registrationId: string): string {
  const base =
    (import.meta.env.VITE_PUBLIC_BASE_URL as string | undefined)?.replace(/\/$/, '') ||
    window.location.origin;
  return `${base}/scan/${encodeURIComponent(registrationId)}`;
}

async function copyPublicUrl(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    // Presse-papiers indisponible (contexte non sécurisé) : copie ignorée.
  }
}

export function QrMemberSelector({
  selectedIds,
  onSelectedIdsChange,
  showPublicUrl = false,
}: {
  selectedIds: string[];
  onSelectedIdsChange: (ids: string[]) => void;
  showPublicUrl?: boolean;
}): React.JSX.Element {
  const [filters, setFilters] = useState<MemberFilterValues>({
    mode: 'country',
    countryId: '',
    role: '',
    search: '',
  });

  const membersQuery = useQuery({
    queryKey: [
      'members',
      'selector',
      filters.mode,
      filters.countryId,
      filters.role,
      filters.search,
    ],
    queryFn: () =>
      memberService.list({
        country_id: filters.mode === 'country' && filters.countryId ? Number(filters.countryId) : undefined,
        role: filters.role ? (filters.role as MemberRole) : undefined,
        search: filters.search || undefined,
        page_size: 200,
      }),
  });

  const countriesQuery = useQuery({
    queryKey: ['countries'],
    queryFn: () => memberService.countries(),
  });

  const members = membersQuery.data?.data ?? [];
  const countries = countriesQuery.data?.data ?? [];
  const visibleIds = useMemo(() => members.map((member) => member.id), [members]);
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  const toggle = (id: string): void => {
    onSelectedIdsChange(
      selectedIds.includes(id) ? selectedIds.filter((value) => value !== id) : [...selectedIds, id],
    );
  };

  const toggleAll = (): void => {
    if (allSelected) {
      onSelectedIdsChange(selectedIds.filter((id) => !visibleIds.includes(id)));
    } else {
      onSelectedIdsChange([...new Set([...selectedIds, ...visibleIds])]);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <MemberFilters
        value={filters}
        onChange={setFilters}
        countries={countries}
        modes={['country', 'role']}
        isFetching={membersQuery.isFetching}
      />

      {membersQuery.isError && (
        <p className="p-6 text-sm text-rose-600">Impossible de charger les membres.</p>
      )}

      <div className="max-h-[55vh] divide-y divide-slate-100 overflow-y-auto">
        {membersQuery.isLoading && (
          <p className="p-8 text-center text-sm text-slate-500">
            <Spinner />
          </p>
        )}
        {!membersQuery.isLoading && members.length === 0 && (
          <p className="p-8 text-center text-sm text-slate-500">Aucun membre pour ces filtres.</p>
        )}
        {members.map((member) => (
          <label
            key={member.id}
            className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-slate-50"
          >
            <input
              type="checkbox"
              checked={selectedIds.includes(member.id)}
              onChange={() => toggle(member.id)}
              className="size-4 accent-orange-600"
            />
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-semibold text-white">
              {member.first_name.charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-slate-900">
                {member.first_name} {member.last_name}
              </span>
              <span className="block truncate text-xs text-slate-500">
                {member.member_id} · {MEMBER_ROLE_LABELS[member.role]} · {member.country?.name ?? '—'}
              </span>
              {showPublicUrl && (
                <span className="mt-1 flex items-center gap-2">
                  <span
                    className="min-w-0 flex-1 truncate text-xs text-slate-400"
                    title={publicScanUrl(member.member_id)}
                  >
                    URL publique : {publicScanUrl(member.member_id)}
                  </span>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      void copyPublicUrl(publicScanUrl(member.member_id));
                    }}
                    className="shrink-0 rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-100"
                  >
                    Copier
                  </button>
                </span>
              )}
            </span>
            <QrBadge member={member} />
          </label>
        ))}
      </div>

      <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-3">
        <input
          id="select-all-members"
          type="checkbox"
          checked={allSelected}
          onChange={toggleAll}
          disabled={members.length === 0}
          className="size-4 accent-orange-600"
        />
        <label htmlFor="select-all-members" className="text-sm text-slate-600">
          Sélectionner tous les membres (filtres actifs)
        </label>
      </div>
    </section>
  );
}
