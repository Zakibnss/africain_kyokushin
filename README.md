# Kyokushin Event Manager

Plateforme de gestion administrative et financière d'une compétition africaine de Kyokushin Kai Karate.

**Phases livrées :** initialisation, authentification, gestion des comptes staff (admin), QR codes (génération / révocation / scan public), **module Membres complet** (CRUD, import Excel, fiches, URL publique contrôlée), **module Hébergement complet** (blocs, chambres, affectations transactionnelles, recherche, capacité, export XLSX), **module Restauration complet** (validation atomique des repas, UI scan vert/rouge, rapports, export XLSX, fuseau `Africa/Algiers` strict), **module Paiements complet** (tarifs, encaissements individuels/collectifs, annulation traçable), **module Reçus complet** (génération individuelle/collective, PDF privé, consultation, réimpression, annulation), **module Payment Status complet** (tableau color-coded, filtres URL, légende accessible, modale détail membre) et **module Rapports financiers complet** (agrégation par pays/type, exports Excel/PDF en mémoire, audits, `/reports`), ainsi que le **module Comptabilité complet** (dashboard financier en lecture seule, cache 5 min invalidé sur mutation, alertes, `/accounting`).  

---

## 1. Architecture

| Couche | Technologie |
|---|---|
| Frontend | React 19 + TypeScript strict + Vite 7 + TailwindCSS 4 + React Router 7 |
| Backend | Express 5 + TypeScript strict (toutes les règles métier) |
| Base de données | Supabase PostgreSQL (RLS activée sur toutes les tables exposées) |
| Auth | Supabase Auth (`signInWithPassword`, JWT bearer) |
| Stockage | Supabase Storage, bucket privé `qr-codes` |

Règles garanties par la conception :

- Le frontend **ne modifie jamais** directement les montants financiers.
- Toute opération financière passera par Express dans une transaction PostgreSQL (phase 2+).
- La clé `service_role` est **uniquement** dans `backend/.env` (jamais exposée au frontend).
- `profiles.is_active = false` ⇒ refus partout (401 au login, 403 sur toutes les routes protégées).
- Un utilisateur peut avoir plusieurs rôles `app_role`.
- Le token QR en clair n'est jamais journalisé ni persisté : seul son hash SHA-256 est stocké.
- Toutes les opérations métier (membres **et hébergement**) passent par Express, jamais par un client Supabase direct.
- `DATABASE_URL` (connexion PostgreSQL directe) reste backend only ; RLS reste activée, aucun `SET ROLE` ni désactivation.
- Le pool `pg` n'est utilisé **que** pour les transactions multi-requêtes : import Excel, affectation hébergement (`POST /api/accommodation/assign`) et, plus tard, paiements. Toutes les autres écritures utilisent `supabaseAdmin`.
- La validation d'un repas passe par la RPC Postgres `public.validate_meal` (`ON CONFLICT ... DO NOTHING RETURNING`) via `supabaseAdmin.rpc` : aucun `pg`, aucun `SELECT` avant `INSERT` dans le module Restauration.

---

## 2. Arborescence

```
kyokushin-event-manager/
├── frontend/src/
│   ├── pages/{auth,admin,restauration,hebergement,payments,payment-status,accounting,members,public}/
│   ├── pages/accommodation/{AccommodationHomePage,BlocksRoomsPage,AssignRoomPage,SearchAccommodationPage,RoomDetailPage,MemberAccommodationPage}.tsx
│   ├── pages/catering/{CateringHomePage,CateringScanPage,CateringReportsPage}.tsx
│   ├── pages/payment-status/{PaymentStatusPage,MemberStatusDetailModal,TypeStatusBadge,constants}.tsx|ts
│   ├── components/{auth,qr,participant}/ + ui.tsx (navigation principale)
│   ├── services/{authService,adminService,qrService,memberService,accommodationService,participantService,cateringService}.ts
│   ├── components/members/{MemberFilters,QrStatusBadge}.tsx
│   ├── hooks/{useAuth,usePublicParticipant,useAlgiersDate}.ts
│   ├── types/{auth,admin,qr,participant,member,accommodation,catering}.ts
│   ├── pages/members/{MembersListPage,MemberFormPage,MemberDetailPage,MembersImportPage}.tsx
│   ├── contexts/AuthContext.tsx
│   ├── App.tsx, main.tsx, index.css
├── backend/src/
│   ├── modules/{auth,admin,qr,public,members,accommodation,catering,payments,receipts,payment-status,reports}/
│   │   ├── members/{members.routes,members.controller,members.service,members.schemas,members.import}.ts
│   │   ├── accommodation/{accommodation.routes,accommodation.controller,accommodation.service,accommodation.schemas}.ts
│   │   └── catering/{catering.routes,catering.controller,catering.service,catering.schemas}.ts
│   ├── middleware/{auth,requireRole,errorHandler}.ts
│   ├── services/{supabaseAdmin,supabaseAnon,audit.service,auth.service,qr.service,db}.ts
│   ├── config/env.ts, domain/roles.ts, utils/{time,...}, app.ts
├── database/
│   ├── migrations/{001_initial_schema.sql,003_catering_functions.sql}
│   └── seed/{002_countries.sql,003_admin_user.sql}
├── .env.example, .gitignore
```

---

## 3. Installation

Prérequis : Node.js ≥ 20.19 (testé avec Node 24), npm, un projet Supabase.

```powershell
cd kyokushin-event-manager/backend
npm install

cd ../frontend
npm install
```

Copier les exemples d'environnement :

```powershell
Copy-Item .env.example .env
Copy-Item ../backend/.env.example ../backend/.env
```

### Variables d'environnement

Frontend (`frontend/.env`) :

```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_API_URL=http://localhost:4000
VITE_PUBLIC_BASE_URL=http://localhost:5173
```

Backend (`backend/.env`) — **validation Zod au démarrage, refus si une variable manque** :

```
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_JWT_SECRET=
# Backend only — jamais dans le frontend ni dans un fichier versionné.
DATABASE_URL=postgresql://postgres.<ref>:<mot-de-passe>@<host>:6543/postgres?sslmode=require
PORT=4000
FRONTEND_URL=http://localhost:5173
PUBLIC_BASE_URL=http://localhost:5173
TIMEZONE=Africa/Algiers
# Optionnel — seuil de l'alerte large_transaction du dashboard comptable (DZD, défaut 500000)
ACCOUNTING_LARGE_TRANSACTION_THRESHOLD=500000
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` et `SUPABASE_JWT_SECRET` se trouvent dans Supabase → Project Settings → API.  
`SUPABASE_SERVICE_ROLE_KEY` ne doit **jamais** être copiée dans le frontend ni dans un fichier versionné.

`DATABASE_URL` est la chaîne de connexion PostgreSQL directe (Supabase → Project Settings → Database → Connection string, mode *Transaction pooler* recommandé). Elle sert aux transactions d'import (`INSERT ... SELECT ... VALUES` en une seule transaction). Le rôle utilisé est un rôle de service de confiance, équivalent à `service_role` : **RLS reste activée**, aucune désactivation ni `SET ROLE`. Cette variable est validée au démarrage au même titre que les autres.

---

## 4. Base de données

Dans le SQL Editor Supabase, exécuter **dans cet ordre** :

