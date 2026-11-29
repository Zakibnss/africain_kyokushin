import { useEffect, useState } from 'react';

/** Fuseau strict de l'événement : jamais UTC, jamais le fuseau de la machine. */
const ALGIERS_TIME_ZONE = 'Africa/Algiers';

/**
 * Date courante `YYYY-MM-DD` à Africa/Algiers.
 * `fr-CA` formate déjà AAAA-MM-JJ ; on passe par `formatToParts` pour éviter
 * tout espace insécable selon les navigateurs.
 * Interdit : `new Date().toISOString().slice(0, 10)` (UTC → décalage la nuit).
 */
function currentAlgiersDate(): string {
  const parts = new Intl.DateTimeFormat('fr-CA', {
    timeZone: ALGIERS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

/** Affichage humain d'une date déjà calculée à Africa/Algiers. */
export function formatAlgiersDateFr(value: string): string {
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

/** Heure `HH:mm` d'un horodatage ISO, affichée à Africa/Algiers. */
export function formatAlgiersTime(value: string): string {
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: ALGIERS_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '';
  return `${hour === '24' ? '00' : hour}:${minute}`;
}

/**
 * Se recalcule au passage à minuit (intervalle de 30 s) et au retour
 * dans l'onglet (`visibilitychange`) après une mise en veille.
 */
export function useAlgiersDate(): string {
  const [date, setDate] = useState<string>(currentAlgiersDate);

  useEffect(() => {
    const refresh = (): void => setDate(currentAlgiersDate());
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return date;
}
