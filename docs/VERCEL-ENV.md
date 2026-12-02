# Variables d’environnement Vercel

À configurer dans le projet Vercel : **Settings → Environment Variables**.
Les valeurs ci-dessous sont des **modèles** : ne jamais coller de vrai secret
dans ce fichier ni dans le dépôt.

Le fichier `vercel.json` à la racine déclare deux services :

- `backend/` (racine `backend/`) : sert toutes les routes `/api/*`.
- `frontend/` (racine `frontend/`) : sert `/` et les routes SPA.

## Backend — disponible pour toutes les routes `/api/*`

| Variable | Valeur attendue | Remarques |
| --- | --- | --- |
| `SUPABASE_URL` | `https://xxx.supabase.co` | URL du projet Supabase existant. |
| `SUPABASE_ANON_KEY` | `eyJ...` | Clé publique (anon). Peut être exposée, mais reste côté backend ici. |
| `SUPABASE_SERVICE_ROLE_KEY` | `eyJ...` | ⚠️ **Secret**. Backend uniquement, jamais préfixée `VITE_`. |
| `DATABASE_URL` | `postgresql://postgres.<ref>:<mot-de-passe>@aws-1-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require&uselibpqcompat=true` | Connexion `pg` via le **Transaction Pooler** (obligatoire : l’hôte direct `db.<ref>.supabase.co` n’est pas résolu ici). `uselibpqcompat=true` conserve le sens libpq de `sslmode=require` avec le certificat auto-signé du pooler. Utilisée par `withTransaction` et les lectures SQL des états de paiement / rapports. |
| `SUPABASE_JWT_SECRET` | `xxx` | Vérification des JWT. ⚠️ Secret. |
| `PORT` | `4000` | Ignoré par Vercel (la plateforme injecte son propre port), conservé pour la cohérence avec le dev local et `src/server.ts`. |
| `FRONTEND_URL` | `https://<projet>.vercel.app` | Utilisé par CORS et les en-têtes de sécurité. |
| `PUBLIC_BASE_URL` | `https://<projet>.vercel.app` | Base de construction des QR codes. |
| `TIMEZONE` | `Africa/Algiers` | Affichage et calculs métier. |
| `NODE_ENV` | `production` | Vercel le positionne généralement déjà ; le déclarer évite toute ambiguïté. |
| `ACCOUNTING_LARGE_TRANSACTION_THRESHOLD` | `500000` | Optionnel : défaut 500 000 DZD dans `src/config/env.ts`. |

> Toutes ces variables sont **requises** au chargement de `src/config/env.ts`
> (sauf `ACCOUNTING_LARGE_TRANSACTION_THRESHOLD`, qui a une valeur par défaut).
> Une variable manquante fait échouer le démarrage de la fonction backend.

## Frontend — exposées au navigateur (préfixe `VITE_`)

| Variable | Valeur attendue | Remarques |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | `https://xxx.supabase.co` | Doit correspondre à `SUPABASE_URL`. |
| `VITE_SUPABASE_ANON_KEY` | `eyJ...` | Clé **anon** uniquement. |
| `VITE_PUBLIC_BASE_URL` | `https://<projet>.vercel.app` | Doit être **identique** à `PUBLIC_BASE_URL`. |

`VITE_API_URL` ne doit **pas** être définie dans Vercel : le code utilise
`baseURL: import.meta.env.VITE_API_URL || '/api'`, donc l’absence de variable
active le routage relatif `/api` → backend via `vercel.json`. En local, le
proxy Vite (`frontend/vite.config.ts`) fait la même chose vers
`http://localhost:4000` ; `VITE_API_URL` peut rester commentée dans
`frontend/.env` pour forcer le backend direct si besoin.

## Points d’attention

- `PUBLIC_BASE_URL` et `VITE_PUBLIC_BASE_URL` doivent pointer vers le **même
  domaine final** (celui de Vercel, ou le domaine personnalisé si vous en
  ajoutez un). Ces URLs servent à construire les liens des QR codes
  (`/scan/:registration_id`).
- **Si l’une de ces URLs change, tous les QR codes déjà émis doivent être
  régénérés** (voir `docs/DEPLOYMENT-VERCEL.md`, étape 4).
- Ne jamais mettre `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` ni
  `SUPABASE_JWT_SECRET` dans une variable `VITE_*` : elles seraient visibles
  dans le bundle du navigateur.
- Appliquez les variables à au moins **Production**. Si vous utilisez aussi
  les environnements Preview/Development, renseignez-les également (les URLs
  de preview sont différentes et nécessiteraient une régénération des QR).
- Le serveur PostgreSQL de Supabase doit accepter les connexions depuis les
  IP sortantes de Vercel. Aucune modification du schéma n’est nécessaire.