1. `database/migrations/001_initial_schema.sql`  
   Copie du schéma fourni + colonnes supplémentaires :
   - `profiles.is_active boolean NOT NULL DEFAULT true`
   - `members.qr_token_hash text UNIQUE` — **déprécié**, conservé pour compatibilité, laissé à NULL (plus aucun secret n'est généré)
   - `members.qr_token_revoked_at timestamptz` — source de vérité : NULL = QR actif, NOT NULL = QR révoqué
   - création idempotente du bucket Storage privé `qr-codes`.

2. `database/seed/002_countries.sql` — 15 pays (DZ, MA, TN, EG, NG, SN, CI, CM, GH, KE, ZA, ML, BF, NE, TZ).

3. `database/seed/003_admin_user.sql` — script **commenté** de promotion d'un utilisateur existant en admin : décommenter et remplacer `<uuid>`.
4. `database/migrations/003_catering_functions.sql` — fonction RPC `public.validate_meal` **uniquement** (migration additive). `REVOKE ... FROM PUBLIC` + `GRANT EXECUTE ... TO service_role`. À exécuter avant le premier `POST /api/catering/validate` (sinon erreur `PGRST202`/`database_error`).
5. `database/migrations/004_storage_buckets.sql` — crée le bucket Storage privé `receipts` (Phase 6). À exécuter avant la première génération de reçu. Aucune policy Storage publique : seul le backend `service_role` y accède.

Le schéma conserve tous les ENUM, contraintes, policies RLS, GRANTS, fonctions et la vue `member_payment_totals` d'origine. **La Phase 3 n'ajoute aucune migration** : `accommodation_blocks`, `rooms` et `room_assignments` sont utilisés tels quels, y compris l'index unique partiel `one_active_room_per_member`. **La Phase 4 ne modifie pas le schéma** : elle ajoute seulement la fonction `validate_meal`. La contrainte `UNIQUE (member_id, meal_date, meal)` de `public.meal_distributions` est celle du schéma initial et reste non négociable.

Vérification des buckets : Supabase → Storage → buckets → `qr-codes` **et** `receipts` doivent être **privés** (`public = false`). Le backend utilise `service_role` pour uploader/télécharger les PNG et les PDF ; aucun accès anon direct n'est autorisé. Vérifier également qu'aucune policy `storage.objects` ne mentionne `receipts`.

### Premier administrateur

1. Créer l'utilisateur dans Supabase Auth (email confirmé) et relever son UUID.
2. Exécuter le seed `003_admin_user.sql` décommenté avec cet UUID.
3. Se connecter sur `http://localhost:5173/login` : redirection automatique vers `/admin/users`.

---

## 5. Lancement

Terminal backend :

```powershell
cd backend
npm run dev       # ts-node-dev, réécoute automatique
npm run typecheck # tsc --noEmit, strict
npm run build     # -> dist/
npm start         # serveur compilé
```

Terminal frontend :

```powershell
cd frontend
npm run dev       # http://localhost:5173
npm run typecheck
npm run build     # -> dist/
```

Santé du backend : `GET http://localhost:4000/health` → `200 {"status":"ok",...}`.

---

## 6. Rôles et redirections

Rôles `app_role` : `admin`, `member_manager`, `accommodation_manager`, `catering_manager`, `cashier`, `finance_manager`.  
Un compte peut en posséder plusieurs. Ordre de priorité des redirections :

| Rôle | Accueil |
|---|---|
| admin | `/admin/users` |
| member_manager | `/members` (`/admin/qr-codes` reste accessible) |
| catering_manager | `/catering` |
| accommodation_manager | `/accommodation` |
| cashier | `/payments` |
| finance_manager | `/accounting` |
| aucun rôle | écran « Aucun rôle assigné, contactez l'administrateur. » |

Routes protégées : middleware JWT + profil actif + rôles. `/api/public/participants/scan/:registration_id` est le **seul** endpoint sans auth (20 req/min/IP **et** 60 req/min/registration_id).

---

## 8. URL publique et QR codes

### Variables d'environnement Vercel

Sur le dashboard Vercel, les variables suivantes doivent être définies pour le projet **africainkyokushin** :

| Variable | Valeur de production |
|---|---|
| `PUBLIC_BASE_URL` | `https://africainkyokushin.vercel.app` |
| `VITE_PUBLIC_BASE_URL` | `https://africainkyokushin.vercel.app` |

**Important** : si ces variables pointent encore sur `localhost:5173`, les QR codes générés seront invalides en production. Il faut les corriger dans les paramètres du projet Vercel et redéployer sans cache.

### Format des QR codes

Chaque membre possède un QR code deterministic à l'adresse :

```
https://africainkyokushin.vercel.app/scan/{registration_id}
```

Exemple : `https://africainkyokushin.vercel.app/scan/KYK-001`

L'URL est reconstruite côté backend depuis `member_id` via la fonction `buildScanUrl()` dans `backend/src/services/qr.service.ts` :
```typescript
return `${env.PUBLIC_BASE_URL.replace(/\/$/, '')}/scan/${encodeURIComponent(registrationId)}`;
```

### Procédure de régénération des QR codes (admin)

1. Se connecter en admin sur `https://africainkyokushin.vercel.app`
2. Aller sur la page `/admin/qr-codes`
3. Pour chaque membre (ou en batch) :
   - Cliquer **Révoquer le QR** → pose `qr_token_revoked_at = now()`, supprime le PNG du Storage
   - Cliquer **Réactiver le QR** → remet `qr_token_revoked_at = NULL` et régénère le PNG (URL identique, octets identiques)
4. Télécharger les PNG (1 par membre, ou ZIP pour tous les membres) depuis `/admin/qr-codes`
5. Imprimer les cartes avec l'URL `https://africainkyokushin.vercel.app/scan/KYK-XXX`

**Avertissement** : tout changement de `PUBLIC_BASE_URL` invalide les QR déjà imprimés → il faut les régénérer avec la nouvelle URL.

---

## 9. Fiche publique

### Route publique

```
GET /scan/{registration_id}
```

Accessible **sans authentification** depuis n'importe quel navigateur ou lecteur de code QR.

### Contenu attendu de la fiche membre

- Nom, prénom, ID (`member_id`), pays (avec drapeau/ISO2), rôle
- Statuts des 5 types de paiement (payé / partiel / non payé / N/A)
- Repas du jour (3 lignes : distribué / non distribué)
- Hébergement (bloc + chambre, ou "Aucune chambre")

### Tester les cas d'erreur

| URL | Résultat attendu |
|---|---|
| `https://africainkyokushin.vercel.app/scan/INVALID` | "QR code invalide ou révoqué." |
| `https://africainkyokushin.vercel.app/scan/!!invalid!!` | "Identifiant invalide." |

### Tester le rate-limit

- Faire 25 requêtes rapides sur `/scan/KYK-001` → **429** sur les dernières requêtes
- Limite : **20 req/min/IP** **et** **60 req/min/registration_id**

---

## 10. Impression des cartes

### Depuis l'admin Vercel

1. Se connecter en admin sur `https://africainkyokushin.vercel.app`
2. Aller sur `/admin/qr-codes`
3. Télécharger les PNG (1 par membre, ou ZIP pour tous)
4. Imprimer les cartes avec l'URL visible : `https://africainkyokushin.vercel.app/scan/KYK-XXX`

### Recommandations

- Tester un QRcode avant impression en masse : ouvrir l'URL sur un téléphone pour vérifier l'affichage
- Le QRcode contient uniquement l'identifiant `registration_id` (ex. `KYO-001`) : aucune donnée sensible n'est stockée dans le code
- En cas de changement de `PUBLIC_BASE_URL`, tous les QR doivent être régénérés (révoquer + réactiver)

---

## 7. Endpoints

### Auth

| Méthode | Route | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/login` | non | `{email,password}` → `{access_token,refresh_token,expires_at,user}`. Codes : `invalid_credentials` (401), `account_disabled` (401 + signOut), `no_role_assigned` (403 + signOut). Audit `auth_login`. |
| POST | `/api/auth/logout` | JWT | Invalide la session (scope global), 204. Audit `auth_logout`. |
| GET | `/api/me` | JWT | `{user:{id,email,display_name,roles,is_active}}`. |

### Admin (rôle `admin`)

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/admin/users?page=1&per_page=20&search=` | Utilisateurs paginés : `id, email, display_name, is_active, roles[], created_at, last_sign_in_at`. Aucun hash ni token. |
| POST | `/api/admin/users` | `{email,password(≥8),display_name,roles[]}` → création Auth + profil + rôles, rollback manuel si échec. Audit `admin_user_created`. |
| PATCH | `/api/admin/users/:id/roles` | `{roles[]}` remplace les rôles. Refus de retirer le dernier admin actif (`last_admin`). Audit `admin_user_roles_updated`. |
| PATCH | `/api/admin/users/:id/status` | `{is_active}` ; déactivation ⇒ déconnexion globale best-effort + contrôle DB sur chaque requête. Audit `admin_user_status_changed`. |
| GET | `/api/admin/roles` | Liste des valeurs `app_role`. |

### QR codes (rôles `admin` ou `member_manager`)

| Méthode | Route | Description |
|---|---|---|
| POST | `/api/qr/generate` | `{member_ids: uuid[], unrevoke?: boolean}` (1..N, sans doublon). URL déterministe `/scan/{member_id}` ; 1 membre ⇒ `image/png` `attachment; filename="{member_id}.png"` ; N ⇒ ZIP streamé `qr-codes-YYYYMMDD-HHmm.zip`. 409 `qr_revoked` si révoqué sans `unrevoke:true`. Audit `qr_batch_generated`. |
| POST | `/api/qr/revoke` | `{member_ids: uuid[]}` → `{revoked:n}`. Pose `qr_token_revoked_at`, supprime le PNG. Audit `qr_revoked` + `qr_batch_revoked`. |
| POST | `/api/qr/reactivate` | `{member_ids: uuid[]}` → `{reactivated:n}`. Remet `qr_token_revoked_at` à NULL et régénère le PNG (upsert, octets identiques). Audit `qr_reactivated`. |
| GET | `/api/qr/members?country_id=&role=&search=` | Liste de sélection : `id, member_id, first_name, last_name, country, role, has_active_qr, qr_revoked_at`, plus la liste des pays. Aucun token ni hash. |

### Membres (lecture : tout rôle authentifié ; écriture/import : `admin` ou `member_manager`)

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/members?country_id=&role=&search=&page=1&page_size=50&ids=&unassigned=true` | `{data,total,page,page_size}`. `search` = recherche insensible à la casse/aux accents sur ID, prénom, nom et concat `prénom nom`. `ids` = UUID séparés par des virgules (max 2000). `unassigned=true` ⇒ seulement les membres sans affectation active. `page_size` max 200. Aucun token/hash. |
| POST | `/api/members` | `{member_id,first_name,last_name,country_id,role}` → `{member,qr_ready,warning?}`. 409 `member_id_exists`, 400 `country_not_found`. Le QR est généré juste après l'insertion ; un échec Storage conserve le membre avec `qr_ready:false`. Audit `member_created`. |
| GET | `/api/members/:id?by=member_id` | UUID par défaut ; `by=member_id` accepte le code fonctionnel. Retour `{member,history:{payments_count,has_room,has_any_meal}}`. 404 si introuvable. |
| PUT | `/api/members/:id` | `{first_name?,last_name?,country_id?,role?}` (pas de `member_id`, champ interdit). Audit `member_updated` avec `changes`. |
| DELETE | `/api/members/:id` | 405 `delete_not_supported` : un membre ne se supprime pas (références hébergement, repas, paiements, reçus). |
| POST | `/api/members/:id/revoke-qr` | Révocation ciblée (même moteur que `/api/qr/revoke`). Audit `qr_revoked`. |
| GET | `/api/members/:id/public-url` | **admin/member_manager uniquement** → `{public_url, active}`. URL déterministe reconstruite depuis `member_id` ; aucun secret. `active:false` si le QR est révoqué. |
| GET | `/api/members/countries` ou `/api/countries` | `{data:[{id,name,iso2}]}`. |
| POST | `/api/members/import/preview` | Multipart `file` (.xlsx, 5 Mo, 2000 lignes max) → rapport + `preview_token` HMAC valide 15 min. Aucune écriture. |
| POST | `/api/members/import/confirm` | Multipart `file` + `preview_token` → `{imported,skipped_errors,skipped_duplicates,qr_ready,qr_failed,inserted_ids}`. Insertion en une transaction ; QR en best-effort. Audit `members_imported`. |
| GET | `/api/members/import/template` | Modèle `.xlsx` (format A + exemple + onglet `Instructions`). |

`MemberDTO` contient `has_active_qr` (= `qr_token_revoked_at === null`), `qr_revoked_at` et `has_active_room` (badges), jamais `qr_token_hash`. Le champ `category` n'existe pas et n'est pas exposé (voir § Import).

### Import Excel

1. Télécharger le modèle : `GET /api/members/import/template` (ou bouton « Télécharger le modèle »).
2. **Format A recommandé** : colonnes `ID`, `Prénom`, `Nom`, `Pays`, `Rôle` (en-têtes insensibles à la casse et aux accents).
3. **Format B rétrocompatible** : `ID`, `Nom complet`, `Pays`, `Rôle`. Le texte complet est stocké dans `first_name` et `last_name = "-"` ; un avertissement apparaît dans le rapport.
4. `Pays` = code ISO2 (`DZ`) **ou** nom exact (`Algérie`), insensible à la casse/aux accents. `Rôle` = une valeur de `member_role` (`athlete`, `coach`, `referee`, `organizer`, `vip`, `doctor`, `companion`), insensible à la casse/aux accents.
5. La colonne `Catégorie`, si elle est présente, est **ignorée** : le schéma `members` fourni n'a pas de colonne `category`, et aucune migration 002 n'est ajoutée. Aucune catégorie n'apparaît dans l'UI. Evolution possible ultérieurement.
6. Le preview signale erreurs par ligne, doublons internes et doublons déjà en base, sans rien insérer. Le confirm exige **le même fichier** (hash HMAC) dans les 15 minutes.
7. Limites : `.xlsx` uniquement (signature `PK` vérifiée), 5 Mo, 2000 lignes, garde-fou de parsing 15 s. Les erreurs `file_too_large`, `too_many_rows`, `invalid_file_type`, `expired`, `hash_mismatch` sont documentées ici.

### Hébergement (lecture : tout utilisateur authentifié ; écritures : `admin` ou `accommodation_manager` ; suppressions : `admin`)

Aucune route publique. Les suppressions physique de blocs/chambres sont strictement encadrées ; **aucune affectation n'est jamais supprimée**.

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/accommodation/blocks` | `{data:[{id,name,description,rooms_count,total_capacity,occupied_beds,free_beds,created_at}]}`, trié par nom. |
| POST | `/api/accommodation/blocks` | `{name,description?}` → `{block}`. 409 `block_exists`. Audit `accommodation_block_created`. |
| PUT | `/api/accommodation/blocks/:id` | `{name?,description?}` → `{block}`. Renommage unique, 409 `block_exists`. Audit `accommodation_block_updated`. |
| DELETE | `/api/accommodation/blocks/:id` | 409 `block_has_rooms` si le bloc contient au moins une chambre, sinon suppression physique. Audit `accommodation_block_deleted`. |
| GET | `/api/accommodation/rooms?block_id=&search=&has_free_beds=&include=residents` | `{data:[RoomDTO]}`. Tri par bloc puis numéro. `residents` absent par défaut. `RoomDTO` contient `occupied`, `free`, `is_full`, `has_assignments`. |
| POST | `/api/accommodation/rooms` | `{block_id,room_number,capacity}` (1..20) → `{room}`. 409 `room_exists`. Audit `accommodation_room_created`. |
| PUT | `/api/accommodation/rooms/:id` | `{room_number?,capacity?}` → `{room}`. 409 `capacity_below_occupancy` + `occupied` si la nouvelle capacité est inférieure aux résidents actifs. Audit `accommodation_room_updated`. |
| DELETE | `/api/accommodation/rooms/:id` | 409 `room_has_assignments` dès qu'il existe une affectation (même annulée). Audit `accommodation_room_deleted`. |
| POST | `/api/accommodation/assign` | `{member_id,room_id,replace?,notes?}` → `{assignment,replaced_previous}`. Toutes les vérifications dans **une transaction `pg`**. Audit `room_assigned` avec `replaced`. |
| POST | `/api/accommodation/assignments/:id/cancel` | `{reason?}` → `{assignment}`. Passage `status='cancelled'`, `cancelled_at`, `cancelled_by`, `notes` complétées. 409 `assignment_not_active`. Audit `room_assignment_cancelled`. |
| GET | `/api/accommodation/member/:memberId?by=member_id` | UUID interne par défaut, `by=member_id` pour `KYO-XXX`. Retour `{member,current,history}` avec historique antéchronologique. 404 `member_not_found`. |
| GET | `/api/accommodation/room?block_id=&room_number=&include_history=true` | Retour `{room,residents,history?}`. 400 si paramètre manquant, 404 si bloc/chambre introuvable. |
| GET | `/api/accommodation/occupancy?block_id=` | `{total_blocks,total_rooms,total_capacity,total_occupied,total_free,by_block[],unassigned_members_count}`. `fill_rate` est un ratio 0..1. |
| GET | `/api/accommodation/export/rooms?block_id=` | Fichier `.xlsx` (`etat-hebergement-AAAA-MM-JJ.xlsx`), feuille « Chambres » : Bloc, N° Chambre, Capacité, Occupés, Libres, Résidents (`Nom Prénom (ID)` séparés par `;`). |

Codes 409 notables de `POST /assign` :

- `member_already_assigned` + `current_room` : le membre a déjà une affectation active ; `replace=true` est obligatoire pour l'écraser. L'ancienne passe `cancelled` avec `cancelled_by` et `cancelled_at`, sans suppression.
- `room_capacity_exceeded` + `capacity`, `occupied` : la chambre cible est pleine après annulation éventuelle.

Règles métier garanties :

- Un membre = **une seule affectation active** (index partiel DB `one_active_room_per_member`, non contourné).
- Remplacement explicite obligatoire : aucun écrasement silencieux.
- Capacité vérifiée **dans la transaction** : `SELECT ... FOR UPDATE` sur la ligne `rooms`, sur l'affectation active du membre et sur les lignes actives de la chambre cible. La lecture bloquante de `occupied` est faite après l'annulation éventuelle, avant l'`INSERT`.
- `pg` est utilisé **exclusivement** ici (hors import Phase 2 et paiements Phase 5) avec des requêtes paramétrées `$1, $2, …` ; `withTransaction(fn)` est dans `services/db.ts`.
- Aucun `DELETE` sur `room_assignments`; l'historique conserve `cancelled_at`/`cancelled_by`/`notes`.

### Restauration (lecture : tout utilisateur authentifié ; écriture : `admin` ou `catering_manager`)

Aucune route publique. Le frontend filtre l'accès aux pages selon les rôles (`/catering/scan` : `admin|catering_manager` ; `/catering/reports` : `admin|catering_manager|finance_manager`).

| Méthode | Route | Description |
|---|---|---|
| POST | `/api/catering/validate` | `{member_id \| member_code, meal_date, meal, notes?}` — **exactement** l'un des deux identifiants. `member_id` = UUID interne (`members.id`), `member_code` = code fonctionnel `KYO-XXX` (`members.member_id`, résolu serveur). `meal` = `breakfast\|lunch\|dinner`. 201 `{status:'validated',distribution,member}` ; 409 `{status:'already_served',validated_at,member,validated_by_name}` ; 404 `member_not_found` ; 400 `date_out_of_range` (hors J-7..J+7). Audit `meal_validated` (avec `inserted: true|false`) + `catering_validate_off_date` si la date ≠ aujourd'hui `Africa/Algiers`. |
| GET | `/api/catering/status` | `?member_id=` ou `?member_code=` + `meal_date` + `meal` (obligatoires). Renvoie `{member,meal_date,meal,status:'not_distributed'\|'distributed',validated_at?,validated_by_name?}`. **Preview UX uniquement** : aucune écriture, aucun audit ; le `POST /validate` reste l'autorité finale. |
| GET | `/api/catering/reports` | `?date=AAAA-MM-JJ` (obligatoire), `?meal=`, `?role=`, `?page=1&page_size=50`. `{date,totals:{breakfast,lunch,dinner},distributions?,not_distributed?,pagination?}`. Chaque total = `{distributed,remaining,total_expected}`. `total_expected` = **tous les membres** (ou seulement ceux dont `role` = filtre). `remaining = total_expected - distributed` (peut être négatif). Les listes ne sont présentes que si `meal` est fourni : `distributions` triées par `validated_at desc`, `not_distributed` par `last_name, first_name`. |
| GET | `/api/catering/history` | `?member_id=` ou `?member_code=` + `from_date?&to_date?` (défaut J-7 à J en `Africa/Algiers`, 60 jours max). `{member,from_date,to_date,distributions[]}` antéchronologique, avec `validated_by_name` et `notes`. |
| GET | `/api/catering/export` | `?date=` + `?meal=` (obligatoires) → `.xlsx` `repas-{meal}-{date}.xlsx`. Feuille « Distribués » : ID, Prénom, Nom, Pays, Rôle, Heure, Validé par ; feuille « Non distribués » : ID, Prénom, Nom, Pays, Rôle. Heure convertie en `Africa/Algiers`. |

Règles métier garanties :

- **Unicité** : `UNIQUE (member_id, meal_date, meal)` dans `public.meal_distributions` (schéma initial, non modifié). La RPC `validate_meal` fait un `INSERT ... ON CONFLICT (member_id, meal_date, meal) DO NOTHING RETURNING` en une seule requête : deux postes simultanés ne peuvent pas distribuer le même repas. **Jamais de `SELECT` puis `INSERT`**, jamais de `pg` dans `catering.service.ts`.
- **Codes de réponse** : 201 pour le premier `inserted = true`, 409 `already_served` avec l'horodatage de la ligne existante (aucune réécriture), 404 si le membre n'existe pas, 400 pour un format de date invalide, une date hors J-7..J+7 ou un identifiant ambigu.
- **Audit** : `meal_validated` est écrit dans **tous** les cas (succès et doublon) avec `details = {member_id, member_code, meal, meal_date, inserted}`. Une validation pour une date différente d'`Africa/Algiers` aujourd'hui est autorisée (rattrapage) mais ajoute `catering_validate_off_date`.
- **Fuseau** : dates et heures calculées à `Africa/Algiers` côté frontend (`useAlgiersDate`, `Intl.DateTimeFormat('fr-CA', {timeZone:'Africa/Algiers'})`) **et** côté backend (`utils/time.ts`, fenêtre J-7..J+7 et audit). Aucun `new Date().toISOString().slice(0,10)` pour la date courante.
- **Pas d'annulation** : aucun `DELETE`, aucun endpoint de suppression ou d'annulation de repas. Pour corriger une erreur, l'agent ajoute une note sur un repas ultérieur ou signale le cas à l'admin, qui peut consulter l'historique et créer une ligne de compensation manuellement en base (hors périmètre). Une évolution future (Phase 9) pourra ajouter `POST /api/catering/void` avec un statut séparé.
- Les champs `member_id`/`member_code` des réponses sont explicites : `member_id` = UUID interne, `member_code` = code lisible `KYO-XXX`.

### Paiements (Phase 5 — lecture : `admin`/`cashier`/`finance_manager` ; `/types` : tout authentifié)

| Méthode | Route | Rôles | Description |
|---|---|---|---|
| GET | `/api/payments/types` | tout authentifié | 5 types actifs seedés (`kata`, `kumite`, `accommodation`, `technical_stage`, `referee_stage`). |
| GET | `/api/payments/rates` | admin, cashier, finance_manager | Tarifs filtrés par `payment_type_code`, `country_id`, `member_role`, `active`. |
| POST | `/api/payments/rates` | admin, finance_manager | Crée un tarif ; 409 `rate_overlap` si un tarif actif couvre déjà la même période pour le même triplet type/pays/rôle. Audit `payment_rate_created`. |
| PUT | `/api/payments/rates/:id` | admin, finance_manager | Modifie montant, devise, validité, `active` ; revérifie les chevauchements hors soi-même. Audit `payment_rate_updated`. |
| DELETE | `/api/payments/rates/:id` | admin, finance_manager | **Désactivation logique** (`active=false`), jamais de `DELETE` physique. Audit `payment_rate_deactivated`. |
| POST | `/api/payments/individual` | admin, cashier, finance_manager | Paiement d’un membre (`member_id` UUID **ou** `member_code` `KYO-XXX`), montant libre `0 < amount ≤ 100 000 000`. Audit `payment_individual_created`. |
| POST | `/api/payments/collective` | admin, cashier, finance_manager | Paiement de 1..500 membres d’un même pays, `price_per_person ≤ 10 000 000`, total recalculé côté serveur. Crée **une allocation par membre éligible**, met à jour le statut, écrit un audit `payment_collective_member_allocated` par participant et renvoie `per_member_status[]` (`previous_status` / `new_status`). Audit global `payment_collective_created`. |
| GET | `/api/payments/member/:memberId` | admin, cashier, finance_manager | Historique d’un membre (`?by=member_id` pour un code `KYO-XXX`), synthèse par type, transactions triées `created_at DESC`, pagination 50 par défaut / 200 max. |
| GET | `/api/payments/transactions/:id` | admin, cashier, finance_manager | Détail d’une transaction + allocations + indicateur `has_issued_receipts`. |
| POST | `/api/payments/transactions/:id/cancel` **ou** `/api/payments/:id/cancel` (alias A.7) | admin, finance_manager | Annulation avec motif ≥ 10 caractères. Audit `payment_cancelled`. |
| GET | `/api/payments/status` | admin, cashier, finance_manager, **member_manager** (lecture seule) | Phase 7 : `data[]`, `total`, `page`, `page_size`, une ligne par membre avec `by_type[]`, `total_paid`, `total_expected`, `global_status` ; `?summary=1` ajoute les KPI du jour. Une seule requête batch via `computeStatusMatrix`, jamais de N+1. |

#### Scan QR dans les modules Hébergement, Restauration et Paiements

Le composant partagé `frontend/src/components/scanner/QrMemberInput.tsx` ajoute un scan **client uniquement** à côté de la saisie manuelle. Aucun QR n’est stocké, aucune URL de scan n’est envoyée au backend : seul le `registration_id` (`KYO-XXX`) extrait de `/scan/:registration_id` est utilisé. Le contenu d’un QR invalide affiche « QR code invalide, réessayez. » et la caméra est arrêtée après un scan réussi.

| Page | Comportement |
|---|---|
| Hébergement → Affecter une chambre (`/accommodation/assign`) | Scan ou saisie exacte charge la fiche complète (nom, pays, rôle) puis l’affectation active. Le `POST /assign` continue d’utiliser l’UUID interne. `Ctrl+K` / `Cmd+K` ouvre la caméra. |
| Restauration → Validation des repas (`/catering/scan`) | Le scan déclenche **immédiatement** `POST /catering/validate` avec `{member_code, meal_date, meal}`. Aucune confirmation supplémentaire ; couleurs, compteur, historique, auto-clear et bip sont conservés. |
| Paiements → Individuel (`/payments/individual`) | Le scan charge le membre puis son statut/montant attendu pour le type sélectionné. Le reste du formulaire est inchangé. |
| Paiements → Collectif (`/payments/collective`) | Bloc « Ajouter un participant par scan ou saisie » : pays vérifié, doublons refusés, membres déjà payés ajoutés avec badge « Déjà payé » et bouton de retrait. Le tableau manuel reste disponible. Le total affiché reste `N × prix` mais le serveur recalcule et exclut les payés par défaut. |

Raccourcis globaux : `Ctrl+K` / `Cmd+K` ou `Ctrl+Shift+S` / `Cmd+Shift+S` ouvrent le scanner, `Échap` le ferme. Sur mobile, le scanner s’affiche en plein écran avec boutons « Fermer »/« Annuler » et une entrée de secours « Choisir une image du QR code ».

**Procédure de test manuel du scan :**

1. Se connecter avec un rôle autorisé sur la page concernée.
2. Cliquer sur **📷 Scanner** (ou utiliser le raccourci) : autoriser la caméra.
3. Scanner le QR d’un membre ; vérifier que la caméra s’arrête et que l’action attendue se déclenche (fiche chargée, repas validé, statut affiché, participant ajouté).
4. Tester la saisie manuelle du même ID : le comportement doit être identique.
5. Tester un QR invalide (URL sans `/scan/`) : message « QR code invalide, réessayez. » sans blocage de la page.
6. Tester « Choisir une image du QR code » si la caméra est refusée ou indisponible.
7. En collectif, scanner un membre d’un autre pays puis un doublon : les deux ajouts doivent être refusés avec un message explicite.

**Résolution du tarif attendu** — `backend/src/modules/payments/payment-status.service.ts` est l’unique point de calcul. Ordre de priorité, tarif **actif** et valide à la date du jour (`Africa/Algiers`) :

1. `(country_id = pays du membre, member_role = rôle du membre)` ;
2. `(country_id = pays du membre, member_role IS NULL)` ;
3. `(country_id IS NULL, member_role = rôle du membre)` ;
4. `(country_id IS NULL, member_role IS NULL)` — tarif par défaut ;
5. sinon `{ amount: 0, rate_id: null }`.

Exemple concret : tarifs Kata `/ DZ / athlete = 5 000`, `/ tous pays / athlete = 6 000`, `/ défaut = 8 000` ⇒ un athlète algérien paie 5 000, un athlète marocain 6 000, un coach algérien 8 000. Toute évolution des tarifs se répercute immédiatement sur les statuts : aucun flag « payé » n’est stocké en base.

**Statuts** (calculés à la volée, jamais dupliqués ailleurs — la fiche publique utilise le même service) :

| Statut | Règle |
|---|---|
| `not_applicable` | `amount_expected = 0` et `amount_paid = 0` (aucun tarif ne peut être exigé). |
| `paid` | `amount_expected > 0` et `amount_paid ≥ amount_expected`. |
| `partial` | `0 < amount_paid < amount_expected`. |
| `none` | `amount_paid = 0` et `amount_expected > 0`. |

#### Phase 7 — `GET /api/payments/status` (UI « État des paiements »)

Aucune nouvelle route backend n'a été créée : l'endpoint Phase 5 est consommé tel quel et étendu des champs dérivés. Le frontend **ne recalcule aucun statut** : il affiche `by_type[]`, `total_paid`, `total_expected` et `global_status` tels que renvoyés par `payment-status.service.ts` (source de vérité unique).

**Filtres query** (tous optionnels) :

| Paramètre | Type | Définition |
|---|---|---|
| `country_id` | entier positif | Filtre sur le pays du membre. |
| `role` | `member_role` | Filtre sur le rôle du membre (`athlete`, `coach`, `referee`, `organizer`, `vip`, `doctor`, `companion`). |
| `search` | texte (≤ 100) | `ILIKE` sur `member_id`, `first_name`, `last_name`. |
| `status_filter` | `all\|none\|partial\|paid` | `all` = tous ; `none` = `global_status='none'` (aucun type payé) ; `partial` = au moins un type `partial` **et aucun** type `none` parmi les types applicables ; `paid` = tous les types applicables `paid`. Défaut `all`. |
| `payment_type_codes` | CSV (ex. `kata,kumite`) | Restreint le calcul et les colonnes `by_type[]` aux types demandés ; défaut = les 5 types. |
| `page`, `page_size` | entiers | Défaut `page=1`, `page_size=50`, maximum 200. |
| `summary` | booléen | Ajoute `{date, count, total_amount}` du jour (`Africa/Algiers`). |

**Ligne de réponse** :

```json
{
  "member_id": "<uuid>",
  "member_code": "KYO-XXX",
  "first_name": "…", "last_name": "…",
  "country": { "name": "Algérie", "iso2": "DZ" },
  "role": "athlete",
  "by_type": [
    { "payment_type": "kata", "amount_paid": 3000, "amount_expected": 5000,
      "status": "partial", "currency": "DZD" }
  ],
  "total_paid": 3000,
  "total_expected": 5000,
  "global_status": "partial"
}
```

**`global_status`** (dérivé des montants des types applicables, jamais stocké) :

| Valeur | Règle | Affichage |
|---|---|---|
| `none` | `total_paid = 0` et `total_expected > 0` | « Aucun paiement » — badge rouge, ligne rouge pâle `#fee2e2` |
| `partial` | `0 < total_paid < total_expected` | « Incomplet » — badge orange |
| `paid` | `total_paid >= total_expected > 0` | « Complet » — badge vert |
| `not_applicable_all` | tous les `amount_expected = 0` (ex. VIP sans tarif) | « N/A » — badge gris neutre, **jamais rouge** |

`total_paid` et `total_expected` sont la somme des montants des types applicables (`status !== 'not_applicable'`). Quand `total_expected = 0`, l'UI affiche « — » au lieu d'un montant.

**Couleurs imposées** (la couleur n'est jamais le seul porteur d'information : chaque pastille est accompagnée de son nom dans la légende, chaque badge de son libellé textuel) :

| Type | Couleur imposée | Badge `paid` | Badge `partial` | Libellés |
|---|---|---|---|---|
| Kata (`kata`) | vert `#16a34a` | vert, texte blanc | fond vert 60 %, texte `#14532d` | Payé / Partiel / — / N/A |
| Kumite (`kumite`) | bleu `#2563eb` | bleu, texte blanc | fond bleu 60 %, texte `#1e3a8a` | Payé / Partiel / — / N/A |
| Hébergement (`accommodation`) | jaune `#eab308` | jaune, texte foncé `#713f12` | fond jaune 60 %, texte `#713f12` | Payé / Partiel / — / N/A |
| Stage technique (`technical_stage`) | marron `#92400e` | marron, texte blanc | fond marron 60 %, texte `#78350f` | Payé / Partiel / — / N/A |
| Stage arbitre (`referee_stage`) | orange `#f97316` | orange foncé `#c2410c`, texte blanc | fond orange 60 %, texte `#7c2d12` | Payé / Partiel / — / N/A |
| Aucun paiement (statut global) | rouge `#dc2626` | — | — | Aucun paiement |

Le jaune utilise un texte foncé et l'orange un orange foncé pour garantir un contraste > 4,5:1 avec le texte. Les libellés par type sont `paid` → « Payé », `partial` → « Partiel », `none` → « — », `not_applicable` → « N/A » ; chaque badge porte un `aria-label` explicite (ex. `aria-label="Kumite : Payé"`, `role="status"`). La légende est toujours visible au-dessus du tableau, y compris pendant le scroll, et reste imprimée en A4 paysage avec des en-têtes répétés sur chaque page.

**Filtres d'URL synchronisés (deep linking)** : `/payment-status?country=dz&role=athlete&status=partial&type=kata&search=K001&page=2&page_size=50`. Le paramètre `country` accepte le code ISO2 (minuscule ou majuscule) ou l'identifiant numérique ; `type` accepte un code ou une liste CSV ; `status` correspond à `status_filter`. La pagination conserve tous les filtres. Depuis une fiche membre, le lien « Voir Payment Status » pré-remplit `?search=<code membre>` ; depuis `/payments`, le lien « État global » ouvre la page.

**Modale détail membre** : au clic sur « Détail », onglets « Paiements » (5 cartes avec statut, montants payés/attendus et barre de progression, lien `/payments/member/:id`), « Repas du jour » (`GET /api/catering/history` pour la date courante en `Africa/Algiers`) et « Hébergement » (`GET /api/accommodation/member/:id`). Dialog accessible : `role="dialog"`, `aria-modal`, focus initial, focus trap, fermeture par `Échap`, restauration du focus et verrouillage du scroll.

**Phase 8** : le bouton d'export désactivé de la Phase 7 a été remplacé par un lien vers `/reports` (visible pour `admin`, `finance_manager` et `cashier`). Le rapport financier consomme la même source de vérité (`payment-status.service.ts`) ; aucun statut ni montant n'est recalculé dans le frontend.

**`already_paid` et override** : un paiement individuel sur un membre déjà `paid` renvoie `409 already_paid` avec `current: {amount_paid, amount_expected}` et un `hint`. `override_already_paid=true` est réservé à `admin` (`403 override_forbidden` sinon), déclenche un avertissement dans la réponse et est tracé dans l’audit. Deux caissiers peuvent enregistrer simultanément le même paiement : les deux réussissent (règle métier, pas contrainte d’intégrité) et l’erreur reste annulable.

**Collectif** : le frontend envoie `member_ids` et `price_per_person`, **jamais de total**. Le backend recalcule `total_amount = price_per_person × nombre de membres éligibles` et insère une allocation par membre. Les membres déjà `paid` sont exclus par défaut (`exclude_already_paid=true`) et listés dans `excluded`. Avec `false`, un admin peut inclure des membres déjà payés uniquement avec `override_confirmed=true` et des `notes` non vides ; sinon `409 members_already_paid`. Codes métier : `duplicate_member_ids`, `missing_members`, `wrong_country`, `no_eligible_members`. Les membres sont verrouillés en `SELECT … FOR SHARE` pendant la validation ; il n’y a **pas de verrou métier empêchant un double paiement concurrent** (financièrement correct et annulable). `UNIQUE(transaction_id, member_id)` interdit seulement les doublons dans une même transaction.

**Annulation sans suppression** : `status='cancelled'`, `cancelled_at`, `cancelled_by`, `cancellation_reason` sont mis à jour ; `payment_allocations` reste intact pour l’historique, mais les transactions annulées sont exclues de `member_payment_totals` (vue `status='validated'`), du statut, des KPI et des rapports. Une transaction déjà annulée renvoie `409 already_cancelled`. Si des `receipts.status='issued'` sont liés, l’annulation est bloquée (`409 has_issued_receipts`, avec la liste des reçus et l’invitation à les annuler d’abord) — la règle devient pleinement active en Phase 6.

**Atomicité** : `POST /individual`, `POST /collective` et `POST /transactions/:id/cancel` passent tous par `withTransaction(client => …)` (`backend/src/services/db.ts`, `pg`) : `BEGIN`, écritures atomiques, `COMMIT`, `ROLLBACK` sur erreur. Aucune autre écriture de ce module n’utilise `pg` ; les lectures (y compris la résolution de statut) sont hors transaction. Le client Supabase JS reste utilisé pour les tarifs et les audits (une seule table à la fois).

**Frontend** : `/payments`, `/payments/individual`, `/payments/collective`, `/payments/member/:id` (et `/payments/member`), `/payments/rates`, `/payments/transactions/:id`. Depuis la Phase 6, le bouton « Générer les reçus » est actif et le lien « Voir les reçus émis » apparaît quand `has_issued_receipts=true`.

### Reçus (Phase 6 — lecture et écriture : `admin`/`cashier`/`finance_manager` ; annulation : `admin`/`finance_manager`)

| Méthode | Route | Rôles | Description |
|---|---|---|---|
| POST | `/api/receipts/generate` | admin, cashier, finance_manager | Reçu(s) individuel(s) multi-types : `member_id` **ou** `member_code`, `payment_type_codes` (1..5), `transaction_ids?`, `notes?`. Audit `receipt_issued` par reçu. |
| POST | `/api/receipts/generate-collective?reissue=true` | admin, cashier, finance_manager | `transaction_id`, `scope=global\|per_member\|both`. Audits `receipt_collective_issued`, `receipt_collective_member_issued`, ou `receipt_reissued` avec `reissue=true`. |
| GET | `/api/receipts` | admin, cashier, finance_manager | Historique paginé (tri `issued_at DESC`, `page_size` max 200) : `member_id`, `member_code`, `transaction_id`, `status`, `from_date`, `to_date`, `search`. |
| GET | `/api/receipts/:id` | admin, cashier, finance_manager | Détail complet + lignes de types, montants, reste dû, participants et `pdf_url` signé (1 h). |
| GET | `/api/receipts/:id/pdf` | admin, cashier, finance_manager | Reçu `issued` ⇒ `{url}` signée 1 h avec `Content-Disposition: attachment` ; fichier absent ⇒ régénération + audit `receipt_pdf_regenerated`. Reçu `cancelled` ⇒ PDF régénéré à la volée avec filigrane `ANNULÉ` (fichier stocké intact). |
| POST | `/api/receipts/:id/cancel` | admin, finance_manager | `reason` ≥ 10 caractères ⇒ `status='cancelled'` + traçabilité, **jamais de DELETE**, PDF conservé. Audit `receipt_cancelled`. |
| POST | `/api/receipts/download` | admin, cashier, finance_manager | `receipt_ids[]` (1..200) ⇒ PDF (1 reçu) ou ZIP (N reçus). Régénère les PDF absents (audit). |

**Règle métier** : aucun reçu n'est généré pour une prestation non réellement payée. Le statut de chaque type (`none`/`partial`/`paid`/`not_applicable`) vient exclusivement de `payment-status.service.ts`. `none` et `not_applicable` sont exclus (avec motif et message lisible) ; `partial` est inclus avec le montant payé **et** le reste dû. Si tout est exclu ⇒ **400 `no_payable_types`** avec `excluded` et `messages` (ex. « Le paiement de la participation kumite n'a pas encore été effectué. »). Codes métier : `member_not_found`, `invalid_transaction_ids`, `not_collective`, `cancelled`, `receipt_already_issued`, `already_cancelled`.

