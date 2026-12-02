import app from '../src/app';

/**
 * Entrée serverless Vercel.
 *
 * L'application Express est exportée par défaut : Vercel gère le cycle de
 * vie de la fonction et n'a pas besoin d'appeler `listen()` ici.
 */
export default app;
