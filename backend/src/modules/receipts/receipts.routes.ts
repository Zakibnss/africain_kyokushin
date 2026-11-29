import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireRole } from '../../middleware/requireRole';
import {
  cancel,
  download,
  generate,
  generateCollective,
  getById,
  getPdf,
  list,
} from './receipts.controller';

export const receiptsRouter = Router();

// Aucune route publique : les reçus contiennent des données financières nominatives.
receiptsRouter.use(authenticate);

const canWrite = requireRole('admin', 'cashier', 'finance_manager');
const canRead = requireRole('admin', 'cashier', 'finance_manager');
const canCancel = requireRole('admin', 'finance_manager');

// Écritures — routes statiques AVANT les routes paramétrées.
receiptsRouter.post('/generate', canWrite, generate);
receiptsRouter.post('/generate-collective', canWrite, generateCollective);
receiptsRouter.post('/download', canWrite, download);
receiptsRouter.post('/:id/cancel', canCancel, cancel);

// Lectures
receiptsRouter.get('/', canRead, list);
receiptsRouter.get('/:id/pdf', canRead, getPdf);
receiptsRouter.get('/:id', canRead, getById);

receiptsRouter.use((_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Route reçus inconnue.' });
});