**Compromis « un reçu = une transaction »** : `receipts.transaction_id` est `NOT NULL` et une transaction ne porte qu'un seul `payment_type_id`. Un reçu ne peut donc pas référencer plusieurs transactions. Quand un même appel couvre plusieurs transactions, le backend crée **un reçu par transaction** et les regroupe dans la réponse ; le « reçu total » du cahier des charges est assuré par la vue groupée frontend et le PDF multi-pages (`generateCombinedPdfBuffer`). Modifier le schéma pour `transaction_ids[]` est hors périmètre.

**Collectif** : `global` crée un reçu `member_id=NULL` avec la liste des participants et le total ; `per_member` crée un reçu par allocation (`amount = allocation.amount`) ; `both` combine les deux. Une transaction collective déjà pourvue de reçus `issued` renvoie **409 `receipt_already_issued`** avec la liste. `?reissue=true` crée des doublons contrôlés (anciens reçus intacts) et journalise `receipt_reissued`.

**Annulation** : annuler un reçu **n'annule pas la transaction**, qui reste `validated`. Réciproquement, `POST /api/payments/transactions/:id/cancel` refuse l'annulation tant qu'un reçu `issued` est lié (**409 `has_issued_receipts`**). Il faut annuler les reçus avant la transaction. Aucun fichier n'est supprimé du Storage.

