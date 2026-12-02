# Déploiement sur Vercel (monorepo unifié)

Ce document décrit la **préparation** du dépôt. Aucun déploiement n’a été
effectué et aucun compte Vercel n’a été créé : les étapes ci-dessous sont à
réaliser manuellement après validation.

## Architecture

- Un seul dépôt GitHub et un seul projet Vercel.
- `vercel.json` (à la racine) déclare deux services :
  - `frontend/` (React/Vite) → `/`
  - `backend/` (Express) → `/api/*`
- Frontend : `https://<projet>.vercel.app/`
- Backend : `https://<projet>.vercel.app/api/*`
- Base de données : Supabase existante, **aucune modification du schéma**.

## Prérequis

- Compte GitHub (le dépôt existe déjà : `https://github.com/Zakibnss/africain_kyokushin.git`).
- Compte Vercel (plan Hobby gratuit suffisant).
- Instance Supabase configurée et ses identifiants (voir `docs/VERCEL-ENV.md`).

> Le nom `kyokushin-event-manager` utilisé dans les instructions de la tâche
> correspond au projet local. Le remote GitHub réel est `africain_kyokushin`
> et la branche de travail est `master` (pas `main`). Les commandes ci-dessous
> utilisent donc ces valeurs réelles.

## Étapes

### 1. Pousser le code sur GitHub

Le dépôt est déjà initialisé et connecté. Depuis la racine du dépôt :

```bash
git status
git add .
git commit -m "chore: prepare for Vercel deployment"
git push -u origin master
```

Si vous partez d’un dépôt vierge :

```bash
git init
git remote add origin https://github.com/<user>/<repo>.git
git add .
git commit -m "chore: prepare for Vercel deployment"
git push -u origin master
```

Vérifiez que `vercel.json` est bien à la **racine** du dépôt (pas dans
`frontend/` ni dans `backend/`) et qu’aucun fichier `.env` ni secret n’est
suivi par Git (`.gitignore` exclut les `.env*` et `.env.example`).

### 2. Créer le projet Vercel

1. Aller sur https://vercel.com/new.
2. Importer le dépôt GitHub.
3. Framework Preset : **Other** (le routage est décrit par `vercel.json`).
4. Root Directory : **laisser vide** (racine du dépôt ; `vercel.json` gère les
   deux services).
5. Configurer les variables d’environnement : voir `docs/VERCEL-ENV.md`.
6. Cliquer **Deploy**.

Ne pas définir `VITE_API_URL` dans Vercel : le routage `/api` est géré par
`vercel.json` et par le `baseURL: '/api'` du client Axios.

### 3. Vérifier le déploiement

- `https://<projet>.vercel.app/api/health` → **200**, corps :
  `{ "status": "ok", "timestamp": "..." }`.
- `https://<projet>.vercel.app/` → page de connexion.
- `https://<projet>.vercel.app/api/auth/login` → réponse du backend (401 si
  aucun identifiant, pas une 404 Vercel).

Si `/api/health` renvoie une 404, vérifier `vercel.json` et le fait que
`backend/api/index.ts` exporte bien l’application Express par défaut.

### 4. Régénérer les QR codes

Les QR codes intègrent `PUBLIC_BASE_URL` / `VITE_PUBLIC_BASE_URL`. Après le
premier déploiement sur le domaine Vercel (ou tout changement de domaine) :

1. Se connecter en admin.
2. Aller sur `/admin/qr-codes`.
3. Sélectionner tous les membres.
4. **Révoquer le QR**, puis **Réactiver le QR** pour forcer la régénération
   avec la nouvelle URL.

Tant que cette étape n’est pas faite, les anciens QR pointent encore vers
l’ancien domaine.

### 5. Tester de bout en bout

- Login admin.
- Créer un membre.
- Télécharger son QR code.
- Scanner avec un téléphone → fiche publique.
- Tenter un import Excel (vérifie `multer` en mémoire et la transaction `pg`).
- Télécharger un reçu PDF et une archive ZIP (vérifie les flux en mémoire).

## Limites du plan Hobby Vercel

- 300 s max par fonction (largement suffisant pour nos usages).
- 250 Mo max par bundle backend (à surveiller : `exceljs`, `pdfkit`, `xlsx`).
- 100 Go de bande passante par mois (suffisant pour une compétition).
- Pas de WebSocket (le projet n’en utilise pas).
- Les fonctions sont stateless : le pool `pg` est limité à `max: 1` et les
  uploads PDF/ZIP/Excel restent en mémoire, sans écriture disque.

## Dépannage

- **« Function timeout » sur l’import Excel** : réduire la taille du fichier
  (limite applicative : 5 Mo) ou passer au plan Pro.
- **« Module not found »** : vérifier que `vercel.json` pointe vers les bons
  roots (`frontend/` et `backend/`) et que `backend/api/index.ts` existe.
- **Erreurs CORS** : vérifier `FRONTEND_URL` dans les variables Vercel
  (doit être exactement `https://<projet>.vercel.app`, sans slash final).
- **401 sur toutes les routes** : vérifier `SUPABASE_JWT_SECRET` et
  `SUPABASE_SERVICE_ROLE_KEY` côté backend.
- **`getaddrinfo ENOTFOUND db.<ref>.supabase.co`** sur les états de paiement
  ou les rapports : `DATABASE_URL` pointe vers l’hôte direct PostgreSQL.
  Utiliser le **Transaction Pooler** :
  `postgresql://postgres.<ref>:<mot-de-passe>@aws-1-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require&uselibpqcompat=true`
  (utilisateur préfixé `postgres.`, port `6543`, compatibilité libpq pour le
  certificat auto-signé du pooler).
- **QR codes invalides** : `PUBLIC_BASE_URL` et `VITE_PUBLIC_BASE_URL` doivent
  être identiques, puis régénérer les QR (étape 4).
- **`Configuration_backend_invalide` au démarrage** : une variable requise par
  `backend/src/config/env.ts` manque ou est invalide dans Vercel.

## Vérifications locales effectuées avant préparation

```bash
cd backend && npm run build
cd backend && npm test
cd frontend && npm run build
cd frontend && npm run typecheck
```

Les détails des changements et des points d’attention sont dans le
récapitulatif fourni avec cette préparation.
