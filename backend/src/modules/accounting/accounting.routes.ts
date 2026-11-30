import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireRole } from '../../middleware/requireRole';
import { getDashboard } from './accounting.controller';

export const accountingRouter = Router();

accountingRouter.use(authenticate);

accountingRouter.get(
  '/dashboard',
  requireRole('admin', 'finance_manager', 'cashier'),
  getDashboard,
);

accountingRouter.use((_req, res) =>
  res.status(404).json({ error: 'not_found', message: 'Route comptabilité inconnue.' }),
);