**PDF et Storage** : `pdfkit`, Helvetica, FR uniquement, devise DZD, en-tête compétition, lignes de types, total, reste dû, référence transaction, mode, méthode et encaissé par. Bucket privé `receipts`, chemin `receipts/{receipt_number}.pdf`, **URL signée 1 h** générée via `createSignedUrl(..., 3600)` (aucune policy publique, aucun token dans l'audit). En cas d'échec d'upload, l'INSERT n'est pas rollbacké : la réponse contient `pdf_ready: false` + `warnings`, et `GET /:id/pdf` répare. Aucune purge automatique.

**Audits** : `receipt_issued`, `receipt_collective_issued`, `receipt_collective_member_issued`, `receipt_reissued`, `receipt_pdf_regenerated`, `receipt_cancelled`. Seuls des identifiants et montants sont journalisés, jamais le contenu du PDF.

### Rapports financiers (Phase 8 — lecture : `admin`/`finance_manager`/`cashier` ; export : `admin`/`finance_manager`)

| Méthode | Route | Rôles | Description |
|---|---|---|---|
| GET | `/api/reports/financial` | admin, finance_manager, cashier | Rapport agrégé : `filters`, `summary`, `by_country[]` (avec `by_type[]`), `by_type[]`, et `details[]` si `include_details=true`. Audit `report_financial_generated`. |
| GET | `/api/reports/financial/export?format=xlsx\|pdf` | admin, finance_manager | Export en mémoire avec **exactement les mêmes filtres, montants et arrondis** que le rapport affiché. Audit `report_financial_exported`. |

**Filtres query** (identiques pour les deux routes) :

| Paramètre | Type | Définition |
|---|---|---|
| `payment_type_codes` | CSV des 5 codes | Défaut = tous les types actifs. |
| `country_ids` | CSV d'identifiants | Défaut = tous les pays. |
| `member_role` | `member_role` | Optionnel. |
| `from_date`, `to_date` | `AAAA-MM-JJ` | Filtre sur `(created_at AT TIME ZONE 'Africa/Algiers')::date`, bornes inclusives. |
| `include_zero` | booléen | Défaut `false` : exclut les pays avec `participants_count=0` et les types avec `members_count=0`. |
| `include_details` | booléen | Défaut `false` : ajoute `details[]` au rapport et la feuille/page « Détail par membre » à l'export. |
| `format` | `xlsx\|pdf` | Obligatoire sur `/export` uniquement. |

**Logique de calcul (lecture seule)** :

- Un couple membre × type est « concerné » si `amount_expected > 0` **ou** `amount_paid > 0` ; sinon il est ignoré (non applicable).
- `amount_expected` est résolu par `resolveExpectedAmountMatrix()` de `payment-status.service.ts` — la même source que `resolveExpectedAmount()` — à `to_date` si fournie, sinon à la date courante `Africa/Algiers`. Aucune règle tarifaire n'est réimplémentée dans `reports`.
- `amount_paid = SUM(payment_allocations.amount)` via une jointure sur `payment_transactions` avec **`status='validated'` uniquement** ; les transactions `cancelled` sont toujours exclues.
- Le statut du couple est dérivé par `computeTypeStatus()` (partagé avec la Phase 7) et le statut global du membre par `computeGlobalStatus()`. Aucun statut précalculé ou mis en cache n'est lu.
- `remaining` d'une ligne = somme de `max(0, expected - paid)` par couple. `summary.total_remaining = total_expected - total_received` peut être **négatif** (trop-perçu).
- `payments_done + payments_partial + payments_none = participants_count` : `not_applicable_all` (montant payé sans tarif) est classé dans `payments_none`.
- Arrondi `numeric(12,2)` **unique**, appliqué seulement à la sortie ; devise `DZD`.

**Optimisation** : au plus 4 requêtes indépendantes du volume — pays, types, membres filtrés, allocations jointes aux transactions validées — plus la résolution groupée des tarifs (`resolveExpectedAmountMatrix`, 1 requête). Pas de N+1, aucune écriture SQL, aucun `withTransaction`. Objectif < 2 s pour 1 000 membres × 5 types × 30 pays.

**Résumé** : participants concernés, complets/partiels/sans paiement, total attendu, total reçu, reste net. **Par pays** : une ligne par pays avec répartition par type, participants, attendu/reçu/reste. **Par type** : une ligne par type avec membres concernés/payés/partiels/non payés, attendu/reçu/reste.

**Exports** :

- Excel (`exceljs`) : feuilles « Résumé » (filtres, synthèse, date `Africa/Algiers`, utilisateur), « Par pays » (sous-totaux + total général), « Par type » (total général) et « Détail par membre » si `include_details=true`. En-têtes gras sur fond gris clair, montants `#,##0.00 DZD` alignés à droite, total en gras avec bordure haute, en-têtes figés, auto-filtre et largeurs ajustées.
- PDF (`pdfkit`) : A4 paysage, page 1 en-tête compétition + filtres + synthèse, puis tableaux « Répartition par pays », « Répartition par type » et « Détail par membre », pieds « Page X / Y » et « Kyokushin Event Manager — Rapport financier ». Aucun stockage : le PDF est streamé depuis un Buffer.
- Noms de fichiers : `rapport-financier-{YYYYMMDD-HHmm}.xlsx` / `.pdf` (horodatage `Africa/Algiers`).

**Audits** : `report_financial_generated` (`{filters, participants_count, total_received}`) et `report_financial_exported` (`{format, filters, filename}`). Jamais de montant ligne par ligne.

**Frontend** : `/reports` avec menu « Rapports » pour les 3 rôles, filtres synchronisés (`?types=kata,kumite&countries=dz,ma&role=athlete&from=…&to=…`), génération uniquement au bouton « Générer le rapport », export désactivé tant que le rapport n'est pas généré, boutons d'export masqués pour `cashier`, impression A4 paysage via `window.print()`. Le PDF backend reste la version officielle.

### Module Comptabilité (Dashboard — Phase 9, lecture seule)

| Méthode | Route | Rôles | Description |
|---|---|---|---|
| GET | `/api/accounting/dashboard` | admin, finance_manager, cashier | Vue d'ensemble financière agrégée. Aucune écriture, aucun endpoint métier, aucune table ni migration. Audit `accounting_dashboard_viewed`. |

**Query** : `period=today|week|month|all` (défaut `all`), `from_date` et `to_date` (`AAAA-MM-JJ`, bornes inclusives à `Africa/Algiers`). `from_date`/`to_date` surchargent la période ; dès qu'un des deux est fourni, la période effective est `custom`. Les dates sont validées par Zod (`from_date <= to_date`).

**Réponse** : `period {from,to,label}`, `kpis`, `today`, `by_payment_type[]`, `by_country[]`, `recent_transactions[]` (10), `recent_cancellations[]` (5), `alerts[]`.

**KPI et calculs** :

- `total_received = SUM(payment_allocations.amount)` sur `payment_transactions.status='validated'` ; `total_cancelled = SUM(payment_transactions.total_amount)` sur les transactions `cancelled` (montant annulé, jamais encaissé).
- `transactions_validated` / `transactions_cancelled` et `receipts_issued` / `receipts_cancelled` sont comptés sur la même période ; `currency='DZD'`.
- `members_paid` / `members_partial` / `members_unpaid` utilisent **uniquement** `computeStatusMatrix`, `computePaymentTotals` et `computeGlobalStatus` de `payment-status.service.ts`. Le statut est **actuel**, non filtré par la période. Seuls les membres avec au moins un type applicable sont comptés ; `not_applicable_all` est classé dans `members_unpaid`.
- `by_payment_type` et `by_country` croisent les allocaions `validated` de la période avec les montants attendus issus de la matrice de statuts. `remaining = max(0, expected - received)`.
- `today` est calculé à `Africa/Algiers`, indépendamment de la période affichée.
- Lectures via `db.query` avec repli automatique sur l'API REST Supabase en cas d'erreur transport `DATABASE_URL` (même tolérance que `payment-status.service.ts`).

**Alertes** :

| Type | Règle | Sévérité | Drill-down |
|---|---|---|---|
| `many_cancellations_today` | Plus de 3 annulations aujourd'hui | warning | `/payments?status=cancelled` |
| `receipt_cancelled_today` | Au moins 1 reçu annulé aujourd'hui | info | `/receipts/list?status=cancelled` |
| `large_transaction` | Transaction > `ACCOUNTING_LARGE_TRANSACTION_THRESHOLD` DZD (défaut 500 000) | info | détail de la transaction |
| `surplus_payment` | Au moins un membre avec `total_paid > total_expected` | warning | `/payment-status?status=paid` |

Chaque alerte porte des `related_ids` pour le drill-down. Le caissier voit le dashboard et les montants, mais le motif d'annulation est tronqué à 50 caractères et aucun bouton d'export n'apparaît (les exports restent dans `/reports`).

**Cache** : `Map` mémoire, TTL 5 min, clé `(période effective, from_date, to_date)`. `invalidateAccountingCache()` est appelée **après le COMMIT** de chaque mutation de `payments.service.ts` (création individuelle/collective, annulation) et de `receipts.service.ts` (génération individuelle/collective, annulation). L'audit est émis à chaque consultation, y compris sur un cache hit, avec uniquement `{period, from_date, to_date}` — aucun montant ni contenu.

**Distinction avec `/reports`** : `/accounting` est une vue de pilotage (KPIs, alertes, transactions récentes, rafraîchissement automatique) qui ne crée rien ; `/reports` est l'analyse détaillée par pays et par type, avec filtres multi-critères et exports PDF/Excel officiels. Aucun export n'est généré depuis `/accounting`.

**Frontend** : `/accounting` protégé par `RoleGuard` sur les trois rôles financiers, onglets de période + intervalle personnalisé, KPI cards cliquables, bar charts CSS, alertes cliquables, tableaux récents, skeleton/error/empty states, bouton « Actualiser », debounce 300 ms, polling 60 s mis en pause lorsque l'onglet est inactif. Liens croisés depuis `/payments`, `/reports` et `/admin/users`.

---

### Public (sans auth, 20 req/min/IP et 60 req/min/registration_id)

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/public/participants/scan/:registration_id` | Fiche : identité, statut des 5 paiements (`paid`/`partial`/`none`/`not_applicable`), repas du jour, hébergement. Format `/^[A-Z0-9][A-Z0-9-]{1,30}$/i` sinon 400 `invalid_format`. 404 neutre `invalid_registration` si ID inconnu **ou** QR révoqué. 429 `rate_limit_exceeded` si l'IP **ou** l'ID dépasse sa limite. **Aucun montant, reçu, coordonnée ou note interne.** |

### Placeholders (JWT requis)

`/api/reports/financial` et `/api/reports/financial/export` sont complets depuis la Phase 8 (le placeholder a été retiré). `/api/payment-status` reste un alias historique sans logique : l'UI Phase 7 consomme **uniquement** `/api/payments/status`. `/api/payments` est complet depuis la Phase 5, `/api/receipts` depuis la Phase 6 ; `/api/members`, `/api/accommodation` et `/api/catering` sont complets également.

---

## 8. Génération des QR codes — URL par registration_id

L'ancien token opaque (`/participant/scan/{token}`) a été **supprimé** : les QR déjà imprimés avec ce format sont invalides et doivent être régénérés. Aucun secret n'est plus créé.

1. `buildScanUrl(member_id)` → `${PUBLIC_BASE_URL}/scan/{member_id}` (encodé avec `encodeURIComponent`).
2. `generateQrPngBuffer(member_id)` produit un PNG 600 px, marge 2, correction `H`. **Les octets sont déterministes** : deux générations pour le même ID donnent exactement le même fichier.
3. Le PNG est uploadé dans le bucket privé `qr-codes/{uuid-interne}.png` avec `upsert: true`.
4. `qr_token_hash` n'est plus utilisé : laissé à NULL, conservé pour compatibilité (voir `database/migrations/006_deprecate_qr_token_hash.sql`, sans `DROP`).
5. `qr_token_revoked_at` est la seule source de vérité : `NULL` = actif, `NOT NULL` = révoqué. `MEMBERDTO.has_active_qr` en est dérivé.
6. `POST /api/qr/revoke` pose l'horodatage et supprime le PNG ; le scan renvoie alors 404 neutre. `POST /api/qr/reactivate` remet l'horodatage à NULL et régénère le PNG identique. `POST /api/qr/generate` refuse un membre révoqué avec `409 qr_revoked` sauf `{unrevoke:true}` (rôles `admin`/`member_manager`).
7. La lecture publique cherche le membre avec `UPPER(member_id) = UPPER(:param)` (via `ilike` sans joker), puis ne renvoie que des statuts.

Le frontend affiche les badges `QR actif` / `QR révoqué`, l'URL publique tronquée avec bouton « Copier », une barre d'action sticky avec téléchargement PNG (1) ou ZIP (N), la révocation et la réactivation (admin). La route frontend est `/scan/:registration_id` ; les messages d'erreur sont « Identifiant invalide. » (400), « QR code invalide ou révoqué. » (404) et « Trop de scans, réessayez dans une minute. » (429).

**URL publique (`GET /api/members/:id/public-url`)** : reconstruite de façon déterministe depuis `member_id`, sans token ni décodage de PNG. Elle renvoie `{public_url, active}`. L'accès reste limité à `admin`/`member_manager` à des fins d'audit.

### Analyse d'impact sécurité — perte de l'obscurité du token

Le `registration_id` est **devinable** et figure sur la carte : ce n'est pas un secret. Le compromis est compensé par :

- **Rate-limit par ID** : 60 req/min/registration_id, toutes IP confondues — un attaquant répartissant ses requêtes sur plusieurs IP ne peut pas énumérer `KYK-001`, `KYK-002`… ;
- **Rate-limit par IP** : 20 req/min, y compris lorsque l'ID est propre ;
- **Fiche minimale** : statuts de paiement uniquement (aucun montant, reçu, coordonnée, note interne ou repas passé) ;
- **Audit `public_scan`** : `{registration_id, ua_hash (8 hex de SHA-256 du user-agent), timestamp}`, **aucune IP stockée** ; alerte « > 100 scans/h par ID » prévue en Phase 10 (non bloquante) ;
- **Révocation effective** : une carte perdue est retirée immédiatement (404), et la réactivation reste une décision explicite d'administrateur.

La fiche publique est donc accessible à quiconque connaît le `member_id` tant que le QR est actif : la protection repose sur le peu d'informations exposées, les deux rate-limits et la révocation.

---

## 9. Procédure de test avec une vraie instance Supabase

Aucune instance réelle n'est fournie dans ce dépôt : les tests manuels ci-dessous doivent être rejoués sur un projet Supabase neuf.

1. Créer le projet Supabase (`https://supabase.com/dashboard`).
2. SQL Editor → exécuter `database/migrations/001_initial_schema.sql` (le schéma fourni, sans renommage, RLS activée, bucket privé `qr-codes` créé).
3. SQL Editor → exécuter `database/seed/002_countries.sql` (15 pays).
4. Auth → créer un utilisateur (email confirmé), relever son UUID ; exécuter `database/seed/003_admin_user.sql` décommenté avec cet UUID.
5. Renseigner `backend/.env` et `frontend/.env` : URLs Supabase, clés anon/service_role/JWT secret, `DATABASE_URL` (connection string *Transaction pooler* avec `?sslmode=require`), `PUBLIC_BASE_URL` accessible publiquement.
6. Lancer le backend (`npm install`, `npm run dev`) puis le frontend (`npm install`, `npm run dev`).
7. Vérifier `GET http://localhost:4000/health` → `200 {"status":"ok",...}`.
8. Se connecter sur `/login` ⇒ `/admin/users` (admin) ou `/members` (`member_manager`).
9. Créer un membre ⇒ QR généré automatiquement ; tester le scan public et la fiche membre.
10. Tester l'import Excel : modèle, preview, confirm, puis les cas d'erreurs/doublons ci-dessous.
11. Se connecter avec un compte `accommodation_manager` ⇒ redirection `/accommodation` ; le menu « Hébergement » est visible. Créer un bloc et deux chambres (capacités 2 et 4) depuis `/accommodation/blocks`.
12. Depuis `/accommodation/assign`, affecter un membre, tester le refus sans `replace`, le remplacement, la capacité, puis les recherches par ID et par chambre.
13. Vérifier `/accommodation/occupancy`, l'export `.xlsx`, le filtre `/members?unassigned=true`, l'encart « Hébergement » de la fiche membre et la checklist F ci-dessous.
14. SQL Editor → exécuter `database/migrations/003_catering_functions.sql`, puis vérifier `public.validate_meal(uuid,date,public.meal_type,uuid,text)` et son GRANT à `service_role` (onglet Database → Functions ou `\df+` en psql). Sans cette migration, le `POST /validate` renvoie une erreur RPC.
15. Se connecter avec un compte `catering_manager` ⇒ `/catering` ; ouvrir `/catering/scan`, valider un repas, rejouer la checklist G ci-dessous sur l'instance réelle (aucune instance Supabase n'est fournie dans ce dépôt).
16. Phase 5 : créer les tarifs de test de la checklist F (Kata/DZ/athlète 5 000, Kata/tous pays/athlète 6 000, Kata/défaut 8 000) via `/payments/rates`, puis rejouer les 18 points F sur l'instance réelle. Aucun `DELETE` physique ne doit apparaître dans `payment_transactions`, `payment_allocations` ou `payment_rates`.
17. Phase 6 : SQL Editor → exécuter `database/migrations/004_storage_buckets.sql`, vérifier que `receipts` est privé et qu'aucune policy publique n'existe sur `storage.objects`, puis rejouer les 16 points de la checklist Phase 6. Tester le ZIP et l'URL signée 1 h depuis un navigateur connecté (jamais depuis une session anonyme).
18. Phase 7 : se connecter successivement avec `admin`, `cashier`, `finance_manager` et `member_manager` ⇒ `/payment-status` accessible et entrée « Payment Status » visible dans le menu ; avec `catering_manager` ou `accommodation_manager` ⇒ 403 sur l'endpoint et menu absent. Rejouer les 12 points de la checklist Phase 7, y compris le deep linking, l'impression A4 paysage et la modale (repas du jour + hébergement). Aucune migration `005` n'est nécessaire : le calcul est 100 % dérivé des tarifs et de la vue `member_payment_totals`.
19. Phase 8 : préparer 3 pays, 30 membres (mix de rôles), 20 paiements dont 5 partiels et 2 annulés. Ouvrir `/reports`, générer avec tous les filtres puis rejouer les 12 points de la checklist Phase 8. Vérifier la cohérence avec `/payment-status?country=dz&type=kata` (somme des « Payé » = `total_received`) et chronométrer le rapport sur 500+ membres / 1 000+ transactions. Aucune migration `005` : les tarifs sont résolus en mémoire via `resolveExpectedAmountMatrix`.

