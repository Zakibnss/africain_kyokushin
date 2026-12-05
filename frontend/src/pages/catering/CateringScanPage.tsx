import { useEffect, useRef, useState, type FormEvent } from 'react';
import { QrMemberInput } from '../../components/scanner/QrMemberInput';
import { api } from '../../services/authService';
import { PageShell } from '../../components/ui';
import { formatAlgiersDateFr, formatAlgiersTime, useAlgiersDate } from '../../hooks/useAlgiersDate';
import {
  cateringService,
  duplicatePayload,
  scanErrorKind,
} from '../../services/cateringService';
import {
  MEAL_LABELS,
  MEAL_TYPES,
  type MealType,
  type ValidateMealRequest,
} from '../../types/catering';
import { CateringMemberList } from '../../components/catering/CateringMemberList';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type FeedbackKind = 'success' | 'duplicate' | 'not_found' | 'network' | 'error';

interface Feedback {
  kind: FeedbackKind;
  title: string;
  lines: string[];
}

interface ScanHistoryItem {
  id: string;
  time: string;
  member: string;
  meal: string;
}

/** Couleurs imposées par le cahier des charges (valeurs exactes). */
const FEEDBACK_STYLE: Record<'idle' | FeedbackKind, { background: string; color: string }> = {
  idle: { background: '#f1f5f9', color: '#475569' },
  success: { background: '#16a34a', color: '#ffffff' },
  duplicate: { background: '#dc2626', color: '#ffffff' },
  not_found: { background: '#f97316', color: '#ffffff' },
  network: { background: '#fef9c3', color: '#854d0e' },
  error: { background: '#fef9c3', color: '#854d0e' },
};

function feedbackDuration(kind: FeedbackKind): number {
  if (kind === 'duplicate') return 5_000;
  if (kind === 'success' || kind === 'not_found') return 3_000;
  return 4_000;
}

function memberLabel(firstName: string, lastName: string, code: string): string {
  return `${lastName.toUpperCase()} ${firstName} — ${code}`;
}

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

