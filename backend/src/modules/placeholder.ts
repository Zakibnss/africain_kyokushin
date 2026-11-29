import { Router } from 'express';
import { authenticate } from '../middleware/auth';

/** Route temporaire, authentifiée, pour les modules des phases suivantes. */
export function placeholderRouter(moduleName: string): Router {
  const router = Router();
  router.use(authenticate);
  router.get('/', (_req, res) => {
    res.json({ module: moduleName, status: 'placeholder', message: 'Module prévu en phase suivante.' });
  });
  return router;
}
