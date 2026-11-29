import clsx from 'clsx';
import { MEMBER_ROLES } from '../../types/participant';
import { MEMBER_ROLE_LABELS, type CountryDTO } from '../../types/member';
import { Spinner } from '../ui';

export type MemberFilterMode = 'all' | 'country' | 'role';

export interface MemberFilterValues {
  mode: MemberFilterMode;
  countryId: string;
  role: string;
  search: string;
}

export const EMPTY_MEMBER_FILTERS: MemberFilterValues = {
  mode: 'all',
  countryId: '',
  role: '',
  search: '',
};

/** Filtres partagés entre la liste Membres et le sélecteur QR. */
export function MemberFilters({
  value,
  onChange,
  countries,
  modes = ['all', 'country', 'role'],
  isFetching = false,
}: {
  value: MemberFilterValues;
  onChange: (next: MemberFilterValues) => void;
  countries: CountryDTO[];
  modes?: MemberFilterMode[];
  isFetching?: boolean;
}): React.JSX.Element {
  const labels: Record<MemberFilterMode, string> = {
    all: 'Tous les membres',
    country: 'Par pays',
    role: 'Par rôle',
  };

  const patch = (partial: Partial<MemberFilterValues>): void => {
    onChange({ ...value, ...partial });
  };

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
      <div className="flex rounded-lg bg-slate-100 p-1">
        {modes.map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => {
              if (mode === 'all') patch({ mode, countryId: '', role: '' });
              else patch({ mode });
            }}
            className={clsx(
              'rounded-md px-3 py-1.5 text-sm font-medium',
              value.mode === mode ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600',
            )}
          >
            {labels[mode]}
          </button>
        ))}
      </div>

      {value.mode === 'country' && (
        <select
          aria-label="Pays"
          value={value.countryId}
          onChange={(event) => patch({ countryId: event.target.value })}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">Tous les pays</option>
          {countries.map((country) => (
            <option key={country.id} value={country.id}>
              {country.name}
            </option>
          ))}
        </select>
      )}

      {value.mode !== 'all' && (
        <select
          aria-label="Rôle du membre"
          value={value.role}
          onChange={(event) => patch({ role: event.target.value })}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">Tous les rôles</option>
          {MEMBER_ROLES.map((role) => (
            <option key={role} value={role}>
              {MEMBER_ROLE_LABELS[role]}
            </option>
          ))}
        </select>
      )}

      <input
        type="search"
        aria-label="Rechercher un membre"
        value={value.search}
        onChange={(event) => patch({ search: event.target.value })}
        placeholder="Rechercher un ID ou un nom…"
        className="w-64 rounded-lg border border-slate-300 px-3 py-2 text-sm"
      />

      {isFetching && <Spinner label="…" />}
    </div>
  );
}