---

## 10. Vérifications manuelles (checklist)

1. Login admin ⇒ `/admin/users`.
2. Login compte désactivé ⇒ « Votre compte a été désactivé. »
3. Login sans rôle ⇒ « Aucun rôle attribué à votre compte. »
4. Création staff + 2 rôles, édition des rôles, désactivation/réactivation (le dernier admin ne peut pas être retiré/désactivé).
5. `/admin/qr-codes` : 1 membre ⇒ PNG `{member_id}.png` ; re-téléchargement ⇒ octets identiques ; 3 membres ⇒ ZIP avec 3 PNG ; révocation ⇒ badge orange et `/scan/{member_id}` ⇒ 404 ; réactivation (admin) ⇒ badge vert et scan valide.
6. Scan public `/scan/KYK-001` valide sans login ; ID invalide ⇒ « Identifiant invalide. » ; ID inconnu ou révoqué ⇒ « QR code invalide ou révoqué. » ; 21ᵉ appel rapide ⇒ 429.
7. Repas du jour calculés dans `Africa/Algiers` ; 61 appels sur le même ID depuis plusieurs IP ⇒ 429 (compteur par ID).
8. Aucun montant dans la réponse publique, aucune IP ni token dans `audit_logs`, aucune clé `service_role` dans le bundle frontend.
9. Création manuelle d'un membre ⇒ `has_active_qr=true` et PNG présent dans `qr-codes/{uuid}.png` ; re-téléchargement depuis `/admin/qr-codes` ⇒ octets identiques.
10. Édition d'un membre (nom, pays, rôle) ⇒ mise à jour + audit `member_updated` ; création avec un `member_id` existant ⇒ 409 `member_id_exists`.
11. Liste filtrée par pays seul, rôle seul, les deux, recherche ID et recherche nom partielle ; URL mise à jour (`?country=dz&role=athlete&search=...`) et partageable.
12. Export du modèle ⇒ fichier `.xlsx` ouvrable dans Excel/LibreOffice avec les colonnes Format A, un exemple et l'onglet `Instructions`.
13. Import conforme (5 lignes) ⇒ preview correcte puis confirm ⇒ 5 membres + QR générés ; import avec pays inconnu + rôle invalide ⇒ erreurs listées et seules les lignes valides insérées.
14. Import avec doublon interne ou ID déjà en base ⇒ rapport correspondant et insertion unique ; modification du fichier entre preview et confirm ⇒ 400 `hash_mismatch` ; preview expiré (15 min) ⇒ 400 `expired`.
15. Fiche membre ⇒ « Voir la fiche publique » ouvre `/scan/{member_id}` ; révocation ⇒ badge « Révoqué » et 404 ; réactivation (admin) ⇒ QR à nouveau valide. Aucun secret dans les logs backend ni dans les réponses API (sauf PNG binaire et URL déterministe de `/public-url`).

