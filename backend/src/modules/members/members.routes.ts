import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { importRateLimiter } from '../../config/security';
import { authenticate } from '../../middleware/auth';
import { requireRole } from '../../middleware/requireRole';
import { badRequest } from '../../types/errors';
import {
  createMemberRecord,
  deleteNotSupported,
  downloadTemplate,
  getCountries,
  getMember,
  getPublicUrl,
  importConfirm,
  importPreview,
  listMembers,
  revokeMemberQrCode,
  updateMemberRecord,
} from './members.controller';

export const membersRouter = Router();

// Lecture : tout utilisateur authentifié (les autres modules ont besoin des membres).
membersRouter.use(authenticate);

const WRITE_ROLES = ['admin', 'member_manager'] as const;
const canWrite = requireRole(...WRITE_ROLES);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!/\.xlsx$/i.test(file.originalname)) {
      callback(badRequest('invalid_file_type', 'Seuls les fichiers .xlsx sont acceptés.'));
      return;
    }
    callback(null, true);
  },
});

const singleFile: RequestHandler = (req, res, next) => {
  upload.single('file')(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        next(badRequest('file_too_large', 'Fichier trop volumineux (5 Mo maximum).'));
        return;
      }
      next(badRequest('invalid_upload', 'Dépôt du fichier invalide.', { code: error.code }));
      return;
    }
    next(error);
  });
};

// Routes statiques AVANT /:id pour éviter toute collision.
membersRouter.get('/countries', getCountries);
membersRouter.get('/import/template', canWrite, downloadTemplate);
membersRouter.post('/import/preview', importRateLimiter, canWrite, singleFile, importPreview);
membersRouter.post('/import/confirm', importRateLimiter, canWrite, singleFile, importConfirm);

membersRouter.get('/', listMembers);
membersRouter.post('/', canWrite, createMemberRecord);
membersRouter.get('/:id', getMember);
membersRouter.put('/:id', canWrite, updateMemberRecord);
membersRouter.delete('/:id', canWrite, deleteNotSupported);
membersRouter.post('/:id/revoke-qr', canWrite, revokeMemberQrCode);
membersRouter.get('/:id/public-url', requireRole('admin', 'member_manager'), getPublicUrl);

membersRouter.use((_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Route membres inconnue.' });
});
