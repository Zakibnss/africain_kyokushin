import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireRole } from '../../middleware/requireRole';
import { exportFinancialReport, getFinancialReport } from './reports.controller';

export const reportsRouter = Router();

// Aucune route publique : les rapports contiennent des données financières.
reportsRouter.use(authenticate);

const canRead = requireRole('admin', 'finance_manager', 'cashier');
const canExport = requireRole('admin', 'finance_manager');

// Route statique avant toute route paramétrée.
reportsRouter.get('/financial/export', canExport, exportFinancialReport);
reportsRouter.get('/financial', canRead, getFinancialReport);

reportsRouter.use((_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Route rapports inconnue.' });
});
