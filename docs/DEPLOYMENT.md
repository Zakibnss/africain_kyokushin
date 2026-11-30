# Guide de déploiement — Kyokushin Event Manager (Phase 9)

> ## ⚠️ NE PAS DÉPLOYER EN PRODUCTION tant que C.6 et le plan Supabase réel ne sont pas validés
>
> La matrice RLS statique C.6 est livrée et exécutée localement, mais sa validation dynamique et le scénario bout-en-bout doivent être rejoués **à exécuter sur Supabase réel** selon [`TEST-PLAN.md`](TEST-PLAN.md) § 3 et § 4. Aucune instance Supabase réelle n'est fournie dans ce dépôt. Aucun déploiement ni push n'a été effectué. Le dépôt contient le commit initial `144cbff` (`v0.8.0-pre-deploy`) ; la livraison Phase 9 est consignée dans le commit final tagué `v1.0.0-rc1`.

---

## 1. Checklist pré-déploiement

- [x] `npm test` réussi dans `backend/` (C.1 → C.10 + sécurité + couverture).
- [x] `npm test` réussi dans `frontend/` (utilitaires de messages d'erreur).
- [x] `npm run test:coverage` exécuté avec les seuils > 70 % sur `payments`, `receipts`, `catering`, `accommodation` (93,32 % de statements au total).
- [x] `npm run typecheck` et `npm run build` réussis dans `backend/` **et** `frontend/`.
- [x] `npm audit --json` dans `backend/` relu ([`audit-backend.json`](audit-backend.json)) et décisions enregistrées dans [`CONFORMITY-REPORT.md`](CONFORMITY-REPORT.md) ; `npm audit fix --force` **refusé**.
- [x] `npm audit --json` dans `frontend/` ([`audit-front.json`](audit-front.json)) : 0 vulnérabilité.
- [ ] C.6 (statique) au vert **et** procédure RLS du [`TEST-PLAN.md`](TEST-PLAN.md) § 3 exécutée sur Supabase réel, preuves consignées.
- [ ] Scénario bout-en-bout du [`TEST-PLAN.md`](TEST-PLAN.md) § 4 rejoué sur un projet Supabase de validation.
- [ ] Migrations appliquées dans l'ordre (§ 3) sur l'environnement cible ; aucun ré-execution de `001_initial_schema.sql` sur une base peuplée (le script contient des `DROP TABLE`).
- [ ] Buckets `qr-codes` et `receipts` privés ; aucune policy `storage.objects` publique.
- [ ] Premier admin créé via Supabase Auth puis promu par `003_admin_user.sql` décommenté.
- [ ] `.env` backend et frontend renseignés avec des valeurs réelles **uniquement dans l'environnement d'exécution** (jamais versionnées).
- [ ] Vérification qu'aucune clé `SUPABASE_SERVICE_ROLE_KEY` ni `DATABASE_URL` n'apparaît dans le bundle frontend ni dans les journaux.
- [ ] Sauvegarde / PITR Supabase actif et stratégie de rollback validée (§ 5).
- [ ] Aucun secret réel dans les fichiers versionnés ; `.env.example` restent à placeholders vides.

---

## 2. Variables d'environnement (noms uniquement, valeurs placeholders)

Les fichiers `.env.example` du dépôt restent vides : ne jamais y coller de valeur réelle. Les valeurs ci-dessous sont des **placeholders**.

### Backend (`backend/.env`) — validation Zod au démarrage

```
SUPABASE_URL=<URL_SUPABASE>
SUPABASE_ANON_KEY=<CLE_ANON_SUPABASE>
SUPABASE_SERVICE_ROLE_KEY=<CLE_SERVICE_ROLE_BACKEND_UNIQUEMENT>
SUPABASE_JWT_SECRET=<SECRET_JWT_SUPABASE>
DATABASE_URL=<CONNEXION_POSTGRES_TRANSACTION_POOLER_SSL>
PORT=<PORT_BACKEND>
FRONTEND_URL=<ORIGINE_FRONTEND_AUTORISEE>
PUBLIC_BASE_URL=<BASE_URL_PUBLIQUE_DES_QR>
TIMEZONE=Africa/Algiers
```

`SUPABASE_SERVICE_ROLE_KEY` et `DATABASE_URL` sont **strictement backend**. Ne jamais les préfixer par `VITE_`, ne jamais les exposer au navigateur, ne jamais les journaliser (`src/utils/log.ts` les masque).

### Frontend (`frontend/.env`)

```
VITE_SUPABASE_URL=<URL_SUPABASE>
VITE_SUPABASE_ANON_KEY=<CLE_ANON_SUPABASE>
VITE_API_URL=<URL_API_BACKEND>
VITE_PUBLIC_BASE_URL=<BASE_URL_PUBLIQUE_DES_QR>
```

`VITE_SUPABASE_ANON_KEY` est la seule clé Supabase autorisée côté frontend. Les autres variables `VITE_*` doivent rester absentes du frontend.

---

## 3. Ordre d'application des migrations et seeds

Dans le SQL Editor Supabase (ou via CLI équivalente), sur un projet neuf :

| Ordre | Fichier | Effet |
|---|---|---|
| 1 | `database/migrations/001_initial_schema.sql` | Schéma complet, ENUM, tables, RLS sur 14 tables, policies, grants, vue `member_payment_totals`, bucket privé `qr-codes`. **Destructif** (`DROP TABLE`) : ne jamais rejouer sur une base peuplée. |
| 2 | `database/seed/002_countries.sql` | 15 pays, `ON CONFLICT (iso2) DO NOTHING`. |
| 3 | `database/seed/003_admin_user.sql` | Script commenté : décommenter et remplacer `<uuid>` par l'UUID du compte créé dans Supabase Auth (email confirmé). Aucun mot de passe en dur. |
| 4 | `database/migrations/003_catering_functions.sql` | RPC `public.validate_meal`, `SECURITY DEFINER`, `search_path = ''`, `REVOKE … FROM PUBLIC`, `GRANT … TO service_role`. À exécuter avant le premier `POST /api/catering/validate`. |
| 5 | `database/migrations/004_storage_buckets.sql` | Bucket privé `receipts`, aucune policy Storage publique. À exécuter avant la première génération de reçu. |
| 6 | `database/seed/999_test_scenario.sql` | Jeu de démonstration (3 pays ciblés, 10 membres, tarifs des 5 types, 2 blocs, 4 chambres). **Uniquement test/validation, jamais en production.** |

Il n'existe pas de migration `002_*.sql` (le `002` est un seed) ni de migration `005` : les phases 7 et 8 sont entièrement dérivées des tarifs et de la vue existante.

Contrôle après application :

```sql
SELECT id, public FROM storage.buckets WHERE id IN ('qr-codes', 'receipts') ORDER BY id;
-- Attendu : false / false

SELECT tablename, count(*) AS policies
FROM pg_policies
WHERE schemaname = 'public'
GROUP BY tablename
ORDER BY tablename;
```

---

## 4. Vérifications post-déploiement

À effectuer sur l'environnement de validation avant toute décision de mise en production.

### 4.1 Santé et CORS

```powershell
curl -i http://<HOTE_BACKEND>:<PORT>/health
# Attendu : 200 {"status":"ok","service":"kyokushin-event-manager",...}

curl -i -H "Origin: <ORIGINE_FRONTEND_AUTORISEE>" http://<HOTE_BACKEND>:<PORT>/health
# Attendu : Access-Control-Allow-Origin: <ORIGINE_FRONTEND_AUTORISEE>

curl -i -H "Origin: https://origine-non-autorisee.test" http://<HOTE_BACKEND>:<PORT>/health
# Attendu : Access-Control-Allow-Origin = <ORIGINE_FRONTEND_AUTORISEE> (valeur statique)
# Jamais '*' ni l'origine de l'appelant : le navigateur bloque donc l'appel cross-origin.
```

### 4.2 En-têtes de sécurité

Présence attendue sur les réponses (HSTS uniquement en production) :

- `Content-Security-Policy` stricte (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`).
- `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload` en production.
- `X-Content-Type-Options: nosniff`.
- `X-Frame-Options: DENY`.
- `Referrer-Policy: strict-origin-when-cross-origin`.
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- Absence de `X-Powered-By`.

```powershell
curl -sI http://<HOTE_BACKEND>:<PORT>/health
```

### 4.3 Rate limits

| Périmètre | Limite | Contrôle |
|---|---|---|
| Global (hors `/health`) | 100 req/min/IP | 101ᵉ requête ⇒ 429 `rate_limit_exceeded` |
| `/api/auth/login` | 5 tentatives / 15 min / IP (succès non comptés) | 6ᵉ échec ⇒ 429 |
| `/api/public/participants/scan/:registration_id` | 20 req/min/IP | 21ᵉ requête ⇒ 429 |
| `/api/public/participants/scan/:registration_id` | 60 req/min/registration_id, toutes IP confondues | 61ᵉ requête sur le même ID ⇒ 429, même avec une IP propre |
| Import Excel | 10 imports / heure / utilisateur authentifié | 11ᵉ appel ⇒ 429 |

Les réponses 429 sont neutres : aucun compteur ni fenêtre exposés.

### 4.4 Comportement applicatif

- Erreurs Zod ⇒ 400 `validation_error` avec détails ; erreurs inattendues ⇒ 500 générique **sans stack** en production.
- Journaux serveur rédigés : aucun Bearer/JWT/mot de passe/clé `service_role`/hash QR en clair.
- `/api/public/*` ne renvoie aucun montant, reçu ni note interne.
- URLs signées des PDF de reçus valables 1 h, aucun accès anonyme direct au bucket `receipts`.
- Statuts de paiement et rapports cohérents : transactions `cancelled` exclues, `summary.total_remaining = expected - received`, arrondi unique DZD.
- Matrice C.5 rejouée sur l'environnement de validation (14 endpoints / 6 rôles).

---

## 5. Rollback

**Application :** redeployer l'artefact de version précédent (image/build) en conservant la base de données, puis rejouer `/health` et les contrôles du § 4. Les phases applicatives n'ont pas de migration de schéma réversible associée.

**Base de données :**

- Aucun script de « down » n'est fourni. `001_initial_schema.sql` est destructif : ne jamais l'utiliser comme rollback.
- Restaurer via PITR Supabase ou une sauvegarde antérieure si une migration doit être annulée.
- Le seed `999_test_scenario.sql` n'est pas automatiquement réversible : le supprimer uniquement en environnement de test (suppression ciblée par les codes `KYO-%`, noms de blocs et triplets de tarifs), jamais en production.
- Les reçus, transactions et affectations sont annulés logiquement (`UPDATE status='cancelled'`) : aucun `DELETE` applicatif, donc le rollback applicatif n'efface pas l'historique.

**Après rollback :** vérifier `/health`, les en-têtes, le CORS, les rate limits et l'absence de stack dans les 5xx.

---

## 6. Décision de mise en production

La mise en production reste **bloquée** tant que :

1. la validation RLS dynamique du [`TEST-PLAN.md`](TEST-PLAN.md) § 3 n'est pas consignée comme réussie sur Supabase réel ;
2. le scénario bout-en-bout du § 4 n'est pas rejoué ;
3. les contrôles de couverture (> 70 % sur `payments`, `receipts`, `catering`, `accommodation`) ne passent pas.

Se référer à [`CONFORMITY-REPORT.md`](CONFORMITY-REPORT.md) pour l'état courant et les décisions npm.
