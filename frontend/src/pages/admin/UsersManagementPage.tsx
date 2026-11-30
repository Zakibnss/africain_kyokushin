import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import axios from 'axios';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useAuth } from '../../hooks/useAuth';
import { adminService } from '../../services/adminService';
import type { AdminUser } from '../../types/admin';
import { APP_ROLES, type AppRole } from '../../types/auth';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';

const ROLE_LABELS: Record<AppRole, string> = {
  admin: 'Admin',
  member_manager: 'Gestionnaire membres',
  accommodation_manager: 'Hébergement',
  catering_manager: 'Restauration',
  cashier: 'Caissier',
  finance_manager: 'Finances',
};

const createSchema = z.object({
  email: z.email('Email invalide.'),
  password: z.string().min(8, '8 caractères minimum.'),
  display_name: z.string().trim().min(1, 'Nom requis.'),
  roles: z.array(z.enum(APP_ROLES)).min(1, 'Sélectionnez au moins un rôle.'),
});

type CreateForm = z.infer<typeof createSchema>;

function apiMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback;
  const data = error.response?.data as { message?: string; error?: string } | undefined;
  return data?.message ?? data?.error ?? fallback;
}

function RoleCheckboxes({
  selected,
  onChange,
}: {
  selected: AppRole[];
  onChange: (roles: AppRole[]) => void;
}): React.JSX.Element {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {APP_ROLES.map((role) => {
        const checked = selected.includes(role);
        return (
          <label key={role} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <input
              type="checkbox"
              checked={checked}
              onChange={() =>
                onChange(checked ? selected.filter((item) => item !== role) : [...selected, role])
              }
              className="size-4 accent-orange-600"
            />
            {ROLE_LABELS[role]}
          </label>
        );
      })}
    </div>
  );
}

