import { env } from '../config/env';

/** Fuseau strict de l'événement : jamais UTC, jamais le fuseau de la machine. */
export const ALGIERS_TIME_ZONE = 'Africa/Algiers';

/**
 * Date courante à Africa/Algiers, indépendante de `process.env.TZ`.
 * Utilisée par la restauration pour la fenêtre J-7/J+7 et l'audit des dates décalées.
 */
export function algiersDate(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ALGIERS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

/** Heure `HH:mm` à Africa/Algiers (audit/export). */
export function algiersTime(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: ALGIERS_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${value('hour') === '24' ? '00' : value('hour')}:${value('minute')}`;
}

/** Horodatage lisible `JJ/MM/YYYY HH:mm` à Africa/Algiers (export XLSX). */
export function algiersDateTime(date: Date = new Date()): string {
  const [day, month, year] = new Intl.DateTimeFormat('fr-FR', {
    timeZone: ALGIERS_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
    .format(date)
    .split('/');
  return `${day}/${month}/${year} ${algiersTime(date)}`;
}

/** Date courante dans le fuseau configuré (Africa/Algiers par défaut). */
export function zonedDateParts(date: Date = new Date()): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: env.TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const value = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour') === '24' ? '00' : value('hour'),
    minute: value('minute'),
  };
}

/** YYYY-MM-DD dans le fuseau de l'événement. */
export function eventDate(date: Date = new Date()): string {
  const { year, month, day } = zonedDateParts(date);
  return `${year}-${month}-${day}`;
}

/** JJ/MM/YYYY dans le fuseau de l'événement. */
export function eventDateFr(date: Date = new Date()): string {
  const { year, month, day } = zonedDateParts(date);
  return `${day}/${month}/${year}`;
}

/** YYYYMMDD-HHmm dans le fuseau de l'événement (nom du ZIP). */
export function eventStamp(date: Date = new Date()): string {
  const { year, month, day, hour, minute } = zonedDateParts(date);
  return `${year}${month}${day}-${hour}${minute}`;
}
