import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireRole } from '../../middleware/requireRole';
import {
  cancelTransaction,
  createCollective,
  createIndividual,
  createRate,
  deactivateRate,
  getMemberHistory,
  getStatus,
  getTransaction,
  listRates,
  listTypes,
  updateRate,
} from './payments.controller';

export const paymentsRouter = Router();

// Aucune route publique : même /types exige un JWT.
paymentsRouter.use(authenticate);

const canWrite = requireRole('admin', 'cashier', 'finance_manager');
const canRead = requireRole('admin', 'cashier', 'finance_manager');
/** Consultation seule (Phase 7) : member_manager peut voir l'état global. */
const canReadStatus = requireRole('admin', 'cashier', 'finance_manager', 'member_manager');
const canManageRates = requireRole('admin', 'finance_manager');
const canCancel = requireRole('admin', 'finance_manager');

// Types et tarifs
paymentsRouter.get('/types', listTypes);
paymentsRouter.get('/rates', canRead, listRates);
paymentsRouter.post('/rates', canManageRates, createRate);
paymentsRouter.put('/rates/:id', canManageRates, updateRate);
paymentsRouter.delete('/rates/:id', canManageRates, deactivateRate);

// Écritures financières (withTransaction côté service)
paymentsRouter.post('/individual', canWrite, createIndividual);
paymentsRouter.post('/collective', canWrite, createCollective);
paymentsRouter.post('/transactions/:id/cancel', canCancel, cancelTransaction);
// Alias historique demandé dans le cahier des charges (A.7).
paymentsRouter.post('/:id/cancel', canCancel, cancelTransaction);

// Lectures
paymentsRouter.get('/status', canReadStatus, getStatus);
paymentsRouter.get('/member/:memberId', canRead, getMemberHistory);
paymentsRouter.get('/transactions/:id', canRead, getTransaction);

paymentsRouter.use((_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Route paiements inconnue.' });
});
