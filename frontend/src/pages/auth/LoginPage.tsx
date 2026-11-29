import { zodResolver } from '@hookform/resolvers/zod';
import axios from 'axios';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { useAuth } from '../../hooks/useAuth';
import { homeForRoles } from '../../types/auth';

const loginSchema = z.object({
  email: z.email('Email invalide.'),
  password: z.string().min(1, 'Mot de passe requis.'),
});

type LoginForm = z.infer<typeof loginSchema>;

function errorMessage(error: unknown): string {
  if (!axios.isAxiosError(error)) return 'Une erreur est survenue. Réessayez.';
  const code = (error.response?.data as { error?: string } | undefined)?.error;
  switch (code) {
    case 'invalid_credentials':
      return 'Email ou mot de passe incorrect.';
    case 'account_disabled':
      return 'Votre compte a été désactivé.';
    case 'no_role_assigned':
      return 'Aucun rôle attribué à votre compte.';
    default:
      return 'Connexion impossible. Réessayez plus tard.';
  }
}

export function LoginPage(): React.JSX.Element {
  const { user, login, isLoading } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  if (!isLoading && user) {
    return <Navigate to={homeForRoles(user.roles) ?? '/'} replace />;
  }

  const onSubmit = async (values: LoginForm): Promise<void> => {
    setServerError(null);
    try {
      const response = await login(values);
      navigate(homeForRoles(response.user.roles) ?? '/', { replace: true });
    } catch (error) {
      setServerError(errorMessage(error));
    }
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-slate-50 lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-slate-900 p-12 text-white lg:flex">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.3em] text-orange-400">
            Kyokushin Kai Karate
          </p>
          <h1 className="mt-6 max-w-lg text-4xl font-bold leading-tight">
            Event Manager
            <span className="block text-orange-400">Compétition africaine</span>
          </h1>
          <p className="mt-6 max-w-md text-slate-300">
            Gestion administrative, financière et logistique de l'événement.
          </p>
        </div>
        <p className="text-xs text-slate-400">Accès réservé aux membres du staff autorisés.</p>
      </div>

      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h2 className="text-2xl font-bold text-slate-900">Connexion</h2>
          <p className="mt-1 text-sm text-slate-500">Utilisez votre compte staff.</p>

          <form className="mt-8 space-y-5" onSubmit={handleSubmit(onSubmit)} noValidate>
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-700">
                Email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
                {...register('email')}
              />
              {errors.email && (
                <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                Mot de passe
              </label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
                {...register('password')}
              />
              {errors.password && (
                <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>
              )}
            </div>

            {serverError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {serverError}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Connexion…' : 'Se connecter'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
