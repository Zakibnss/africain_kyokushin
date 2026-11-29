import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import {
  MemberFilters,
  type MemberFilterMode,
  type MemberFilterValues,
} from '../../components/members/MemberFilters';
import { QrStatusBadge } from '../../components/members/QrStatusBadge';
import { PageShell, Spinner } from '../../components/ui';
import { memberService } from '../../services/memberService';
import { MEMBER_ROLE_LABELS } from '../../types/member';
import type { MemberRole } from '../../types/participant';
import { apiMessage } from '../../utils/apiMessage';

const PAGE_SIZES = [25, 50, 100];

export function MembersListPage(): React.JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams();

  const countriesQuery = useQuery({
    queryKey: ['countries'],
    queryFn: () => memberService.countries(),
  });

  const countries = countriesQuery.data?.data ?? [];
  const modeParam = searchParams.get('mode');
  const mode: MemberFilterMode =
    modeParam === 'all' || modeParam === 'country' || modeParam === 'role'
      ? modeParam
      : searchParams.get('country')
        ? 'country'
        : searchParams.get('role')
          ? 'role'
          : 'all';

  const countryIso = searchParams.get('country') ?? '';
  const countryId =
    countries.find((country) => country.iso2.toLowerCase() === countryIso.toLowerCase())?.id ?? '';
  const role = searchParams.get('role') ?? '';
  const search = searchParams.get('search') ?? '';
  const idsParam = searchParams.get('ids');
  const ids = idsParam ? idsParam.split(',').filter(Boolean) : undefined;
  const unassigned = searchParams.get('unassigned') === 'true';

  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const requestedSize = Number(searchParams.get('page_size') ?? '50');
  const pageSize = PAGE_SIZES.includes(requestedSize) ? requestedSize : 50;

  const filters: MemberFilterValues = {
    mode,
    countryId: String(countryId || ''),
    role,
    search,
  };

  const membersQuery = useQuery({
    queryKey: ['members', 'list', mode, countryId, role, search, idsParam, unassigned, page, pageSize],
    queryFn: () =>
      memberService.list({
        country_id: mode === 'country' && countryId ? Number(countryId) : undefined,
        role: role ? (role as MemberRole) : undefined,
        search: search || undefined,
        ids,
        unassigned: unassigned || undefined,
        page,
        page_size: pageSize,
      }),
    enabled: !countriesQuery.isLoading,
  });

  const updateQuery = (mutate: (next: URLSearchParams) => void, replace = true): void => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        mutate(next);
        return next;
      },
      { replace },
    );
  };

  const changeFilters = (next: MemberFilterValues): void => {
    updateQuery((query) => {
      query.delete('mode');
      query.delete('country');
      query.delete('role');
      query.delete('page');
      if (next.mode !== 'all') query.set('mode', next.mode);
      if (next.mode === 'country' && next.countryId) {
        const country = countries.find((item) => String(item.id) === next.countryId);
        if (country) query.set('country', country.iso2.toLowerCase());
      }
      if (next.mode !== 'all' && next.role) query.set('role', next.role);
      if (next.search) query.set('search', next.search);
      else query.delete('search');
    });
  };

  const members = membersQuery.data?.data ?? [];
  const total = membersQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <PageShell
      title="Membres"
      subtitle="Création, recherche, fiches et import Excel"
      actions={
        <div className="flex flex-wrap gap-2">
          <Link
            to="/members/import"
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Importer un fichier Excel
          </Link>
          <Link
            to="/members/new"
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
          >
            Ajouter un membre
          </Link>
        </div>
      }
    >
      {ids && ids.length > 0 && (
        <div className="mb-4 flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          <span>{ids.length} membre(s) importé(s) affiché(s).</span>
          <Link
            to="/members"
            className="ml-auto font-semibold underline"
            onClick={() => updateQuery((query) => query.delete('ids'))}
          >
            Effacer ce filtre
          </Link>
        </div>
      )}

      {unassigned && (
        <div className="mb-4 flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
          <span>Filtre actif : membres sans affectation d’hébergement.</span>
          <button
            type="button"
            className="ml-auto font-semibold text-orange-700 hover:underline"
            onClick={() => updateQuery((query) => query.delete('unassigned'))}
          >
            Retirer le filtre
          </button>
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <MemberFilters
          value={filters}
          onChange={changeFilters}
          countries={countries}
          isFetching={membersQuery.isFetching}
        />

        {membersQuery.isError && (
          <p className="p-6 text-sm text-rose-600">
            Impossible de charger les membres : {apiMessage(membersQuery.error)}.
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Prénom</th>
                <th className="px-4 py-3">Nom</th>
                <th className="px-4 py-3">Pays</th>
                <th className="px-4 py-3">Rôle</th>
                <th className="px-4 py-3">QR</th>
                <th className="px-4 py-3">Hébergement</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {membersQuery.isLoading && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    <Spinner />
                  </td>
                </tr>
              )}
              {!membersQuery.isLoading && members.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    Aucun membre pour ces filtres.
                  </td>
                </tr>
              )}
              {members.map((member) => (
                <tr key={member.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-900">{member.member_id}</td>
                  <td className="px-4 py-3">{member.first_name}</td>
                  <td className="px-4 py-3">{member.last_name}</td>
                  <td className="px-4 py-3">{member.country?.name ?? '—'}</td>
                  <td className="px-4 py-3">{MEMBER_ROLE_LABELS[member.role]}</td>
                  <td className="px-4 py-3">
                    <QrStatusBadge member={member} />
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        member.has_active_room
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {member.has_active_room ? 'Hébergé' : 'Non hébergé'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-3">
                      <Link to={`/members/${member.id}`} className="text-orange-700 hover:underline">
                        Voir
                      </Link>
                      <Link to={`/members/${member.id}/edit`} className="text-slate-600 hover:underline">
                        Éditer
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
          <span className="mr-auto">
            {total} membre(s) · page {page} / {totalPages}
          </span>
          <label htmlFor="page-size" className="text-slate-500">
            Par page
          </label>
          <select
            id="page-size"
            value={pageSize}
            onChange={(event) =>
              updateQuery((query) => {
                query.set('page_size', event.target.value);
                query.delete('page');
              })
            }
            className="rounded-lg border border-slate-300 px-2 py-1"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => updateQuery((query) => query.set('page', String(page - 1)))}
            className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
          >
            Précédent
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => updateQuery((query) => query.set('page', String(page + 1)))}
            className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
          >
            Suivant
          </button>
        </div>
      </section>

      <p className="mt-4 text-xs text-slate-500">
        La catégorie n'est pas gérée dans cette phase : le schéma actuel ne comporte pas de colonne
        dédiée. Les colonnes « Catégorie » des fichiers importés sont ignorées.
      </p>
    </PageShell>
  );
}
