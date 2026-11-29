import { useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { useState } from 'react';
import { QrMemberSelector } from '../../components/qr/QrMemberSelector';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';
import { qrService } from '../../services/qrService';

function apiMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback;
  const data = error.response?.data as { message?: string; error?: string } | undefined;
  return data?.message ?? data?.error ?? fallback;
}

export function QrCodesPage(): React.JSX.Element {
  const queryClient = useQueryClient();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const notify = (kind: ToastKind, message: string): void => {
    setToasts((current) => [...current, { id: Date.now() + Math.random(), kind, message }]);
  };

  const revokeMutation = useMutation({
    mutationFn: (ids: string[]) => qrService.revoke(ids),
    onSuccess: (revoked) => {
      notify('success', `${revoked} QR code(s) révoqué(s).`);
      setSelectedIds([]);
      void queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (error) => notify('error', apiMessage(error, 'Révocation impossible.')),
  });

  const handleDownload = async (): Promise<void> => {
    if (selectedIds.length === 0 || downloading) return;
    setDownloading(true);
    try {
      await qrService.downloadQrCodes(selectedIds);
      notify('success', `${selectedIds.length} QR code(s) téléchargé(s).`);
    } catch (error) {
      notify('error', apiMessage(error, 'Impossible de générer les QR codes.'));
    } finally {
      setDownloading(false);
    }
  };

  const handleRevoke = (): void => {
    if (selectedIds.length === 0) return;
    const confirmed = window.confirm(
      `Révoquer le QR code de ${selectedIds.length} membre(s) ? Les cartes imprimées deviendront invalides.`,
    );
    if (confirmed) revokeMutation.mutate(selectedIds);
  };

  return (
    <PageShell title="Gestion des QR Codes" subtitle="Génération, téléchargement et révocation">
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((list) => list.filter((t) => t.id !== id))} />

      <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
        Le QR contient une URL avec un token opaque. Si un membre possède déjà un QR actif, son
        fichier est réutilisé sans régénérer le token (sa carte reste valide).
      </div>

      <QrMemberSelector selectedIds={selectedIds} onSelectedIdsChange={setSelectedIds} />

      <div className="sticky bottom-0 z-30 mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white/95 px-5 py-4 shadow-lg backdrop-blur">
        <span className="mr-auto font-medium text-slate-800">
          {selectedIds.length} sélectionné(s)
        </span>
        <button
          type="button"
          onClick={handleRevoke}
          disabled={selectedIds.length === 0 || revokeMutation.isPending}
          className="rounded-lg border border-orange-300 bg-white px-4 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {revokeMutation.isPending ? 'Révocation…' : `Révoquer le QR (${selectedIds.length})`}
        </button>
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={selectedIds.length === 0 || downloading}
          className="inline-flex min-w-56 items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {downloading ? (
            <Spinner label="Génération…" />
          ) : (
            `Générer et télécharger (${selectedIds.length})`
          )}
        </button>
      </div>
    </PageShell>
  );
}
