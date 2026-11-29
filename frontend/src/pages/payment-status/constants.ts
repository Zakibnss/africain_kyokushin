import type { GlobalPaymentStatus } from '../../types/payment';
import type { PaymentCode, PaymentStatusValue } from '../../types/participant';
import { PAYMENT_CODES } from '../../types/participant';

/**
 * Phase 7 — couleurs imposées par le cahier des charges.
 * `legend` est la couleur exacte demandée ; `badge`/`text` ajustent le contraste
 * (jaune → texte foncé, orange → orange foncé) sans changer l'identité visuelle.
 */
export interface TypeColor {
  legend: string;
  badge: string;
  text: string;
  partialBackground: string;
  partialText: string;
}

export const PAYMENT_TYPE_COLORS: Record<PaymentCode, TypeColor> = {
  kata: {
    legend: '#16a34a',
    badge: '#16a34a',
    text: '#ffffff',
    partialBackground: 'rgba(22, 163, 74, 0.6)',
    partialText: '#14532d',
  },
  kumite: {
    legend: '#2563eb',
    badge: '#2563eb',
    text: '#ffffff',
    partialBackground: 'rgba(37, 99, 235, 0.6)',
    partialText: '#1e3a8a',
  },
  accommodation: {
    legend: '#eab308',
    badge: '#eab308',
    text: '#713f12',
    partialBackground: 'rgba(234, 179, 8, 0.6)',
    partialText: '#713f12',
  },
  technical_stage: {
    legend: '#92400e',
    badge: '#92400e',
    text: '#ffffff',
    partialBackground: 'rgba(146, 64, 14, 0.6)',
    partialText: '#78350f',
  },
  referee_stage: {
    legend: '#f97316',
    badge: '#c2410c',
    text: '#ffffff',
    partialBackground: 'rgba(249, 115, 22, 0.6)',
    partialText: '#7c2d12',
  },
};

export const TYPE_ORDER: PaymentCode[] = [...PAYMENT_CODES];

/** Libellés courts affichés dans les en-têtes de colonne et la légende. */
export const TYPE_HEADER_LABELS: Record<PaymentCode, string> = {
  kata: 'Kata',
  kumite: 'Kumite',
  accommodation: 'Hébergement',
  technical_stage: 'Technique',
  referee_stage: 'Arbitrage',
};

export const TYPE_LEGEND_LABELS: Record<PaymentCode, string> = {
  kata: 'Kata : vert',
  kumite: 'Kumite : bleu',
  accommodation: 'Hébergement : jaune',
  technical_stage: 'Stage technique : marron',
  referee_stage: 'Stage arbitre : orange',
};

/** Libellés textuels obligatoires des badges (jamais la couleur seule). */
export const TYPE_STATUS_LABELS: Record<PaymentStatusValue, string> = {
  paid: 'Payé',
  partial: 'Partiel',
  none: '—',
  not_applicable: 'N/A',
};

export const GLOBAL_STATUS_LABELS: Record<GlobalPaymentStatus, string> = {
  none: 'Aucun paiement',
  partial: 'Incomplet',
  paid: 'Complet',
  not_applicable_all: 'N/A',
};

export interface BadgeStyle {
  background: string;
  text: string;
  /** Fond de ligne pour le statut global `none`. */
  rowBackground?: string;
}

export const GLOBAL_STATUS_STYLES: Record<GlobalPaymentStatus, BadgeStyle> = {
  none: { background: '#dc2626', text: '#ffffff', rowBackground: '#fee2e2' },
  partial: { background: '#c2410c', text: '#ffffff' },
  paid: { background: '#16a34a', text: '#ffffff' },
  not_applicable_all: { background: '#e2e8f0', text: '#475569' },
};

export type StatusFilterValue = 'all' | 'none' | 'partial' | 'paid';

export const STATUS_FILTER_LABELS: Record<StatusFilterValue, string> = {
  all: 'Tous',
  none: 'Aucun paiement',
  partial: 'Paiement incomplet',
  paid: 'Paiement intégral',
};
