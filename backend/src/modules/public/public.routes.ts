import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { MealType, PaymentTypeCode } from '../../domain/roles';
import { logAudit } from '../../services/audit.service';
import { supabaseAdmin } from '../../services/supabaseAdmin';
import { AppError, badRequest, notFound } from '../../types/errors';
import { asyncHandler } from '../../utils/asyncHandler';
import { eventDate } from '../../utils/time';
import { computeMemberStatuses } from '../payments/payment-status.service';

export const publicRouter = Router();

/** Identifiant fonctionnel : 2 à 31 caractères, lettres/chiffres/tirets. */
const REGISTRATION_ID_RE = /^[A-Z0-9][A-Z0-9-]{1,30}$/i;

function tooManyRequests(_req: Request, res: Response): void {
  res.status(429).json({
    error: 'rate_limit_exceeded',
    message: 'Trop de requêtes. Réessayez dans une minute.',
  });
}

/** 20 requêtes / minute / IP sur la fiche publique. */
export const publicIpRateLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: tooManyRequests,
});

/**
 * 60 requêtes / minute / registration_id, TOUTES IP CONFONDUES.
 * Le registration_id étant devinable (KYK-001, KYK-002…), un attaquant qui
 * répartit ses requêtes sur plusieurs IP ne doit pas pouvoir énumérer les
 * fiches. La clé est volontairement indépendante de l'IP.
 */
export const registrationRateLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: false, // le compteur IP est déjà exposé par le limiter ci-dessus
  legacyHeaders: false,
  keyGenerator: (req) => `registration:${String(req.params.registration_id ?? '').trim().toUpperCase()}`,
  handler: tooManyRequests,
});

type DistributionStatus = 'distributed' | 'not_distributed';

publicRouter.get(
  '/participants/scan/:registration_id',
  publicIpRateLimiter,
  registrationRateLimiter,
  asyncHandler(async (req, res) => {
    const raw = String(req.params.registration_id ?? '').trim();
    if (!REGISTRATION_ID_RE.test(raw)) {
      throw badRequest('invalid_format', 'Identifiant invalide.');
    }

    // Comparaison case-insensitive : l'ID est stocké tel que saisi à la
    // création, mais `UPPER(member_id) = UPPER(:param)` est appliqué à la
    // lecture. `ilike` sans joker en est l'équivalent PostgREST.
    const registrationId = raw.toUpperCase();
    const { data: member, error: memberError } = await supabaseAdmin
      .from('members')
      .select('id, member_id, first_name, last_name, role, country_id, qr_token_revoked_at')
      .ilike('member_id', raw)
      .maybeSingle();

    if (memberError) {
      throw new AppError(500, 'database_error', 'Impossible de vérifier le QR code.');
    }

    // Audit RGPD-compatible : aucun IP, aucun token. Seul un hash tronqué du
    // user-agent permet de repérer un scan automatisé.
    const uaHash = createHash('sha256')
      .update(req.header('user-agent') ?? '')
      .digest('hex')
      .slice(0, 8);
    await logAudit({
      action: 'public_scan',
      entityTable: 'members',
      entityId: member?.id ?? null,
      details: {
        registration_id: registrationId,
        ua_hash: uaHash,
        timestamp: new Date().toISOString(),
      },
    });

    // Message neutre : inconnu ET révoqué sont indifférenciables.
    if (!member || member.qr_token_revoked_at) {
      throw notFound('invalid_registration', 'QR code invalide ou révoqué.');
    }

    const { data: country, error: countryError } = await supabaseAdmin
      .from('countries')
      .select('name, iso2')
      .eq('id', member.country_id)
      .maybeSingle();
    if (countryError) {
      throw new AppError(500, 'database_error', 'Impossible de charger le pays.');
    }

    // --- Statut des paiements (aucun montant ne sort de l'API) ---
    // Toute la résolution tarifaire/statut est déléguée au service centralisé :
    // aucune comparaison montant payé / attendu n'est dupliquée ici.
    const today = eventDate();
    const { data: paymentTypes, error: typesError } = await supabaseAdmin
      .from('payment_types')
      .select('id, code, label')
      .eq('active', true);
    if (typesError) {
      throw new AppError(500, 'database_error', 'Impossible de charger les types de paiement.');
    }

    const codes = (paymentTypes ?? []).map((type) => type.code as PaymentTypeCode);
    const statuses = await computeMemberStatuses(member.id as string, codes);
    const payments = codes.map((code) => ({
      type: code,
      status: statuses.get(code)?.status ?? 'not_applicable',
    }));

    // --- Repas du jour (fuseau Africa/Algiers) ---
    const { data: meals, error: mealsError } = await supabaseAdmin
      .from('meal_distributions')
      .select('meal')
      .eq('member_id', member.id)
      .eq('meal_date', today);
    if (mealsError) {
      throw new AppError(500, 'database_error', 'Impossible de charger les repas.');
    }
    const distributed = new Set((meals ?? []).map((row) => row.meal as MealType));
    const mealStatus = (meal: MealType): DistributionStatus =>
      distributed.has(meal) ? 'distributed' : 'not_distributed';

    // --- Hébergement actif ---
    const { data: assignment, error: assignmentError } = await supabaseAdmin
      .from('room_assignments')
      .select('room_id')
      .eq('member_id', member.id)
      .eq('status', 'active')
      .maybeSingle();
    if (assignmentError) {
      throw new AppError(500, 'database_error', 'Impossible de charger l\'hébergement.');
    }

    let accommodation: { block: string; room: string } | null = null;
    if (assignment) {
      const { data: room, error: roomError } = await supabaseAdmin
        .from('rooms')
        .select('room_number, block_id')
        .eq('id', assignment.room_id)
        .maybeSingle();
      if (roomError) {
        throw new AppError(500, 'database_error', 'Impossible de charger la chambre.');
      }
      if (room) {
        const { data: block, error: blockError } = await supabaseAdmin
          .from('accommodation_blocks')
          .select('name')
          .eq('id', room.block_id)
          .maybeSingle();
        if (blockError) {
          throw new AppError(500, 'database_error', 'Impossible de charger le bloc.');
        }
        accommodation = {
          block: block?.name ?? '',
          room: room.room_number as string,
        };
      }
    }

    res.json({
      participant: {
        member_id: member.member_id,
        first_name: member.first_name,
        last_name: member.last_name,
        country: {
          name: country?.name ?? '',
          iso2: country ? String(country.iso2).trim() : '',
        },
        role: member.role,
      },
      payments,
      meals_today: {
        date: today,
        breakfast: mealStatus('breakfast'),
        lunch: mealStatus('lunch'),
        dinner: mealStatus('dinner'),
      },
      accommodation,
    });
  }),
);

// Ancienne route `/participants/:token` supprimée : aucun token n'est plus
// vérifié, les QR imprimés avec l'ancien format sont à régénérer.
