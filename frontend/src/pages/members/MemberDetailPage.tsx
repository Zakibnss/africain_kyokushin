import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { QrStatusBadge } from '../../components/members/QrStatusBadge';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { memberService } from '../../services/memberService';
import { qrService } from '../../services/qrService';
import { MEMBER_ROLE_LABELS } from '../../types/member';
import { apiErrorCode, apiMessage } from '../../utils/apiMessage';

interface NavigationState {
  toast?: string;
  warning?: string;
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString('fr-FR');
}

export function MemberDetailPage(): React.JSX.Element {
  const { id = '' } = useParams<{ id: string }>();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(['admin', 'member_manager']);
  const canViewPaymentStatus = hasAnyRole([
    'admin',
    'cashier',
    'finance_manager',
    'member_manager',
  ]);
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const notify = (kind: ToastKind, message: string): void => {
    setToasts((current) => [...current, { id: Date.now() + Math.random(), kind, message }]);
  };

  useEffect(() => {
    const state = location.state as NavigationState | null;
    if (state?.toast) notify('success', state.toast);
    if (state?.warning) notify('error', state.warning);
    // Le message est affiché une seule fois par navigation vers cette fiche.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  const memberQuery = useQuery({
    queryKey: ['member', id],
    queryFn: () => memberService.getById(id),
    enabled: Boolean(id),
  });

  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['member', id] });
    void queryClient.invalidateQueries({ queryKey: ['members'] });
  };

  const member = memberQuery.data?.member;
  const history = memberQuery.data?.history;

  const handleDownload = async (): Promise<void> => {
    setBusy(true);
    try {
      await qrService.downloadQrCodes([id]);
      notify('success', 'QR code téléchargé.');
    } catch (error) {
      notify('error', apiMessage(error, 'Téléchargement impossible.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (): Promise<void> => {
    if (!window.confirm('Révoquer ce QR code ? La carte imprimée deviendra invalide.')) return;
    setBusy(true);
    try {
      await memberService.revokeQr(id);
      refresh();
      notify('success', 'QR code révoqué.');
    } catch (error) {
      notify('error', apiMessage(error, 'Révocation impossible.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerate = async (): Promise<void> => {
    const hasActiveQr = member?.has_active_qr === true;
    if (
      hasActiveQr &&
      !window.confirm('Régénérer le QR ? Le QR actuel sera révoqué et la carte imprimée deviendra invalide.')
    ) {
      return;
    }
    setBusy(true);
    try {
      if (hasActiveQr) await memberService.revokeQr(id);
      await qrService.downloadQrCodes([id]);
      refresh();
      notify('success', 'Nouveau QR code généré et téléchargé.');
    } catch (error) {
      notify('error', apiMessage(error, 'Génération impossible.'));
    } finally {
      setBusy(false);
    }
  };

  const handlePublicUrl = async (): Promise<void> => {
    // Ouverture synchrone d'un onglet vierge pour éviter les bloqueurs de popup,
    // puis navigation après obtention de l'URL (contexte isolé via opener=null).
    const popup = window.open('', '_blank');
    if (popup) popup.opener = null;

    setBusy(true);
    try {
      const url = await memberService.getPublicUrl(id);
      if (popup) popup.location.replace(url);
      else window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      popup?.close();
      if (apiErrorCode(error) === 'no_active_qr') {
        notify('error', 'Aucun QR actif : générez-en un avant d\'ouvrir la fiche publique.');
      } else {
        notify('error', apiMessage(error, 'Impossible d\'obtenir l\'URL publique.'));
      }
    } finally {
      setBusy(false);
    }
  };

  if (memberQuery.isLoading) {
    return (
      <PageShell title="Fiche membre">
        <Spinner />
      </PageShell>
    );
  }

  if (memberQuery.isError || !member) {
    return (
      <PageShell title="Fiche membre">
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          Membre introuvable. <Link to="/members" className="underline">Retour à la liste</Link>
        </p>
      </PageShell>
    );
  }

  return (
    <PageShell
      title={`${member.first_name} ${member.last_name}`}
      subtitle={member.member_id}
      actions={
        <div className="flex gap-2">
          {canViewPaymentStatus && (
            <Link
              to={`/payment-status?search=${encodeURIComponent(member.member_id)}`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Voir Payment Status
            </Link>
          )}
          {canManage && (
            <Link
              to={`/members/${member.id}/edit`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Éditer
            </Link>
          )}
          <Link
            to="/members"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Retour à la liste
          </Link>
        </div>
      }
    >
      <Toasts toasts={toasts} onDismiss={(idToast) => setToasts((list) => list.filter((t) => t.id !== idToast))} />

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Identité</h2>
          <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-slate-500">ID</dt>
              <dd className="font-medium">{member.member_id}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Rôle</dt>
              <dd className="font-medium">{MEMBER_ROLE_LABELS[member.role]}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Pays</dt>
              <dd className="font-medium">{member.country?.name ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Créé le</dt>
              <dd className="font-medium">{formatDate(member.created_at)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Modifié le</dt>
              <dd className="font-medium">{formatDate(member.updated_at)}</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-slate-500">
            Catégorie non gérée dans cette phase (aucune colonne dans le schéma).
          </p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-slate-900">QR code</h2>
            <QrStatusBadge member={member} />
          </div>
          {canManage ? (
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownload()}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Télécharger le QR
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRegenerate()}
                className={
                  member.has_active_qr
                    ? 'rounded-lg border border-orange-300 px-4 py-2 text-sm font-semibold text-orange-700 disabled:opacity-50'
                    : 'rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50'
                }
              >
                Générer le QR maintenant
              </button>
              {member.has_active_qr && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRegenerate()}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
                  >
                    Régénérer le QR
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRevoke()}
                    className="rounded-lg border border-orange-300 px-4 py-2 text-sm font-semibold text-orange-700 disabled:opacity-50"
                  >
                    Révoquer le QR
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={busy || !member.has_active_qr}
                onClick={() => void handlePublicUrl()}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
              >
                Voir la fiche publique
              </button>
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              La gestion des QR codes est réservée aux administrateurs et gestionnaires de membres.
            </p>
          )}
          <p className="mt-4 text-xs text-slate-500">
            Un QR actif est réutilisé tel quel : la carte imprimée reste valide. L'URL publique est
            réservée aux rôles autorisés et ne doit pas être journalisée par un proxy inverse.
          </p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Résumé</h2>
          <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-slate-500">Paiements validés</dt>
              <dd className="font-medium">{history?.payments_count ?? 0}</dd>
            </div>
            <div>
              <dt className="text-slate-500">A une chambre</dt>
              <dd className="font-medium">{history?.has_room ? 'Oui' : 'Non'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Au moins un repas</dt>
              <dd className="font-medium">{history?.has_any_meal ? 'Oui' : 'Non'}</dd>
            </div>
          </dl>
        </section>
      </div>

      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold text-slate-900">Hébergement</h2>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
              history?.has_room
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {history?.has_room ? 'Hébergé' : 'Non hébergé'}
          </span>
          <div className="ml-auto flex gap-2">
            <Link
              to={`/accommodation/member/${member.id}`}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Voir l’hébergement
            </Link>
            {!history?.has_room && canManage && (
              <Link
                to={`/accommodation/assign?member_id=${encodeURIComponent(member.id)}`}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
              >
                Affecter une chambre
              </Link>
            )}
          </div>
        </div>
        <p className="mt-2 text-sm text-slate-500">
          {history?.has_room
            ? 'Une affectation active est enregistrée pour ce membre.'
            : 'Aucune chambre attribuée pour le moment.'}
        </p>
      </section>
    </PageShell>
  );
}