### Checklist Phase 3 — Hébergement (F.1 à F.16)

À rejouer sur une instance Supabase réelle :

1. Créer un bloc, y ajouter 2 chambres (capacités 2 et 4).
2. Affecter un membre à la chambre 1 ⇒ succès, capacité OK.
3. Affecter le même membre à la chambre 2 sans `replace=true` ⇒ 409 `member_already_assigned` avec `current_room`.
4. Affecter le même membre avec `replace=true` ⇒ succès ; l'ancienne affectation passe `cancelled`, l'historique est conservé.
5. Remplir la chambre 1 (2/2) puis affecter un 3ᵉ membre ⇒ 409 `room_capacity_exceeded` avec `capacity` et `occupied`.
6. Concurrence : deux `POST /assign` simultanés pour 2 membres sur une chambre avec 1 place ⇒ **un seul** succès (verrou `FOR UPDATE` sur `rooms`).
7. Réduire la capacité d'une chambre pleine (4 résidents, capacité → 2) ⇒ 409 `capacity_below_occupancy`.
8. Supprimer une chambre avec résidents ou historique ⇒ 409 `room_has_assignments`.
9. Supprimer un bloc contenant des chambres ⇒ 409 `block_has_rooms`.
10. Recherche par ID participant (`KYO-…`) ⇒ bloc + chambre courants + historique.
11. Recherche par chambre ⇒ liste des résidents, places libres et historique (si `include_history=true`).
12. Annuler une affectation ⇒ badge « Retiré » dans l'historique, `cancelled_at` conservé, aucun `DELETE`.
13. `GET /api/accommodation/occupancy` ⇒ totaux cohérents avec les blocs/chambres.
14. `GET /api/members?unassigned=true` ⇒ uniquement les membres sans affectation active ; badges « Hébergé »/« Non hébergé » cohérents.
15. `GET /api/accommodation/export/rooms` ⇒ `.xlsx` téléchargeable, cohérent avec `GET /rooms?include=residents`.
16. `grep` sur `backend/src` : `pg`/`withTransaction` uniquement dans `services/db.ts`, `modules/accommodation` (`assign`) et `modules/members/members.import.ts`.

### Checklist Phase 4 — Restauration (G.1 à G.13)

À rejouer sur une instance Supabase réelle après avoir appliqué `003_catering_functions.sql` :

