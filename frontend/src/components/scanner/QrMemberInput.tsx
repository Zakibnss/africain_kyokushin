import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { Html5Qrcode } from 'html5-qrcode';
import { extractRegistrationId } from '../../utils/qr';

export interface QrMemberInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Appelé après un scan valide, avec le registration_id extrait du QR. */
  onMemberScanned?: (registrationId: string) => void;
  /** Appelé sur Entrée dans la saisie manuelle (évite de soumettre le formulaire parent). */
  onSubmit?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Garde le scanner ouvert après un scan réussi (utile pour les modes multi-ajout). */
  keepOpenOnScan?: boolean;
}

const INVALID_QR_MESSAGE = 'QR code invalide, réessayez.';
const DUPLICATE_DECODE_WINDOW_MS = 2_000;

/**
 * Champ unique « scan QR + saisie manuelle ».
 *
 * Le QR officiel encode une URL `/scan/:registration_id` ; on n'envoie jamais
 * l'URL au backend, seulement l'identifiant extrait. Aucun nom, pays ou autre
 * donnée personnelle n'est affiché ni conservé par ce composant.
 */
export function QrMemberInput({
  value,
  onChange,
  onMemberScanned,
  onSubmit,
  placeholder = 'Scanner le QR ou saisir l’ID (KYO-001)',
  disabled = false,
  autoFocus = false,
}: QrMemberInputProps): React.JSX.Element {
  const rawElementId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const elementId = `qr-reader-${rawElementId || 'scanner'}`;
  const manualInputRef = useRef<HTMLInputElement>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const startTokenRef = useRef(0);
  const wasScanningRef = useRef(false);
  const lastDecodeRef = useRef<{ text: string; at: number } | null>(null);
  const callbacksRef = useRef({ onChange, onMemberScanned });

  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    callbacksRef.current = { onChange, onMemberScanned };
  }, [onChange, onMemberScanned]);

  const stopScanner = useCallback(async (): Promise<void> => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (!scanner) return;
    try {
      await scanner.stop();
    } catch {
      // La caméra peut déjà être arrêtée : on ignore.
    }
    try {
      scanner.clear();
    } catch {
      // Le conteneur peut avoir été démonté entre-temps.
    }
  }, []);

  const handleDecoded = useCallback(
    (decodedText: string): void => {
      const now = Date.now();
      const previousDecode = lastDecodeRef.current;
      if (
        previousDecode &&
        previousDecode.text === decodedText &&
        now - previousDecode.at < DUPLICATE_DECODE_WINDOW_MS
      ) {
        return;
      }
      lastDecodeRef.current = { text: decodedText, at: now };

      const result = extractRegistrationId(decodedText);
      if (!result.ok) {
        setScanError(INVALID_QR_MESSAGE);
        return;
      }

      setScanError(null);
      setStatusMessage('Code détecté — chargement du participant…');
      // Ne pas arrêter le scanner ni masquer l'UI si keepOpenOnScan est vrai
      if (!keepOpenOnScan) {
        void stopScanner().finally(() => {
          setScanning(false);
          callbacksRef.current.onChange(result.id);
          callbacksRef.current.onMemberScanned?.(result.id);
        });
      } else {
        // Scanneur maintenu ouvert : seulement rafraîchir le réfélecteur de décodage
        lastDecodeRef.current = { text: decodedText, at: Date.now() };
        callbacksRef.current.onChange(result.id);
        callbacksRef.current.onMemberScanned?.(result.id);
      }
    },
    [stopScanner],
  );

  const openScanner = useCallback((): void => {
    if (disabled) return;
    setCameraError(null);
    setScanError(null);
    setStatusMessage(null);
    lastDecodeRef.current = null;
    setScanning(true);
  }, [disabled]);

  const closeScanner = useCallback((): void => {
    void stopScanner();
    setScanning(false);
  }, [stopScanner]);

  // Raccourcis : Ctrl/Cmd+K (hébergement) et Ctrl/Cmd+Shift+S (toutes pages).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && scanning) {
        event.preventDefault();
        closeScanner();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'k' || (event.shiftKey && key === 's')) {
          event.preventDefault();
          openScanner();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [scanning, closeScanner, openScanner]);

  // Le conteneur doit être monté avant le démarrage de html5-qrcode.
  useEffect(() => {
    if (!scanning) return undefined;
    let cancelled = false;
    let localScanner: Html5Qrcode | null = null;
    const token = startTokenRef.current + 1;
    startTokenRef.current = token;

    setCameraError(null);
    setScanError(null);
    setStatusMessage('Ouverture de la caméra…');

    void (async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (cancelled || startTokenRef.current !== token) return;

        const scanner = new Html5Qrcode(elementId, { verbose: false });
        localScanner = scanner;
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 260, height: 260 } },
          (decodedText) => handleDecoded(decodedText),
          () => undefined,
        );

        if (cancelled || startTokenRef.current !== token) {
          try {
            await scanner.stop();
          } catch {
            // déjà arrêtée
          }
          try {
            scanner.clear();
          } catch {
            // conteneur démonté
          }
          if (scannerRef.current === scanner) scannerRef.current = null;
          return;
        }
        setStatusMessage(null);
      } catch {
        if (cancelled || startTokenRef.current !== token) return;
        setCameraError(
          'Caméra indisponible. Choisissez une image du QR code ou saisissez l’ID manuellement.',
        );
        setStatusMessage(null);
        if (scannerRef.current === localScanner) scannerRef.current = null;
        try {
          localScanner?.clear();
        } catch {
          // conteneur démonté
        }
      }
    })();

    return () => {
      cancelled = true;
      void stopScanner();
    };
  }, [scanning, elementId, handleDecoded, stopScanner]);

  // Après fermeture du scanner, on rend la main à la saisie manuelle.
  useEffect(() => {
    if (wasScanningRef.current && !scanning) manualInputRef.current?.focus();
    wasScanningRef.current = scanning;
  }, [scanning]);

  const onFileSelected = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setScanError(null);
    setStatusMessage('Lecture de l’image…');
    await stopScanner();

    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      const scanner = new Html5Qrcode(elementId, { verbose: false });
      try {
        const decodedText = await scanner.scanFile(file, false);
        handleDecoded(decodedText);
      } finally {
        try {
          scanner.clear();
        } catch {
          // Le conteneur peut avoir été démonté après un scan valide.
        }
      }
    } catch {
      setScanError(INVALID_QR_MESSAGE);
      setStatusMessage(null);
    } finally {
      input.value = '';
    }
  };

  return (
    <div className="w-full">
      <div className="flex flex-wrap gap-2">
        <input
          ref={manualInputRef}
          autoFocus={autoFocus}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && onSubmit) {
              event.preventDefault();
              onSubmit(value);
            }
          }}
          placeholder={placeholder}
          aria-label="Identifiant du participant ou contenu du QR code"
          className="min-w-64 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-slate-100"
        />
        <button
          type="button"
          onClick={openScanner}
          disabled={disabled}
          title="Scanner un QR code (Ctrl+K ou Ctrl+Shift+S)"
          aria-label="Ouvrir le scanner QR"
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          📷 Scanner
        </button>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        💡 Astuce : cliquez sur l’icône 📷 ou utilisez Ctrl+K / Ctrl+Shift+S. La saisie manuelle
        reste disponible.
      </p>

      {scanning && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Scanner un QR code"
          className="fixed inset-0 z-[60] flex flex-col overflow-y-auto bg-slate-950/95 p-4 text-white"
        >
          <div className="mx-auto flex w-full max-w-lg flex-1 flex-col">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Scanner le QR code</h2>
              <button
                type="button"
                onClick={closeScanner}
                className="rounded-lg border border-white/30 px-3 py-1.5 text-sm font-semibold text-white"
              >
                Fermer
              </button>
            </div>

            <div className="mt-3 rounded-2xl bg-black p-2">
              <div id={elementId} className="min-h-64 w-full overflow-hidden rounded-xl" />
            </div>

            {scanError && (
              <p
                role="alert"
                className="mt-3 rounded-lg bg-rose-500/20 px-3 py-2 text-sm font-semibold text-rose-100"
              >
                {scanError}
              </p>
            )}
            {cameraError && (
              <p className="mt-3 rounded-lg bg-amber-400/20 px-3 py-2 text-sm text-amber-100">
                {cameraError}
              </p>
            )}
            {!cameraError && statusMessage && (
              <p className="mt-3 text-sm text-slate-200" aria-live="polite">
                {statusMessage}
              </p>
            )}

            <div className="mt-4 space-y-3">
              <label className="flex cursor-pointer items-center justify-center rounded-xl border border-white/30 px-4 py-3 text-sm font-semibold text-white hover:bg-white/10">
                Choisir une image du QR code
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  disabled={disabled}
                  onChange={(event) => void onFileSelected(event)}
                />
              </label>
              <p className="text-center text-xs text-slate-300">
                Caméra indisponible ? Scannez une image ou saisissez l’ID manuellement.
              </p>
              <button
                type="button"
                onClick={closeScanner}
                className="w-full rounded-xl bg-white px-4 py-3 text-sm font-semibold text-slate-900"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
