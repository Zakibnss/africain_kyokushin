import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { PageShell, Spinner } from '../../components/ui';
import { memberService } from '../../services/memberService';
import { MEMBER_ROLE_LABELS } from '../../types/member';
import { MEMBER_ROLES } from '../../types/participant';
import { apiMessage } from '../../utils/apiMessage';

const memberFormSchema = z.object({
  member_id: z.string().trim().min(1, 'ID requis.').max(100, 'ID trop long.'),
  first_name: z.string().trim().min(1, 'Prénom requis.').max(120, 'Prénom trop long.'),
  last_name: z.string().trim().min(1, 'Nom requis.').max(120, 'Nom trop long.'),
  country_id: z.number().int().positive('Sélectionnez un pays.'),
  role: z.enum(MEMBER_ROLES),
});

type MemberFormValues = z.infer<typeof memberFormSchema>;

function FieldError({ message }: { message?: string }): React.JSX.Element | null {
  if (!message) return null;
  return <p className="mt-1 text-xs text-rose-600">{message}</p>;
}

export function MemberFormPage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);

  const countriesQuery = useQuery({
    queryKey: ['countries'],
    queryFn: () => memberService.countries(),
  });
  const memberQuery = useQuery({
    queryKey: ['member', id],
    queryFn: () => memberService.getById(id!),
    enabled: isEdit,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<MemberFormValues>({
    resolver: zodResolver(memberFormSchema),
    defaultValues: {
      member_id: '',
      first_name: '',
      last_name: '',
      country_id: 0,
      role: 'athlete',
    },
  });

  useEffect(() => {
    const member = memberQuery.data?.member;
    if (!member) return;
    reset({
      member_id: member.member_id,
      first_name: member.first_name,
      last_name: member.last_name,
      country_id: member.country?.id ?? 0,
      role: member.role,
    });
  }, [memberQuery.data, reset]);

  const onSubmit = async (values: MemberFormValues): Promise<void> => {
    setServerError(null);
    try {
      if (isEdit && id) {
        await memberService.update(id, {
          first_name: values.first_name,
          last_name: values.last_name,
          country_id: values.country_id,
          role: values.role,
        });
        void queryClient.invalidateQueries({ queryKey: ['members'] });
        void queryClient.invalidateQueries({ queryKey: ['member', id] });
        navigate(`/members/${id}`, { state: { toast: 'Membre mis à jour.' } });
        return;
      }

      const response = await memberService.create(values);
      void queryClient.invalidateQueries({ queryKey: ['members'] });
      navigate(`/members/${response.member.id}`, {
        state: { toast: 'Membre créé.', warning: response.warning },
      });
    } catch (error) {
      setServerError(apiMessage(error, 'Enregistrement impossible.'));
    }
  };

  if (isEdit && memberQuery.isLoading) {
    return (
      <PageShell title="Édition du membre">
        <Spinner />
      </PageShell>
    );
  }

  if (isEdit && memberQuery.isError) {
    return (
      <PageShell title="Édition du membre">
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          Membre introuvable. <Link to="/members" className="underline">Retour à la liste</Link>
        </p>
      </PageShell>
    );
  }

  return (
    <PageShell
      title={isEdit ? 'Éditer un membre' : 'Ajouter un membre'}
      subtitle={isEdit ? 'L\'identifiant fonctionnel reste stable.' : 'Un QR sera généré automatiquement.'}
    >
      <form
        onSubmit={handleSubmit((values) => void onSubmit(values))}
        noValidate
        className="max-w-2xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div>
          <label htmlFor="member_id" className="block text-sm font-medium text-slate-700">
            ID du membre
          </label>
          <input
            id="member_id"
            {...register('member_id')}
            readOnly={isEdit}
            placeholder="KYO-001"
            className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm ${isEdit ? 'border-slate-200 bg-slate-50 text-slate-500' : 'border-slate-300'}`}
          />
          <FieldError message={errors.member_id?.message} />
          {!isEdit && (
            <p className="mt-1 text-xs text-slate-500">Format conseillé : KYO-XXX. Unicité vérifiée par le serveur.</p>
          )}
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="first_name" className="block text-sm font-medium text-slate-700">
              Prénom
            </label>
            <input
              id="first_name"
              {...register('first_name')}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <FieldError message={errors.first_name?.message} />
          </div>
          <div>
            <label htmlFor="last_name" className="block text-sm font-medium text-slate-700">
              Nom
            </label>
            <input
              id="last_name"
              {...register('last_name')}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <FieldError message={errors.last_name?.message} />
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="country_id" className="block text-sm font-medium text-slate-700">
              Pays
            </label>
            <select
              id="country_id"
              {...register('country_id', { valueAsNumber: true })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="0">Sélectionnez un pays</option>
              {(countriesQuery.data?.data ?? []).map((country) => (
                <option key={country.id} value={country.id}>
                  {country.name}
                </option>
              ))}
            </select>
            <FieldError message={errors.country_id?.message} />
          </div>
          <div>
            <label htmlFor="role" className="block text-sm font-medium text-slate-700">
              Rôle
            </label>
            <select
              id="role"
              {...register('role')}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {MEMBER_ROLES.map((role) => (
                <option key={role} value={role}>
                  {MEMBER_ROLE_LABELS[role]}
                </option>
              ))}
            </select>
            <FieldError message={errors.role?.message} />
          </div>
        </div>

        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
          La catégorie n'est pas disponible : aucun champ correspondant n'existe dans le schéma actuel.
        </p>

        {serverError && <p className="text-sm text-rose-600">{serverError}</p>}

        <div className="flex gap-3 border-t border-slate-100 pt-5">
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-lg bg-orange-600 px-5 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {isSubmitting ? 'Enregistrement…' : isEdit ? 'Enregistrer' : 'Créer le membre'}
          </button>
          <Link
            to={isEdit && id ? `/members/${id}` : '/members'}
            className="rounded-lg border border-slate-300 px-5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Annuler
          </Link>
        </div>
      </form>
    </PageShell>
  );
}