1. `POST /api/catering/validate` pour un membre existant, date du jour `Africa/Algiers`, `breakfast` ⇒ **201** `{status:'validated',distribution,member}`.
2. Re-valider le même triplet `(member, date, meal)` ⇒ **409** `{status:'already_served',validated_at,member}` avec l'horodatage du premier ; aucune ligne modifiée.
3. Validation avec un UUID ou un code inexistant ⇒ **404** `member_not_found`. Fournir **les deux** identifiants ou aucun ⇒ **400**.
4. `meal_date` au format `27/12/2026` ⇒ **400** (validation Zod) ; `> J+7` ou `< J-7` ⇒ **400** `date_out_of_range` avec `today`, `min_date`, `max_date`.
5. Validation pour une date ≠ aujourd'hui (dans la fenêtre J-7..J+7) ⇒ **201** et deux lignes dans `audit_logs` : `meal_validated` (`inserted:true`) + `catering_validate_off_date`.
6. `GET /api/catering/status` avant validation ⇒ `status:'not_distributed'` ; après ⇒ `status:'distributed'` avec `validated_at` et `validated_by_name`. Aucune ligne d'audit créée par ces GET.
7. Concurrence : deux `POST /validate` simultanés (même membre/date/repas), par exemple un script Node avec `Promise.all` ou deux terminaux `curl` en parallèle ⇒ **un seul 201**, l'autre **409**. Vérifier une seule ligne dans `meal_distributions`.
8. `GET /api/catering/reports?date=…` ⇒ pour les 3 repas, `distributed + remaining = total_expected` ; avec `?meal=lunch`, onglets « Distribués » (tri `validated_at desc`) et « Non distribués » (tri `last_name, first_name`) cohérents ; `?role=athlete` ne change que l'effectif attendu.
9. `GET /api/catering/export?date=…&meal=lunch` ⇒ fichier `repas-lunch-AAAA-MM-JJ.xlsx`, 2 feuilles « Distribués » / « Non distribués », heures en `Africa/Algiers`.
10. UI scan : succès ⇒ fond vert `#16a34a` (3 s), doublon ⇒ rouge `#dc2626` (5 s), 404 ⇒ orange `#f97316` (3 s), réseau/5xx ⇒ jaune pâle, auto-clear et input vidé/refocusé à chaque essai, compteur et historique des 20 dernières validations mis à jour.
11. Vérifier que la date envoyée par le frontend est bien `Africa/Algiers` (tester vers 23 h 30 locale ou en changeant temporairement la TZ système) : ni le hook ni le backend n'utilisent `toISOString().slice(0,10)` pour la date courante.
12. `grep` dans `backend/src/modules/catering/catering.service.ts` : **aucun** `pg`, **aucun** `SELECT` avant l'appel `supabaseAdmin.rpc('validate_meal', …)`. En cas d'usage de `pg`, exiger le refactor vers RPC.
13. Vérifier l'absence de tout `DELETE`/endpoint d'annulation de repas : la correction passe par une note sur un repas ultérieur ou un signalement admin.

### Checklist Phase 5 — Paiements (F.1 à F.18)

À rejouer sur une instance Supabase réelle. Les points F.2 et F.16 se vérifient via `GET /api/payments/status?search=…&payment_type_codes=kata` et une requête SQL sur `member_payment_totals`.

1. Créer 3 tarifs Kata : DZ/athlète 5 000, tous pays/athlète 6 000, défaut 8 000. Vérifier la résolution : DZ athlète ⇒ 5 000 ; MA athlète ⇒ 6 000 ; DZ coach ⇒ 8 000.
2. Tenter un 4ᵉ tarif Kata/DZ/athlète avec une période qui recoupe le premier ⇒ **409** `rate_overlap` avec l’ tarif existant dans `existing`.
3. Paiement individuel d’un membre jamais payé, montant 5 000 ⇒ **201**, `new_status='paid'`.
4. Paiements partiels successifs 3 000 puis 2 000 ⇒ `partial` puis `paid` ; un 3ᵉ paiement de 1 000 ⇒ **409** `already_paid` avec `current`.
5. `override_already_paid=true` par admin ⇒ **201** + `warning` et audit `payment_individual_created` avec `override_already_paid:true` ; par caissier ⇒ **403** `override_forbidden`.
6. Paiement collectif de 15 athlètes DZ à 5 000 ⇒ `total_amount=75 000`, 15 allocations, `member_payment_totals` affiche 5 000 par membre.
7. Collectif avec 1 membre déjà payé sur 3 : `exclude_already_paid=true` ⇒ 2 allocations + 1 `excluded` ; `false` sans override ⇒ **409** `members_already_paid` ; `false` en admin avec `override_confirmed=true` et `notes` ⇒ **201** avec `warning`.
8. Collectif avec un membre d’un autre pays ⇒ **400** `wrong_country` (liste des membres).
9. Collectif avec un UUID inexistant ⇒ **404** `missing_members`.
10. `member_ids=[]` ⇒ **400** (Zod) ; 501 IDs ⇒ **400** (Zod).
11. `member_ids` avec doublons ⇒ **400** `duplicate_member_ids`.
12. `price_per_person=0` ou négatif ⇒ **400** (Zod) ; `amount=100 000 001` en individuel ⇒ **400**.
13. Historique d’un membre : `summary.total_paid` somme uniquement les allocations de transactions `validated`, les `cancelled` restent visibles avec le badge « Annulée ».
14. Annuler une transaction sans reçu lié ⇒ **200**, `status='cancelled'` ; `member_payment_totals` n’inclut plus le montant, l’historique affiche la raison/date/auteur.
15. Annuler une transaction déjà annulée ⇒ **409** `already_cancelled`. Après création d’un reçu en Phase 6, vérifier le blocage **409** `has_issued_receipts`.
16. Concurrence : deux `POST /collective` simultanés avec les mêmes membres/type ⇒ **les deux réussissent** ; chaque transaction a un `transaction_ref` distinct, les allocations ne se dupliquent pas dans une même transaction (`UNIQUE(transaction_id, member_id)`) et le membre paie bien 2× — c’est financièrement correct et annulable.
17. `grep` dans `backend/src` : `withTransaction` présent dans `payments.service.ts` pour `createIndividual`, `createCollective` et `cancelTransaction`, **absent** de toutes les lectures et de `payment-status.service.ts`.
18. Vérifier qu'aucun endpoint du module payments ne contient `DELETE FROM payment_transactions`, `DELETE FROM payment_allocations` ni `DELETE FROM payment_rates` : la désactivation d'un tarif est un `UPDATE active=false`.

### Checklist Phase 6 — Reçus (F.1 à F.14)

À rejouer sur une instance Supabase réelle après `004_storage_buckets.sql` :

1. Paiement individuel Kata 5 000 ⇒ `POST /api/receipts/generate` renvoie **201**, un reçu avec `receipt_number=REC-…`, `pdf_ready=true`, PDF présent dans `receipts/{numéro}.pdf` et URL signée valable 1 h.
2. Même membre, demander `kumite` non payé ⇒ **400 `no_payable_types`** avec `excluded:[{code:'kumite',reason:'no_payment'}]` et le message « Le paiement de la participation kumite n'a pas encore été effectué. »
3. Paiement partiel Kumite 3 000/5 000 ⇒ reçu généré avec `amount_paid=3 000`, `amount_remaining=2 000` et mention « Reste dû » dans le PDF.
4. Paiement collectif 15 membres ⇒ `POST /generate-collective` avec `scope='both'` ⇒ **201**, 1 reçu global (`member_id=null`) + 15 reçus individuels, chacun avec son PDF.
5. Re-tenter le même `scope='both'` sans `reissue` ⇒ **409 `receipt_already_issued`** avec la liste des reçus existants.
6. Re-tenter avec `?reissue=true` ⇒ nouveaux reçus, anciens intacts, audit `receipt_reissued` (un événement par reçu).
7. Annuler un reçu ⇒ `status='cancelled'`, motif/date/auteur renseignés ; le fichier Storage d'origine est toujours présent et l'URL signée reste générable. Audit `receipt_cancelled`.
8. Annuler la transaction après annulation de **tous** ses reçus ⇒ **200** (Phase 5).
9. Tenter d'annuler une transaction tant qu'un reçu `issued` est lié ⇒ **409 `has_issued_receipts`** avec la liste des reçus.
10. PDF individuel : vérifier en-tête compétition, nom/ID/pays/rôle du participant, type, montant, total, référence transaction, mode, méthode, encaissé par.
11. PDF collectif global : vérifier le tableau des 15 participants (ID, nom, montant) et le total.
12. PDF partiel : vérifier « Payé : … » et « Reste dû : … ».
13. `GET /api/receipts/:id/pdf` sur un reçu annulé ⇒ PDF streamé avec filigrane rouge diagonal `ANNULÉ`, sans écraser le fichier stocké.
14. Supprimer manuellement `receipts/{numéro}.pdf` du Storage puis `GET /api/receipts/:id/pdf` ⇒ régénération, upload, URL signée et audit `receipt_pdf_regenerated`.
15. Vérifier qu'aucune donnée financière n'apparaît dans `/api/public/*` : seul le statut est public, jamais de montant ni de reçu.
16. `grep` dans `backend/src` : aucun `DELETE FROM receipts`, `DELETE FROM payment_*` ni `.remove(` sur le bucket `receipts` ; uniquement des `UPDATE` pour les annulations. Vérifier aussi qu'aucun événement d'audit ne contient de contenu PDF.

### Checklist Phase 7 — État des paiements (12 points)

À rejouer sur une instance Supabase réelle avec des statuts variés (aucun paiement, partiel, intégral, VIP sans tarif) :

