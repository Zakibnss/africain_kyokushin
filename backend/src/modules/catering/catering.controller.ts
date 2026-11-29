import { currentUser } from '../../middleware/auth';
import { logAudit } from '../../services/audit.service';
import { AppError } from '../../types/errors';
import { asyncHandler } from '../../utils/asyncHandler';
import { algiersDate } from '../../utils/time';
import * as service from './catering.service';
import {
  exportQuerySchema,
  historyQuerySchema,
  reportsQuerySchema,
  statusQuerySchema,
  validateMealSchema,
} from './catering.schemas';

export const validateMeal = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const input = validateMealSchema.parse(req.body);
  const result = await service.validateMeal(input, actor.id);

  // Audit normal : présent dans TOUS les cas, y compris le doublon (409).
  const details = {
    member_id: result.member.member_id,
    member_code: result.member.member_code,
    meal: input.meal,
    meal_date: input.meal_date,
    inserted: result.inserted,
  };
  await logAudit({
    actorId: actor.id,
    action: 'meal_validated',
    entityTable: 'meal_distributions',
    entityId: result.distribution.id,
    details,
  });

  // Une validation pour une date décalée est autorisée (rattrapage) mais tracée.
  if (input.meal_date !== algiersDate()) {
    await logAudit({
      actorId: actor.id,
      action: 'catering_validate_off_date',
      entityTable: 'meal_distributions',
      entityId: result.distribution.id,
      details: { ...details, today: algiersDate() },
    });
  }

  if (!result.inserted) {
    throw new AppError(409, 'already_served', 'Ce repas a déjà été distribué à ce participant.', {
      status: 'already_served',
      validated_at: result.distribution.validated_at,
      member: result.member,
      validated_by_name:
        result.validated_by_name ?? actor.display_name?.trim() ?? 'Utilisateur inconnu',
    });
  }

  res.status(201).json({
    status: 'validated',
    distribution: result.distribution,
    member: result.member,
  });
});

export const getStatus = asyncHandler(async (req, res) => {
  const query = statusQuerySchema.parse(req.query);
  res.json(await service.getMealStatus(query));
});

export const getReports = asyncHandler(async (req, res) => {
  const query = reportsQuerySchema.parse(req.query);
  res.json(await service.getReport(query));
});

export const getHistory = asyncHandler(async (req, res) => {
  const query = historyQuerySchema.parse(req.query);
  res.json(await service.getHistory(query));
});

export const exportMeals = asyncHandler(async (req, res) => {
  const query = exportQuerySchema.parse(req.query);
  const buffer = await service.exportMealsAsXlsx(query);
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="repas-${query.meal}-${query.date}.xlsx"`,
  );
  res.send(buffer);
});