function CreateUserModal({
  onClose,
  onCreated,
  notify,
}: {
  onClose: () => void;
  onCreated: () => void;
  notify: (kind: ToastKind, message: string) => void;
}): React.JSX.Element {
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateForm>({
    resolver: zodResolver(createSchema),
    defaultValues: { email: '', password: '', display_name: '', roles: [] },
  });

  const create = useMutation({
    mutationFn: adminService.createUser,
    onSuccess: () => {
      notify('success', 'Compte créé avec succès.');
      onCreated();
      onClose();
    },
    onError: (error) => notify('error', apiMessage(error, 'Impossible de créer le compte.')),
  });

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="text-xl font-semibold text-slate-900">Nouveau compte staff</h2>
        <form
          className="mt-5 space-y-4"
          onSubmit={handleSubmit((values) => create.mutate(values))}
          noValidate
        >
          <div>
            <label className="block text-sm font-medium text-slate-700" htmlFor="new-name">
              Nom affiché
            </label>
            <input
              id="new-name"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              {...register('display_name')}
            />
            {errors.display_name && (
              <p className="mt-1 text-xs text-rose-600">{errors.display_name.message}</p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700" htmlFor="new-email">
              Email
            </label>
            <input
              id="new-email"
              type="email"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              {...register('email')}
            />
            {errors.email && <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700" htmlFor="new-password">
              Mot de passe (8 caractères minimum)
            </label>
            <input
              id="new-password"
              type="password"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              {...register('password')}
            />
            {errors.password && (
              <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>
            )}
          </div>
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">Rôles</p>
            <ControllerRoles register={register} error={errors.roles?.message} />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={isSubmitting || create.isPending}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {create.isPending ? 'Création…' : 'Créer le compte'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Petit pont pour enregistrer une liste de checkboxes avec react-hook-form. */
function ControllerRoles({
  register,
  error,
}: {
  register: ReturnType<typeof useForm<CreateForm>>['register'];
  error?: string;
}): React.JSX.Element {
  return (
    <>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {APP_ROLES.map((role) => (
          <label key={role} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <input
              type="checkbox"
              value={role}
              className="size-4 accent-orange-600"
              {...register('roles')}
            />
            {ROLE_LABELS[role]}
          </label>
        ))}
      </div>
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </>
  );
}

function EditRolesModal({
  user,
  onClose,
  onSaved,
  notify,
}: {
  user: AdminUser;
  onClose: () => void;
  onSaved: () => void;
  notify: (kind: ToastKind, message: string) => void;
}): React.JSX.Element {
  const [selected, setSelected] = useState<AppRole[]>(user.roles);
  const update = useMutation({
    mutationFn: (roles: AppRole[]) => adminService.updateRoles(user.id, roles),
    onSuccess: () => {
      notify('success', 'Rôles mis à jour.');
      onSaved();
      onClose();
    },
    onError: (error) => notify('error', apiMessage(error, 'Impossible de modifier les rôles.')),
  });

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="text-xl font-semibold text-slate-900">Rôles de {user.display_name ?? user.email}</h2>
        <p className="mt-1 text-sm text-slate-500">Remplace la liste complète des rôles.</p>
        <div className="mt-5">
          <RoleCheckboxes selected={selected} onChange={setSelected} />
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={update.isPending}
            onClick={() => update.mutate(selected)}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            {update.isPending ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function UsersManagementPage(): React.JSX.Element {
  const { logout } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<'create' | 'roles' | null>(null);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const notify = (kind: ToastKind, message: string): void => {
    setToasts((current) => [...current, { id: Date.now() + Math.random(), kind, message }]);
  };

  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = setTimeout(() => setToasts([]), 5000);
    return () => clearTimeout(timer);
  }, [toasts]);

  const usersQuery = useQuery({
    queryKey: ['admin-users', page, search],
    queryFn: () => adminService.listUsers({ page, per_page: 10, search: search || undefined }),
    refetchInterval: 30_000,
    placeholderData: (previous) => previous,
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      adminService.updateStatus(id, isActive),
    onSuccess: (_data, variables) => {
      notify('success', variables.isActive ? 'Compte réactivé.' : 'Compte désactivé.');
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (error) => notify('error', apiMessage(error, 'Changement de statut impossible.')),
  });

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
  };

  const totalPages = Math.max(1, Math.ceil((usersQuery.data?.total ?? 0) / 10));

  return (
    <PageShell
      title="Gestion des utilisateurs"
      subtitle="Comptes staff, rôles et statut des comptes"
      actions={
        <div className="flex items-center gap-2">
          <Link
            to="/accounting"
            className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-100"
          >
            Comptabilité
          </Link>
          <button
            type="button"
            onClick={() => setModal('create')}
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-500"
          >
            Nouvel utilisateur
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Déconnexion
          </button>
        </div>
      }
    >
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((list) => list.filter((t) => t.id !== id))} />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder="Rechercher par email ou nom…"
          className="w-72 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        />
        <button
          type="button"
          onClick={() => void usersQuery.refetch()}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
        >
          Actualiser
        </button>
        {usersQuery.isFetching && <Spinner label="Actualisation…" />}
        <span className="ml-auto text-sm text-slate-500">
          {usersQuery.data?.total ?? 0} compte(s)
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Utilisateur</th>
              <th className="px-4 py-3">Rôles</th>
              <th className="px-4 py-3">Statut</th>
              <th className="px-4 py-3">Créé le</th>
              <th className="px-4 py-3">Dernière connexion</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {usersQuery.isLoading && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                  <Spinner />
                </td>
              </tr>
            )}
            {usersQuery.isError && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-rose-600">
                  Impossible de charger les utilisateurs.
                </td>
              </tr>
            )}
            {(usersQuery.data?.users ?? []).map((user) => (
              <tr key={user.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-900">{user.display_name ?? '—'}</p>
                  <p className="text-xs text-slate-500">{user.email ?? '—'}</p>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {user.roles.length === 0 && <span className="text-xs text-slate-400">Aucun</span>}
                    {user.roles.map((role) => (
                      <span
                        key={role}
                        className="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-700"
                      >
                        {ROLE_LABELS[role]}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={clsx(
                      'rounded-full px-2 py-1 text-xs font-medium',
                      user.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700',
                    )}
                  >
                    {user.is_active ? 'Actif' : 'Inactif'}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-slate-500">
                  {user.created_at ? new Date(user.created_at).toLocaleDateString('fr-FR') : '—'}
                </td>
                <td className="px-4 py-3 text-xs text-slate-500">
                  {user.last_sign_in_at
                    ? new Date(user.last_sign_in_at).toLocaleString('fr-FR')
                    : 'Jamais'}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(user);
                        setModal('roles');
                      }}
                      className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                    >
                      Rôles
                    </button>
                    <button
                      type="button"
                      disabled={statusMutation.isPending}
                      onClick={() =>
                        statusMutation.mutate({ id: user.id, isActive: !user.is_active })
                      }
                      className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      {user.is_active ? 'Désactiver' : 'Réactiver'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage((value) => Math.max(1, value - 1))}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-50"
        >
          Précédent
        </button>
        <span>
          Page {page} / {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => setPage((value) => value + 1)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-50"
        >
          Suivant
        </button>
      </div>

      {modal === 'create' && (
        <CreateUserModal onClose={() => setModal(null)} onCreated={invalidate} notify={notify} />
      )}
      {modal === 'roles' && editing && (
        <EditRolesModal
          user={editing}
          onClose={() => setModal(null)}
          onSaved={invalidate}
          notify={notify}
        />
      )}
    </PageShell>
  );
}
