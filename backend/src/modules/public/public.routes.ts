import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { MealType, PaymentTypeCode } from '../../domain/roles';
import { hashToken } from '../../services/qr.service';
import { supabaseAdmin } from '../../services/supabaseAdmin';
import { AppError, notFound } from '../../types/errors';
import { asyncHandler } from '../../utils/asyncHandler';
import { eventDate } from '../../utils/time';
import { computeMemberStatuses } from '../payments/payment-status.service';

export const publicRouter = Router();

/** SEUL endpoint sans authentification : 30 requêtes / minute / IP. */
export const publicRateLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      error: 'rate_limit_exceeded',
      message: 'Trop de requêtes. Réessayez dans une minute.',
    });
  },
});

type DistributionStatus = 'distributed' | 'not_distributed';

publicRouter.get(
  '/participants/:token',
  publicRateLimiter,
  asyncHandler(async (req, res) => {
    const token = String(req.params.token);
    const hash = hashToken(token);

    const { data: member, error: memberError } = await supabaseAdmin
      .from('members')
      .select('id, member_id, first_name, last_name, role, country_id')
      .eq('qr_token_hash', hash)
      .is('qr_token_revoked_at', null)
      .maybeSingle();

    if (memberError) {
      throw new AppError(500, 'database_error', 'Impossible de vérifier le QR code.');
    }
    if (!member) {
      // Message neutre : token invalide ET révoqué sont indifférenciables.
      throw notFound('invalid_token', 'QR code invalide ou révoqué.');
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
