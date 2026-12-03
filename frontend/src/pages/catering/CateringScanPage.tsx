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
  const [input, setInput] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [validatedCount, setValidatedCount] = useState(0);
  const [history, setHistory] = useState<ScanHistoryItem[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [online, setOnline] = useState<boolean | null>(null);
  const soundRef = useRef(soundEnabled);
  const busyRef = useRef(false);
  soundRef.current = soundEnabled;

  useEffect(() => {
    setDate(today);
  }, [today]);

  // Feedback auto-clear : vert 3 s, rouge 5 s, orange 3 s, jaune 4 s.
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), feedbackDuration(feedback.kind));
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // Ping /health toutes les 30 s : simple indicateur de connexion rassurant.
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
      // Le son reste facultatif : un échec Web Audio ne bloque jamais la validation.
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await validate(input);
  }

  async function validate(rawValue: string): Promise<void> {
    const raw = rawValue.trim();
    if (!raw || busyRef.current) return;

    busyRef.current = true;
    setSubmitting(true);
    const body: ValidateMealRequest = {
      meal_date: date,
      meal,
      ...(raw.length > 0 && UUID_RE.test(raw)
        ? { member_id: raw }
        : { member_code: raw.toUpperCase() }),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    };

    try {
      const response = await cateringService.validate(body);
      const member = response.member;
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
      setNotes('');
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
        beep('duplicate');
      } else if (kind === 'not_found') {
        setFeedback({
          kind: 'not_found',
          title: '⚠ Participant introuvable',
          lines: ['Vérifiez l’ID saisi.'],
        });
        beep('not_found');
      } else if (kind === 'network') {
        setFeedback({
          kind: 'network',
          title: 'Connexion perdue',
          lines: ['Le serveur ne répond pas — réessayez.'],
        });
        beep('error');
      } else {
        setFeedback({
          kind: 'error',
          title: 'Erreur lors de la validation',
          lines: ['Réessayez ou prévenez l’administrateur.'],
        });
        beep('error');
      }
    } finally {
      // Input toujours vidé, y compris sur doublon et 404.
      setInput('');
      setSubmitting(false);
      busyRef.current = false;
    }
  }

  const style = FEEDBACK_STYLE[feedback?.kind ?? 'idle'];

  return (
    <PageShell
      title="Validation des repas"
      subtitle="Douchette, clavier ou scan code-barres — Africa/Algiers"
    >
      <div className="mb-5 flex flex-wrap items-end gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
          Date (Africa/Algiers)
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
          Repas
          <select
            value={meal}
            onChange={(event) => setMeal(event.target.value as MealType)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
          >
            {MEAL_TYPES.map((item) => (
              <option key={item} value={item}>
                {MEAL_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex items-center gap-4 text-sm">
          <span className="flex items-center gap-2">
            <span
              className="size-2.5 rounded-full"
              style={{
                backgroundColor: online === null ? '#94a3b8' : online ? '#16a34a' : '#dc2626',
              }}
            />
            <span className="text-slate-600">
              {online === null ? 'Connexion…' : online ? 'Connecté' : 'Hors ligne'}
            </span>
          </span>
          <label className="flex items-center gap-2 text-slate-600">
            <input
              type="checkbox"
              checked={soundEnabled}
              onChange={(event) => setSoundEnabled(event.target.checked)}
            />
            Son
          </label>
        </div>
      </div>

      <form onSubmit={(event) => void submit(event)} className="space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-72 flex-1">
            <QrMemberInput
              autoFocus
              value={input}
              onChange={setInput}
              onMemberScanned={(registrationId) => void validate(registrationId)}
              onSubmit={(registrationId) => void validate(registrationId)}
              placeholder="Scanner ou saisir l’ID du participant (KYO-001)"
              disabled={submitting}
            />
          </div>
          <button
            type="submit"
            disabled={submitting || input.trim().length === 0}
            className="rounded-xl bg-orange-600 px-8 py-4 text-lg font-semibold text-white hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Validation…' : 'Valider le repas'}
          </button>
        </div>
        <details className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
          <summary className="cursor-pointer font-medium">Note optionnelle (correction)</summary>
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Ex. : repas corrigé après vérification"
            maxLength={1000}
            className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </details>
      </form>

      <section
        aria-live="polite"
        className="mt-5 flex min-h-48 flex-col items-center justify-center rounded-2xl px-6 py-10 text-center shadow-sm transition-colors"
        style={{ backgroundColor: style.background, color: style.color }}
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
    </PageShell>
  );
}
