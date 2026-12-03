'use strict';

/**
 * Entrypoint Vercel versionné.
 *
 * Vercel valide l'`entrypoint` déclaré dans `vercel.json` avant d'exécuter le
 * build : il doit donc exister dans le dépôt Git. Le bundle autonome est
 * généré par `npm run build:vercel` dans `api/server.js` (fichier ignoré par
 * Git), puis chargé ici.
 */
const bundle = require('./server.js');

module.exports = bundle && bundle.default ? bundle.default : bundle;
