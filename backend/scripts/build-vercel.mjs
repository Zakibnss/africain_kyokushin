import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/**
 * Bundle Vercel du backend.
 *
 * Objectif : produire UN fichier `api/server.js` autonome (express, cors,
 * helmet, pg, pdfkit, … inclus) afin que le traçage de dépendances de Vercel
 * n'ait plus à deviner node_modules. Le fichier source `api/index.ts` exporte
 * l'application Express par défaut (pas de `listen`) ; l'entrypoint versionné
 * `api/index.js` charge ensuite le bundle généré.
 *
 * `unicode-properties` (dépendance transitive de pdfkit) utilise
 * `new URL('./data.trie', import.meta.url)` dans sa variante Node. Une fois
 * bundlé en CommonJS, `import.meta.url` n'existe plus. On force donc sa
 * variante navigateur, qui embarque le trie en base64 : aucun accès disque.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, '..');
const unicodeBrowserTrie = path.join(
  backendRoot,
  'node_modules',
  'unicode-properties',
  'binaryTrie.browser.js',
);

// Entrée/sortie surchargeables pour les smoke tests locaux du bundle.
// Par défaut : l'entrypoint serverless Vercel.
const entryPoint = process.argv[2] ?? 'api/index.ts';
const outfile = process.argv[3] ?? 'api/server.js';

await build({
  absWorkingDir: backendRoot,
  entryPoints: [entryPoint],
  bundle: true,
  platform: 'node',
  target: 'node20',
  outfile,
  external: ['pg-native'],
  logLevel: 'info',
  plugins: [
    {
      name: 'unicode-properties-browser-trie',
      setup(build) {
        build.onResolve({ filter: /^#binary-trie$/ }, (args) => {
          if (!args.importer.includes(`${path.sep}unicode-properties${path.sep}`)) {
            return null;
          }
          return { path: unicodeBrowserTrie };
        });
      },
    },
  ],
});
