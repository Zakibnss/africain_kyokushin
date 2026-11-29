import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireRole } from '../../middleware/requireRole';
import {
  exportMeals,
  getHistory,
  getReports,
  getStatus,
  validateMeal,
} from './catering.controller';

export const cateringRouter = Router();

// Aucune route publique : le JWT est exigé pour les lectures comme pour les écritures.
cateringRouter.use(authenticate);

const canWrite = requireRole('admin', 'catering_manager');

// Écriture atomique (RPC validate_meal) — réservée aux agents restauration.
cateringRouter.post('/validate', canWrite, validateMeal);

// Lectures — tout utilisateur authentifié ; le frontend filtre selon les rôles.
cateringRouter.get('/status', getStatus);
cateringRouter.get('/reports', getReports);
cateringRouter.get('/history', getHistory);
cateringRouter.get('/export', exportMeals);

cateringRouter.use((_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Route restauration inconnue.' });
});