1. `/payment-status` accessible depuis le menu pour `admin`, `cashier`, `finance_manager`, `member_manager` ; absent pour `catering_manager` et `accommodation_manager` (403 sur `GET /api/payments/status`).
2. Filtre « Tous les membres » : liste paginée, 50 par défaut ; options 25/50/100 ; libellé « X–Y sur Z » ; passage page 2 avec filtres conservés.
3. Filtre par pays (ISO2 dans l'URL, ex. `?country=dz`) puis par rôle (`?role=athlete`) : seuls les membres correspondants sont renvoyés.
4. `?status=none` ⇒ uniquement `global_status='none'`, lignes en rouge pâle `#fee2e2` ; `?status=partial` ⇒ au moins un type partiel et aucun type `none` applicable ; `?status=paid` ⇒ tous les types applicables payés.
5. `?type=kata` ⇒ `by_type` ne contient que Kata ; les autres colonnes affichent « — » sans recalcul côté frontend ; `?type=kata,kumite` fonctionne aussi.
6. Recherche par code (`?search=K001`) et par nom partiel ; l'URL est mise à jour et le partage du lien reproduit exactement les résultats.
7. Couleurs imposées : vert `#16a34a`, bleu `#2563eb`, jaune `#eab308`, marron `#92400e`, orange `#c2410c` pour le badge (légende `#f97316`), rouge `#dc2626` ; jaune avec texte foncé, orange avec texte blanc.
8. Accessibilité : chaque badge affiche « Payé », « Partiel », « — » ou « N/A » et porte un `aria-label` explicite ; la légende est toujours visible au-dessus du tableau ; en-têtes de colonnes nommés ; contraste > 4,5:1.
9. Impression (Ctrl+P) : A4 paysage, légende et en-têtes visibles sur chaque page, tableau non coupé, boutons/filtres masqués.
10. Montants `total_paid` / `total_expected` cohérents avec `GET /api/payments/member/:id` et `member_payment_totals` ; si `total_expected = 0`, afficher « — » ; membre VIP sans tarif ⇒ « N/A » gris, jamais rouge.
11. Modale : clic « Détail » ⇒ 5 cartes avec barres de progression et lien « Voir l'historique détaillé » ; onglet « Repas du jour » (3 lignes) ; onglet « Hébergement » (bloc/chambre ou « Aucune affectation active ») ; focus trap, `Échap`, focus restauré à la fermeture.
12. `grep` dans `frontend/src/pages/payment-status` : aucun calcul de statut (`statusFromAmounts`, comparaison `amount_paid >= amount_expected`) ; le bouton d'export a été remplacé par le lien `/reports`. Vérifier une seule requête `/payments/status` par changement de filtre et un chargement < 2 s sur 500+ membres.

### Checklist Phase 8 — Rapports financiers (12 points)

À rejouer sur une instance Supabase réelle (3 pays, 30 membres, 20 paiements dont 5 partiels et 2 annulés) :

1. Rapport « tous types, tous pays » : `summary.total_expected` = Σ des `amount_expected` par membre × type concerné ; `total_received` = Σ des allocations `validated` ; `payments_done + payments_partial + payments_none = participants_count`.
2. `summary.total_remaining = total_expected - total_received` (peut être négatif) tandis que chaque `remaining` de ligne est ≥ 0 ; vérifier un cas de trop-perçu.
3. Filtre `country_ids=1` ⇒ `by_country` contient une seule entrée et `summary` cohérent avec ce pays.
4. Filtre `payment_type_codes=kata` ⇒ `by_type` contient une seule ligne et chaque `by_country[i].by_type` une seule ligne.
5. Créer puis annuler un paiement : le montant reçu du rapport ne doit pas changer après annulation (`status='validated'` uniquement).
6. `include_zero=false` ⇒ aucun pays à `participants_count=0` ni type à `members_count=0` ; `include_zero=true` ⇒ tout est affiché.
7. Export Excel sans `include_details` ⇒ 3 feuilles ; avec `include_details=true` ⇒ 4 feuilles, montants/totaux identiques au rapport affiché, en-têtes figés, formats DZD.
8. Export PDF : en-tête (compétition, date `Africa/Algiers`, utilisateur), filtres, synthèse, tableaux par pays et par type, total général, pieds « Page X / Y », nom de fichier horodaté, aucun fichier créé dans Storage.
9. Permissions : `admin` et `finance_manager` consultent et exportent ; `cashier` consulte mais reçoit **403** sur `/export` et ne voit aucun bouton d'export ; `member_manager`, `catering_manager` et `accommodation_manager` reçoivent 403 sur les deux routes et n'ont pas le menu.
10. Cohérence Phase 7 ↔ Phase 8 : mêmes filtres pays/type, `total_received` du rapport = somme des « Payé » de `/payment-status` et = `SUM(member_payment_totals.amount_paid)`.
11. Audits : `report_financial_generated` et `report_financial_exported` présents dans `audit_logs` avec filtres et agrégats uniquement (aucun montant ligne par ligne).
12. `grep` dans `backend/src/modules/reports` : aucun `INSERT`/`UPDATE`/`DELETE`, aucun `withTransaction`, aucun `resolveExpectedAmount` recalculé localement (seul `resolveExpectedAmountMatrix` est appelé) ; URL `/reports` partageable, bouton « Générer » obligatoire, impression A4 paysage sans filtres ni boutons.

### Checklist Phase 9 — Comptabilité (10 points)

1. **Accès** : `admin`, `finance_manager` et `cashier` voient le menu « Comptabilité », le dashboard et reçoivent 200 sur `/api/accounting/dashboard`. `member_manager`, `catering_manager` et `accommodation_manager` n'ont pas le menu et reçoivent 403.
2. **Données vides** : avant tout paiement, tous les KPI sont à 0, le message « Aucune transaction sur cette période. » s'affiche et `alerts=[]`.
3. **Données réelles** : `total_received` = `SUM(allocations validées)`, `total_cancelled` = somme des `total_amount` annulés, les compteurs de transactions/reçus sont cohérents, `members_paid + members_partial + members_unpaid` = nombre de membres avec tarif applicable, et les agrégats par type/pays concordent avec `/reports`.
4. **Périodes** : « Aujourd'hui » (journée `Africa/Algiers`), « Cette semaine » (lundi → aujourd'hui), « Ce mois » (1er → aujourd'hui), « Tout » (aucun filtre) et « Personnalisé » (dates inclusives) renvoient les bornes attendues dans `period`.
5. **Alertes** : créer 4 annulations dans la journée ⇒ `many_cancellations_today` ; un paiement > 500 000 DZD ⇒ `large_transaction` ; un surpaiement ⇒ `surplus_payment` ; un reçu annulé ⇒ `receipt_cancelled_today`. Chaque clic mène à la page liée.
6. **Transactions récentes** : 10 lignes maximum, tri `created_at desc`, clic sur une ligne ⇒ `/payments/transactions/:id`.
7. **Annulations récentes** : 5 lignes maximum, tri `cancelled_at desc`, motif visible, clic ⇒ détail avec badge « Annulée ». Le caissier ne voit que 50 caractères du motif.
8. **Performance** : avec 500+ membres et 1 000+ transactions, premier chargement < 2 s ; second appel dans les 5 min servi par le cache.
9. **Invalidation** : charger le dashboard, créer un paiement, recharger ⇒ les KPI reflètent immédiatement la mutation (cache vidé après COMMIT). Vérifier idem après annulation et génération/annulation de reçu.
10. **Polling** : page ouverte 2 min ⇒ rafraîchissement automatique toutes les 60 s ; passage sur un autre onglet ⇒ pause ; retour ⇒ reprise immédiate. Le bouton « Actualiser » fonctionne aussi manuellement.

---

## 11. Sécurité

- Helmet + CORS limité à `FRONTEND_URL`, corps JSON limité à 1 Mo.
- Zod valide toutes les entrées ; erreurs Zod ⇒ 400 avec détails, erreurs inattendues ⇒ 500 générique en production (stack uniquement en dev).
- Deux rate-limits publics sont appliqués avant toute lecture en base : 20 req/min/IP et 60 req/min/registration_id.
- `AppError` transporte un code stable (`forbidden`, `account_disabled`, `invalid_format`, `invalid_registration`, `rate_limit_exceeded`, `qr_revoked`, `last_admin`, …) que le frontend traduit.
- Aucun token QR n'existe plus ; `qr_token_hash` est déprécié et n'est plus lu ni écrit. Les détails d'audit contiennent uniquement des IDs, emails et rôles (ou des compteurs).
- L'audit `public_scan` ne stocke aucune IP : seulement `registration_id`, un hash tronqué du user-agent et un timestamp (RGPD).
- L'URL renvoyée par `/api/members/:id/public-url` est déterministe et sans secret ; l'accès reste restreint à `admin`/`member_manager`.
- `DATABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` restent dans `backend/.env` ; le pool `pg` n'est utilisé que côté serveur et n'exécute aucune désactivation de RLS.
- Hébergement : toutes les écritures sont derrière `requireRole('admin','accommodation_manager')` (suppressions physiques : `admin` seul) ; les lectures exigent un JWT mais aucune route n'est publique.
- La transaction d'affectation verrouille la chambre et l'affectation active du membre avant toute écriture ; la capacité est relue sous verrou dans la même transaction, ce qui empêche les dépassements concurrents.
- Restauration : seule la RPC `validate_meal` est autorisée à écrire dans `meal_distributions` depuis l'API ; elle est exécutée avec `service_role` via `supabaseAdmin.rpc` et ne reçoit que des paramètres validés (UUID, date, enum, notes). `REVOKE ALL ... FROM PUBLIC` interdit tout appel direct depuis le frontend. Aucune suppression de repas n'est exposée.
- Paiements : écritures `admin`/`cashier`/`finance_manager`, tarifs et annulation `admin`/`finance_manager`, `/types` accessible à tout utilisateur authentifié. `GET /api/payments/status` est en lecture seule pour `admin`/`cashier`/`finance_manager`/`member_manager` via un garde dédié (les autres routes du module restent limitées aux trois rôles financiers). Les montants sont validés par Zod **et** recalculés côté backend ; le champ `total` n’existe pas dans les bodies. `withTransaction` encapsule les trois écritures financières critiques ; les lectures utilisent des requêtes simples.
- Aucune suppression de transaction, d’allocation ou de tarif n’est exposée : annulation par `UPDATE` et désactivation de tarif par `active=false`. La fiche publique ne renvoie que des statuts, jamais de montant.
- Reçus : endpoints strictement authentifiés (`admin`/`cashier`/`finance_manager` en lecture et écriture, `admin`/`finance_manager` pour l'annulation). Bucket `receipts` privé, accès par URL signée 1 h uniquement, aucun token ni contenu PDF dans les audits. Aucune suppression de reçu ni de fichier : annulation logique par `UPDATE status='cancelled'`. Le ZIP est généré à la volée et n'est pas persisté.
- Rapports : endpoints strictement authentifiés ; lecture `admin`/`finance_manager`/`cashier`, export `admin`/`finance_manager` uniquement (403 direct pour `cashier`, boutons masqués dans l'UI). Module 100 % lecture seule : aucune écriture SQL, aucun `withTransaction`, aucun statut précalculé lu. Les montants viennent des transactions `validated` et des allocations ; les tarifs sont résolus par le service partagé. Les exports sont générés en mémoire et jamais stockés ; les audits ne contiennent que des filtres et des agrégats.

---

## 12. Phase 9 — Finalisation avant production

> **NE PAS DÉPLOYER EN PRODUCTION** tant que la matrice RLS C.6 et le plan Supabase réel ne sont pas validés. Aucun déploiement ni push n'a été effectué. Le dépôt contient le commit initial `144cbff` (`v0.8.0-pre-deploy`) ; la livraison Phase 9 est consignée dans le commit final tagué `v1.0.0-rc1`.

Documents de référence :

- [Plan de test (C.1 → C.10, procédure RLS manuelle)](docs/TEST-PLAN.md)
- [Guide de déploiement (checklist, variables, migrations, vérifications, rollback)](docs/DEPLOYMENT.md)
- [Rapport de conformité (statuts, sécurité, RLS C.6, décisions npm, dette technique)](docs/CONFORMITY-REPORT.md)
- [Jeu de données de démonstration — test/validation uniquement](database/seed/999_test_scenario.sql)

Commandes de test et de vérification (depuis `backend/`, puis `frontend/`) :

```powershell
cd backend
npm test
npm run test:coverage
npm run typecheck
npm run build

cd ../frontend
npm test
npm run test:coverage
npm run typecheck
npm run build
```

Résultats livrés : backend **17 fichiers / 214 tests** au vert, couverture agrégée **93,32 % de statements, 76,71 % de branches, 96,11 % de functions, 95,23 % de lignes** sur les quatre modules métier ciblés (seuils > 70 % vérifiés) ; frontend **4 tests** au vert et couverture **100 %** des utilitaires `src/utils` (aucun objectif sur l'UI) ; typecheck et build réussis des deux côtés. Détails dans le [rapport de conformité](docs/CONFORMITY-REPORT.md) § 6.

Le seed `999_test_scenario.sql` s'exécute **après** les migrations et les seeds existants, uniquement sur un environnement de test/validation. Il ne crée aucun compte Auth, aucun secret et aucune opération financière : QR, affectations, repas, paiements et reçus doivent être générés via l'API afin de préserver les audits et les règles de concurrence. Aucune instance Supabase réelle n'est fournie : les contrôles RLS et le scénario bout-en-bout restent à exécuter sur Supabase réel selon le plan de test.

Il n'existe pas de `backend/README.md` ni de `frontend/README.md` séparés : ce README racine est le document unique qui regroupe l'architecture, l'API, les checklists métier, la sécurité et la Phase 9. Les deux `package.json` contiennent leurs scripts spécifiques.

---

## 13. Dette technique / Vulnérabilités npm

Rapports bruts : [`docs/audit-backend.json`](docs/audit-backend.json) — **6 vulnérabilités (5 moderate, 1 high)** — et [`docs/audit-front.json`](docs/audit-front.json) — **0 vulnérabilité**. `npm audit fix --force` est **refusé** : les correctifs proposés sont des régressions majeures (`archiver@7.0.1`, `exceljs@3.4.0`). Aucune dépendance d'exécution n'a été changée en Phase 9.

| Package | Version | Sévérité | Impact | Mitigation | Décision |
|---|---|---|---|---|---|
| `archiver` | 8.0.0 | moderate | DoS indirect via `readdir-glob` → `minimatch` | ZIP générés à partir de noms contrôlés (UUID), aucun motif glob issu d'une requête ; lots < 50 | **Accepter** (refus du downgrade 7.0.1) |
| `readdir-glob` | 3.0.0 | moderate | Transitif via `archiver` | Aucun chemin utilisateur transmis au moteur de glob | **Accepter** (transitif) |
| `minimatch` | 10.2.6 | moderate | Amplification `globparts` (GHSA-g3hv-75wg-m249) | Aucun pattern construit depuis une requête HTTP | **Accepter** (transitif) |
| `exceljs` | 4.4.0 | moderate | `uuid` 8.3.2 (bornes de buffer) | API `uuid` v3/v5/v6 avec buffer non utilisée ; import réservé à `admin`/`member_manager`, signature `PK`, 5 Mo, 2 000 lignes, timeout 15 s, 10/h/utilisateur | **Accepter** (refus du downgrade 3.4.0) |
| `uuid` | 8.3.2 | moderate | Transitif via `exceljs` | Même mitigation que `exceljs` | **Accepter** (transitif) |
| `xlsx` | 0.18.5 | **high** | Prototype pollution + ReDoS (GHSA-4r6h-8v6p-xvw6, GHSA-5pgg-2g8v-p4x9) | Parsing backend uniquement, comptes privilégiés, signature `PK`, 5 Mo, 2 000 lignes, timeout ; `fixAvailable: false` | **Accepter temporairement** ; migration de la lecture vers `exceljs` à planifier |

`pdfkit@0.21.0` et sa dépendance transitive `fontkit` ont été vérifiés : **aucun avis npm applicable** dans les versions installées. Aucune action requise.

Dépendances ajoutées en Phase 9, toutes en développement : `vitest`, `@vitest/coverage-v8`, `supertest`, `@types/supertest` (backend) et `vitest` (frontend). Elles ne sont pas embarquées dans l'exécution de production. Détails complémentaires : [`CONFORMITY-REPORT.md`](docs/CONFORMITY-REPORT.md) § 4.
