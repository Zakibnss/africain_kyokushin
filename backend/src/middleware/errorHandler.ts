import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { AppError } from '../types/errors';
import { logServerError } from '../utils/log';

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'validation_error',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  if (err instanceof AppError) {
    const body: Record<string, unknown> = { error: err.code, message: err.message };
    if (err.details !== undefined) {
      // Les détails restent dans `details` pour le frontend existant et sont
      // aussi exposés à la racine (ex. `current_room`, `capacity`, `occupied`).
      body.details = err.details;
      if (typeof err.details === 'object' && err.details !== null && !Array.isArray(err.details)) {
        for (const [key, value] of Object.entries(err.details)) {
          if (key !== 'error' && key !== 'message' && key !== 'details') body[key] = value;
        }
      }
    }
    res.status(err.status).json(body);
    return;
  }

  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'invalid_json', message: 'Corps JSON invalide.' });
    return;
  }

  // Erreurs HTTP de body-parser / multer (413 entity.too.large, 415, ...).
  // On ne relaie que le statut : jamais le message brut ni la stack.
  const httpStatus = (err as { status?: unknown }).status;
  if (typeof httpStatus === 'number' && httpStatus >= 400 && httpStatus < 500) {
    res.status(httpStatus).json({
      error: 'bad_request',
      message: httpStatus === 413 ? 'Corps JSON trop volumineux (1 Mo maximum).' : 'Requête invalide.',
    });
    return;
  }

  logServerError('error', err);
  if (!env.isProduction && err instanceof Error) {
    res.status(500).json({ error: 'internal_error', message: err.message, stack: err.stack });
    return;
  }
  res.status(500).json({ error: 'internal_error', message: 'Erreur interne du serveur.' });
};
