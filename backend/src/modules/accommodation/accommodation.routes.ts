import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireRole } from '../../middleware/requireRole';
import {
  assignRoom,
  assignRoomBatch,
  cancelAssignment,
  createBlock,
  createRoom,
  deleteBlock,
  deleteRoom,
  exportRooms,
  getMemberAccommodation,
  getOccupancy,
  getRoomByNumber,
  listBlocks,
  listRooms,
  updateBlock,
  updateRoom,
} from './accommodation.controller';

export const accommodationRouter = Router();

// Aucune route publique : tout passe par le JWT + profil actif.
accommodationRouter.use(authenticate);

const canWrite = requireRole('admin', 'accommodation_manager');
const canDelete = requireRole('admin');

// Blocs
accommodationRouter.get('/blocks', listBlocks);
accommodationRouter.post('/blocks', canWrite, createBlock);
accommodationRouter.put('/blocks/:id', canWrite, updateBlock);
accommodationRouter.delete('/blocks/:id', canDelete, deleteBlock);

// Chambres
accommodationRouter.get('/rooms', listRooms);
accommodationRouter.post('/rooms', canWrite, createRoom);
accommodationRouter.put('/rooms/:id', canWrite, updateRoom);
accommodationRouter.delete('/rooms/:id', canDelete, deleteRoom);

// Tableau de bord + export
accommodationRouter.get('/occupancy', getOccupancy);
accommodationRouter.get('/export/rooms', canWrite, exportRooms);

// Affectations
accommodationRouter.post('/assign', canWrite, assignRoom);
accommodationRouter.post('/assign-batch', canWrite, assignRoomBatch);
accommodationRouter.post('/assignments/:id/cancel', canWrite, cancelAssignment);

// Recherches
accommodationRouter.get('/member/:memberId', getMemberAccommodation);
accommodationRouter.get('/room', getRoomByNumber);

accommodationRouter.use((_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Route hébergement inconnue.' });
});
