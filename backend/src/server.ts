import app from './app';
import { env } from './config/env';

/**
 * Point d'entrée Node classique (développement local, Render/Railway).
 *
 * Sur Vercel, c'est `backend/api/index.ts` qui est utilisé : la plateforme
 * gère elle-même l'écoute et n'appelle jamais ce fichier.
 */
app.listen(env.PORT, () => {
  console.log(
    `[backend] Kyokushin Event Manager — http://localhost:${env.PORT} (${env.TIMEZONE})`,
  );
});
