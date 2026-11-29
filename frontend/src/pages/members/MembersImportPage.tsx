import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageShell, Spinner, Toasts, type Toast, type ToastKind } from '../../components/ui';
import { memberService } from '../../services/memberService';
import { MEMBER_ROLE_LABELS } from '../../types/member';
import type {
  ImportConfirmResponse,
  ImportPreviewResponse,
} from '../../types/member';
import { apiErrorCode, apiMessage } from '../../utils/apiMessage';

type Step = 'upload' | 'preview' | 'result';
type Tab = 'valid' | 'errors' | 'duplicates';

export function MembersImportPage(): React.JSX.Element {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [result, setResult] = useState<ImportConfirmResponse | null>(null);
  const [tab, setTab] = useState<Tab>('valid');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [templateBusy, setTemplateBusy] = useState(false);

  const notify = (kind: ToastKind, message: string): void => {
    setToasts((current) => [...current, { id: Date.now() + Math.random(), kind, message }]);
  };

  const previewMutation = useMutation({
    mutationFn: (selected: File) => memberService.importPreview(selected),
    onSuccess: (data) => {
      setPreview(data);
      setStep('preview');
    },
    onError: (error) => notify('error', apiMessage(error, 'Analyse du fichier impossible.')),
  });

  const confirmMutation = useMutation({
    mutationFn: ({ selected, token }: { selected: File; token: string }) =>
      memberService.importConfirm(selected, token),
    onSuccess: (data) => {
      setResult(data);
      setStep('result');
      void queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (error) => {
      const code = apiErrorCode(error);
      if (code === 'expired') {
        notify('error', 'Session d\'import expirée, recommencez.');
        setStep('upload');
        setPreview(null);
        setFile(null);
        return;
      }
      if (code === 'hash_mismatch') {
        notify('error', 'Le fichier a changé depuis la prévisualisation. Recommencez l\'import.');
        setStep('upload');
        setPreview(null);
        return;
      }
      notify('error', apiMessage(error, 'Import impossible.'));
    },
  });

  const handleFile = (selected: File | undefined): void => {
    if (!selected) return;
    if (!/\.xlsx$/i.test(selected.name)) {
      notify('error', 'Seuls les fichiers .xlsx sont acceptés.');
      return;
    }
    setFile(selected);
    setPreview(null);
    setResult(null);
    setStep('upload');
  };

  const handleTemplate = async (): Promise<void> => {
    setTemplateBusy(true);
    try {
      await memberService.downloadTemplate();
      notify('success', 'Modèle téléchargé.');
    } catch (error) {
      notify('error', apiMessage(error, 'Téléchargement du modèle impossible.'));
    } finally {
      setTemplateBusy(false);
    }
  };

  return (
    <PageShell
      title="Importer des membres"
      subtitle="Prévisualisation, contrôle des doublons puis import transactionnel"
      actions={
        <Link
          to="/members"
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Retour à la liste
        </Link>
      }
    >
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((list) => list.filter((t) => t.id !== id))} />

      <p className="mb-5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
        Format A recommandé : ID, Prénom, Nom, Pays, Rôle. Format B accepté : ID, Nom complet, Pays,
        Rôle (le texte complet est alors placé dans Prénom et Nom vaut « - »). La colonne Catégorie
        est ignorée : le schéma actuel ne la contient pas.
      </p>

      {step === 'upload' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              handleFile(event.dataTransfer.files[0]);
            }}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center ${
              dragging ? 'border-orange-400 bg-orange-50' : 'border-slate-300 bg-slate-50'
            }`}
          >
            <p className="font-medium text-slate-800">
              {file ? file.name : 'Déposez votre fichier .xlsx ici'}
            </p>
            <p className="mt-1 text-sm text-slate-500">5 Mo maximum · 2000 lignes maximum</p>
            <label className="mt-5 cursor-pointer rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800">
              Choisir un fichier
              <input
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={(event) => handleFile(event.target.files?.[0])}
              />
            </label>
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={!file || previewMutation.isPending}
              onClick={() => file && previewMutation.mutate(file)}
              className="rounded-lg bg-orange-600 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {previewMutation.isPending ? <Spinner label="Analyse…" /> : 'Analyser le fichier'}
            </button>
            <button
              type="button"
              disabled={templateBusy}
              onClick={() => void handleTemplate()}
              className="rounded-lg border border-slate-300 px-5 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
            >
              Télécharger le modèle
            </button>
          </div>
        </section>
      )}

      {step === 'preview' && preview && (
        <section className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-5">
            {[
              ['Total', preview.total_rows],
              ['Valides', preview.valid_rows.length],
              ['Erreurs', preview.errors.length],
              ['Doublons fichier', preview.duplicates_in_file.length],
              ['Doublons base', preview.duplicates_in_db.length],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-xs uppercase text-slate-500">{label}</p>
                <p className="mt-1 text-2xl font-semibold text-slate-900">{value}</p>
              </div>
            ))}
          </div>

          {preview.warnings.map((warning) => (
            <p key={warning} className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800">
              {warning}
            </p>
          ))}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex gap-2 border-b border-slate-100 p-3">
              {(
                [
                  ['valid', `Valides (${preview.valid_rows.length})`],
                  ['errors', `Erreurs (${preview.errors.length})`],
                  ['duplicates', 'Doublons'],
                ] as Array<[Tab, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`rounded-lg px-3 py-2 text-sm font-medium ${
                    tab === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'valid' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Ligne</th>
                      <th className="px-4 py-3">ID</th>
                      <th className="px-4 py-3">Prénom</th>
                      <th className="px-4 py-3">Nom</th>
                      <th className="px-4 py-3">Pays</th>
                      <th className="px-4 py-3">Rôle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {preview.valid_rows.map((row) => (
                      <tr key={row.line}>
                        <td className="px-4 py-2 text-slate-500">{row.line}</td>
                        <td className="px-4 py-2 font-medium">{row.member_id}</td>
                        <td className="px-4 py-2">{row.first_name}</td>
                        <td className="px-4 py-2">{row.last_name}</td>
                        <td className="px-4 py-2">{row.country_name}</td>
                        <td className="px-4 py-2">{MEMBER_ROLE_LABELS[row.role]}</td>
                      </tr>
                    ))}
                    {preview.valid_rows.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                          Aucune ligne valide.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'errors' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Ligne</th>
                      <th className="px-4 py-3">Colonne</th>
                      <th className="px-4 py-3">Message</th>
                      <th className="px-4 py-3">Valeur</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {preview.errors.map((error, index) => (
                      <tr key={`${error.line}-${index}`}>
                        <td className="px-4 py-2 text-slate-500">{error.line}</td>
                        <td className="px-4 py-2">{error.column}</td>
                        <td className="px-4 py-2 text-rose-700">{error.message}</td>
                        <td className="px-4 py-2 text-slate-500">{error.raw_value || '—'}</td>
                      </tr>
                    ))}
                    {preview.errors.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                          Aucune erreur.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'duplicates' && (
              <div className="grid gap-5 p-4 md:grid-cols-2">
                {(
                  [
                    ['Doublons dans le fichier', preview.duplicates_in_file],
                    ['Déjà existants en base', preview.duplicates_in_db],
                  ] as const
                ).map(([title, rows]) => (
                  <div key={title}>
                    <h3 className="mb-2 text-sm font-semibold text-slate-800">{title}</h3>
                    {rows.length === 0 ? (
                      <p className="text-sm text-slate-500">Aucun.</p>
                    ) : (
                      <ul className="space-y-1 text-sm">
                        {rows.map((row, index) => (
                          <li key={`${row.line}-${index}`} className="rounded-lg bg-slate-50 px-3 py-2">
                            Ligne {row.line} · {row.member_id}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={!file || confirmMutation.isPending || preview.valid_rows.length === 0}
              onClick={() =>
                file && confirmMutation.mutate({ selected: file, token: preview.preview_token })
              }
              className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {confirmMutation.isPending ? <Spinner label="Import…" /> : 'Confirmer l\'import'}
            </button>
            <button
              type="button"
              onClick={() => {
                setStep('upload');
                setPreview(null);
              }}
              className="rounded-lg border border-slate-300 px-5 py-2 text-sm font-semibold text-slate-700"
            >
              Choisir un autre fichier
            </button>
          </div>
        </section>
      )}

      {step === 'result' && result && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Import terminé</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            {[
              ['Importés', result.imported],
              ['Erreurs ignorées', result.skipped_errors],
              ['Doublons ignorés', result.skipped_duplicates],
              ['QR prêts', result.qr_ready],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl bg-slate-50 p-4">
                <p className="text-xs uppercase text-slate-500">{label}</p>
                <p className="mt-1 text-2xl font-semibold text-slate-900">{value}</p>
              </div>
            ))}
          </div>

          {result.qr_failed.length > 0 && (
            <div className="mt-5 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-800">
              <p className="font-semibold">QR non générés ({result.qr_failed.length})</p>
              <ul className="mt-2 list-disc pl-5">
                {result.qr_failed.map((failure) => (
                  <li key={failure.member_id}>
                    {failure.member_id} — {failure.error}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={result.inserted_ids.length === 0}
              onClick={() =>
                navigate(`/members?ids=${encodeURIComponent(result.inserted_ids.join(','))}&page_size=200`)
              }
              className="rounded-lg bg-slate-900 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              Voir les membres importés
            </button>
            <Link
              to="/members/import"
              className="rounded-lg border border-slate-300 px-5 py-2 text-sm font-semibold text-slate-700"
            >
              Nouvel import
            </Link>
          </div>
        </section>
      )}
    </PageShell>
  );
}