export function CateringScanPage(): React.JSX.Element {
  const today = useAlgiersDate();
  const [date, setDate] = useState<string>(today);
  const [meal, setMeal] = useState<MealType>('breakfast');
  const [activeTab, setActiveTab] = useState<'manual' | 'scan' | 'list'>('manual');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [validatedCount, setValidatedCount] = useState(0);
  const [history, setHistory] = useState<ScanHistoryItem[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const soundRef = useRef(soundEnabled);

  useEffect(() => {
    setDate(today);
  }, [today]);

  // Feedback auto-clear
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), feedbackDuration(feedback.kind));
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // Ping /health
  useEffect(() => {
    let active = true;
    const ping = (): void => {
      void api
        .get('/health', { timeout: 3_000 })
        .then(() => {
          if (active) setOnline(true);
        })
        .catch(() => {
          if (active) setOnline(false);
        });
    };
    ping();
    const timer = window.setInterval(ping, 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  function beep(kind: FeedbackKind): void {
    if (!soundRef.current) return;
    try {
      const AudioCtor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
      if (!AudioCtor) return;
      const context = new AudioCtor();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = kind === 'success' ? 880 : kind === 'duplicate' ? 220 : 440;
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.18, context.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.18);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.2);
      oscillator.onended = () => {
        void context.close();
      };
    } catch {
      // Le son reste facultatif
    }
  }

  // État par onglet
  const manualFeedbackRef = useRef<Feedback | null>(null);
  const manualValidatedCountRef = useRef<number>(0);
  const scanFeedbackRef = useRef<Feedback | null>(null);
  const scanValidatedCountRef = useRef<number>(0);
  const [scanKeepOpen, setScanKeepOpen] = useState(true);

  // ---- Onglet Manuel ----
  async function validateManual(rawValue: string): Promise<void> {
    const raw = rawValue.trim();
    if (!raw) return;

    const body: ValidateMealRequest = {
      meal_date: date,
      meal,
      ...(UUID_RE.test(raw) ? { member_id: raw } : { member_code: raw.toUpperCase() }),
    };

    try {
      const response = await cateringService.validate(body);
      const member = response.member;
      manualValidatedCountRef.current = manualValidatedCountRef.current + 1;

      setFeedback({
        kind: 'success',
        title: '✓ Repas validé',
        lines: [
          memberLabel(member.first_name, member.last_name, member.member_code),
          `${MEAL_LABELS[response.distribution.meal]} — ${formatAlgiersDateFr(response.distribution.meal_date)} — ${formatAlgiersTime(response.distribution.validated_at)}`,
        ],
      });
      setValidatedCount((count) => count + 1);
      setHistory((previous) =>
        [
          {
            id: response.distribution.id,
            time: formatAlgiersTime(response.distribution.validated_at),
            member: memberLabel(member.first_name, member.last_name, member.member_code),
            meal: MEAL_LABELS[response.distribution.meal],
          },
          ...previous,
        ].slice(0, 20),
      );
      beep('success');
    } catch (error) {
      const kind = scanErrorKind(error);
      if (kind === 'duplicate') {
        const data = duplicatePayload(error);
        setFeedback({
          kind: 'duplicate',
          title: '✗ Déjà distribué',
          lines: [
            data ? memberLabel(data.member.first_name, data.member.last_name, data.member.member_code) : raw,
            data
              ? `Distribué à ${formatAlgiersTime(data.validated_at)} par ${data.validated_by_name}`
              : 'Ce repas a déjà été distribué.',
          ],
        });
      } else if (kind === 'not_found') {
        setFeedback({
          kind: 'not_found',
          title: '⚠ Participant introuvable',
          lines: ['Vérifiez l’ID saisi.'],
        });
      } else if (kind === 'network') {
        setFeedback({
          kind: 'network',
          title: 'Connexion perdue',
          lines: ['Le serveur ne répond pas — réessayez.'],
        });
      } else {
        setFeedback({
          kind: 'error',
          title: 'Erreur lors de la validation',
          lines: ['Réessayez ou prévenez l’administrateur.'],
        });
      }
      beep(kind !== 'error' ? 'error' : 'not_found');
    }
  }

  // ---- Onglet Scan caméra ----
  const handleScanMember = async (registrationId: string): Promise<void> => {
    const raw = registrationId.trim();
    if (!raw) return;

    const body: ValidateMealRequest = {
      meal_date: date,
      meal,
      ...(UUID_RE.test(raw) ? { member_id: raw } : { member_code: raw.toUpperCase() }),
    };

    try {
      const response = await cateringService.validate(body);
      const member = response.member;
      scanValidatedCountRef.current = scanValidatedCountRef.current + 1;

      setFeedback({
        kind: 'success',
        title: '✓ Repas validé',
        lines: [
          memberLabel(member.first_name, member.last_name, member.member_code),
          `${MEAL_LABELS[response.distribution.meal]} — ${formatAlgiersDateFr(response.distribution.meal_date)} — ${formatAlgiersTime(response.distribution.validated_at)}`,
        ],
      });
      setHistory((previous) =>
        [
          {
            id: response.distribution.id,
            time: formatAlgiersTime(response.distribution.validated_at),
            member: memberLabel(member.first_name, member.last_name, member.member_code),
            meal: MEAL_LABELS[response.distribution.meal],
          },
          ...previous,
        ].slice(0, 20),
      );
      beep('success');
    } catch (error) {
      const kind = scanErrorKind(error);
      if (kind === 'duplicate') {
        const data = duplicatePayload(error);
        setFeedback({
          kind: 'duplicate',
          title: '✗ Déjà distribué',
          lines: [
            data ? memberLabel(data.member.first_name, data.member.last_name, data.member.member_code) : raw,
            data
              ? `Distribué à ${formatAlgiersTime(data.validated_at)} par ${data.validated_by_name}`
              : 'Ce repas a déjà été distribué.',
          ],
        });
      } else if (kind === 'not_found') {
        setFeedback({
          kind: 'not_found',
          title: '⚠ Participant introuvable',
          lines: ['Vérifiez l’ID saisi.'],
        });
      } else if (kind === 'network') {
        setFeedback({
          kind: 'network',
          title: 'Connexion perdue',
          lines: ['Le serveur ne répond pas — réessayez.'],
        });
      } else {
        setFeedback({
          kind: 'error',
          title: 'Erreur lors de la validation',
          lines: ['Réessayez ou prévenez l’administrateur.'],
        });
      }
      beep(kind !== 'error' ? 'error' : 'not_found');
    }
  };

  // ---- Onglet Liste par pays ----
  const cateringMemberListProps = {
    onValidate: (memberId: string, memberCode: string, mealType: MealType, mealDate: string) => {
      validateManual(memberCode || memberId);
    },
    onBatchValidate: (memberIds: string[], memberCodes: string[], mealType: MealType, mealDate: string) => {
      for (let i = 0; i < memberIds.length; i++) {
        validateManual(memberCodes[i] || memberIds[i]);
      }
    },
  };

  // ---- Onglets ----
  const tabContents = (
    <div>
      {/* Onglet Manuel */}
      {activeTab === 'manual' && (
        <div className="mt-4">
          <div className="mb-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Date (Africa/Algiers)
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Repas
              <select
                value={meal}
                onChange={(e) => setMeal(e.target.value as MealType)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
              >
                {MEAL_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {MEAL_LABELS[item]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const inputEl = e.target.querySelector('input[type="text"]') as HTMLInputElement;
              validateManual(inputEl?.value ?? '');
            }}
            className="space-y-3"
          >
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-72 flex-1">
                <QrMemberInput
                  ref={undefined}
                  value=""
                  onChange={() => {}}
                  onMemberScanned={(registrationId) => validateManual(registrationId)}
                  onSubmit={(registrationId) => validateManual(registrationId)}
                  placeholder="Scanner ou saisir l'ID du participant (KYO-001)"
                  disabled={false}
                />
              </div>
              <button
                type="submit"
                disabled={false}
                className="rounded-xl bg-orange-600 px-8 py-4 text-lg font-semibold text-white hover:bg-orange-700"
              >
                {manualFeedback ? 'Validation en cours…' : 'Valider le repas'}
              </button>
            </div>
          </form>

          {feedback?.kind && feedback.kind !== 'idle' && (
            <section
              aria-live="polite"
              className="mt-5 flex min-h-48 flex-col items-center justify-center rounded-2xl px-6 py-10 text-center shadow-sm transition-colors"
              style={{
                backgroundColor: FEEDBACK_STYLE[feedback.kind].background,
                color: FEEDBACK_STYLE[feedback.kind].color,
              }}
            >
              {feedback ? (
                <>
                  <p className="text-3xl font-bold md:text-4xl">{feedback.title}</p>
                  {feedback.lines.map((line, index) => (
                    <p key={`${feedback.title}-${index}`} className="mt-2 text-lg font-medium md:text-xl">
                      {line}
                    </p>
                  ))}
                </>
              ) : (
                <>
                  <p className="text-2xl font-semibold">En attente de scan…</p>
                  <p className="mt-2 text-sm opacity-80">
                    {MEAL_LABELS[meal]} — {formatAlgiersDateFr(date)}
                  </p>
                </>
              )}
            </section>
          )}

          <div className="mt-5 grid gap-5 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Validés cette session
              </p>
              <p className="mt-2 text-4xl font-bold text-slate-900">{validatedCount}</p>
            </div>
            <details className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
              <summary className="cursor-pointer font-semibold text-slate-900">
                Historique de session ({history.length}/20)
              </summary>
              {history.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">Aucune validation dans cette session.</p>
              ) : (
                <table className="mt-4 w-full text-left text-sm">
                  <thead className="text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2">Heure</th>
                      <th className="py-2">Membre</th>
                      <th className="py-2">Repas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((item) => (
                      <tr key={item.id} className="border-t border-slate-100">
                        <td className="py-2 font-mono">{item.time}</td>
                        <td className="py-2">{item.member}</td>
                        <td className="py-2">{item.meal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </details>
          </div>
        </div>
      )}

      {/* Onglet Scan caméra */}
      {activeTab === 'scan' && (
        <div className="mt-4">
          <div className="mb-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Date (Africa/Algiers)
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Repas
              <select
                value={meal}
                onChange={(e) => setMeal(e.target.value as MealType)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
              >
                {MEAL_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {MEAL_LABELS[item]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mb-4 flex flex-col gap-2">
            <QrMemberInput
              keepOpenOnScan={scanKeepOpen}
              ref={undefined}
              value=""
              onChange={() => {}}
              onMemberScanned={(registrationId) => handleScanMember(registrationId)}
              onSubmit={(registrationId) => handleScanMember(registrationId)}
              placeholder="Scanner le QR code du participant"
              disabled={false}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setScanKeepOpen((prev) => !prev)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                {scanKeepOpen ? 'Fermer le scan après chaque lecture' : 'Garder le scan ouvert'}
              </button>
              <button
                type="button"
                onClick={() => {
                  // Arrêter le scan manuellement
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Arrêter le scan
              </button>
            </div>
          </div>

          {feedback?.kind && feedback.kind !== 'idle' && (
            <section
              aria-live="polite"
              className="mt-5 flex min-h-48 flex-col items-center justify-center rounded-2xl px-6 py-10 text-center shadow-sm transition-colors"
              style={{
                backgroundColor: FEEDBACK_STYLE[feedback.kind].background,
                color: FEEDBACK_STYLE[feedback.kind].color,
              }}
            >
              {feedback ? (
                <>
                  <p className="text-3xl font-bold md:text-4xl">{feedback.title}</p>
                  {feedback.lines.map((line, index) => (
                    <p key={`${feedback.title}-${index}`} className="mt-2 text-lg font-medium md:text-xl">
                      {line}
                    </p>
                  ))
                </>
              ) : (
                <p className="text-2xl font-semibold">Positionner un QR code…</p>
              )}
            </section>
          )}

          <div className="mt-5 grid gap-5 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Validés cette session
              </p>
              <p className="mt-2 text-4xl font-bold text-slate-900">{scanValidatedCountRef.current ?? 0}</p>
            </div>
            <details className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
              <summary className="cursor-pointer font-semibold text-slate-900">
                Historique de session ({history.length}/20)
              </summary>
              {history.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">Aucune validation dans cette session.</p>
              ) : (
                <table className="mt-4 w-full text-left text-sm">
                  <thead className="text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2">Heure</th>
                      <th className="py-2">Membre</th>
                      <th className="py-2">Repas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((item) => (
                      <tr key={item.id} className="border-t border-slate-100">
                        <td className="py-2 font-mono">{item.time}</td>
                        <td className="py-2">{item.member}</td>
                        <td className="py-2">{item.meal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </details>
          </div>
        </div>
      )}

      {/* Onglet Liste par pays */}
      {activeTab === 'list' && (
        <CateringMemberList {...cateringMemberListProps} />
      )}
    </div>
  );

  return (
    <PageShell
      title="Validation des repas"
      subtitle="Douchette, clavier ou scan code-barres — Africa/Algiers"
    >
      <div className="mb-4 flex border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('manual')}
          className={`px-6 py-3 text-sm font-semibold rounded-tl-lg rounded-bl-lg ${activeTab === 'manual' ? 'bg-orange-600 text-white border-orange-500 border-b-2' : 'text-slate-600 hover:bg-slate-50'`}`
        >
          Saisie manuelle
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('scan')}
          className={`px-6 py-3 text-sm font-semibold rounded-tl-lg rounded-bl-lg ${activeTab === 'scan' ? 'bg-orange-600 text-white border-orange-500 border-b-2' : 'text-slate-600 hover:bg-slate-50'`}`
        >
          Scan caméra
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('list')}
          className={`px-6 py-3 text-sm font-semibold rounded-tl-lg rounded-bl-lg ${activeTab === 'list' ? 'bg-orange-600 text-white border-orange-500 border-b-2' : 'text-slate-600 hover:bg-slate-50'`}`
        >
          Liste par pays
        </button>
      </div>

      {activeTab === 'manual' && <div>Valid manuel content</div>}
      {activeTab === 'scan' && <div>Scan content</div>}
      {activeTab === 'list' && <div>List content</div>}
    </PageShell>
  );
}