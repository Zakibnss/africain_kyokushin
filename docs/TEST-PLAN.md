# Plan de test — Kyokushin Event Manager (Phase 9)

Ce document décrit comment exécuter la suite de tests livrée et comment rejouer, **à exécuter sur Supabase réel**, les vérifications qui ne peuvent pas être faites dans ce dépôt (aucune instance Supabase réelle n'est fournie ici).

> **Règle de sortie :** ne pas déployer en production tant que la matrice RLS C.6 et le plan Supabase réel ci-dessous ne sont pas validés. Voir [`DEPLOYMENT.md`](DEPLOYMENT.md) et [`CONFORMITY-REPORT.md`](CONFORMITY-REPORT.md).

---

## 1. Commandes de référence

Depuis la racine du monorepo :

```powershell
cd backend
npm test              # Vitest — suite complète (C.1 → C.10 selon les fichiers présents)
npm run test:coverage # Vitest + couverture v8 (modules payments/receipts/catering/accommodation)
npm run typecheck     # tsc --noEmit, strict
npm run build         # tsc -p tsconfig.json -> dist/

cd ../frontend
npm test              # Vitest — utilitaires de messages d'erreur API
npm run test:coverage # Vitest + couverture v8 des utilitaires src/utils
npm run typecheck
npm run build         # tsc --noEmit && vite build
```

Notes :

- Les tests Vitest utilisent `backend/tests/setup.ts` : environnement fictif, **aucun secret réel**, aucune connexion réseau.
- Un avertissement bénin peut apparaître : configuration Vitest ESM chargée en CommonJS. Il n'affecte ni les résultats ni la couverture.
- La couverture backend cible uniquement les modules métier listés dans `backend/vitest.config.ts` (seuils > 70 %). Le frontend couvre ses utilitaires `src/utils` via `frontend/vitest.config.ts`, sans seuil sur les composants purement UI.
- Le jeu de données de démonstration est [`database/seed/999_test_scenario.sql`](../database/seed/999_test_scenario.sql) (test/validation uniquement).

---

## 2. Matrice d'exécution C.1 → C.10

« Exécuté localement » = suite Vitest sans base de données ni réseau. « À exécuter sur Supabase réel » = scénario API/SQL sur un projet Supabase neuf, avec `DATABASE_URL`, rôles Auth et Storage réels.

| ID | Objectif | Fichier / commande | Statut d'exécution attendu | Preuve attendue |
|---|---|---|---|---|
| **C.1** | Hébergement : concurrence `SELECT … FOR UPDATE`, surcapacité, rollback, remplacement explicite, historique conservé | `backend/tests/c1-accommodation-concurrency.test.ts` — `npm test` | **Exécuté localement (succès)** | 6 tests Vitest ; verrou et `COMMIT`/`ROLLBACK` simulés |
| **C.2** | Restauration : RPC `validate_meal` atomique, un seul `inserted=true`, aucun `SELECT` avant `INSERT` | `backend/tests/c2-catering-concurrency.test.ts` — `npm test` | **Exécuté localement (succès)** | 4 tests Vitest ; `ON CONFLICT … DO NOTHING RETURNING` |
| **C.3** | Paiement collectif : total recalculé côté serveur, une allocation par membre, exclusions et contrôles | `backend/tests/c3-collective-payment.test.ts` — `npm test` | **Exécuté localement (succès)** | 5 tests Vitest ; aucun `total` accepté en entrée |
| **C.4** | Paiement individuel : atomicité transaction/allocation, rollback sur erreur, `override` admin seulement | `backend/tests/c4-individual-payment-atomicity.test.ts` — `npm test` | **Exécuté localement (succès)** | 4 tests Vitest ; `withTransaction` sur les trois écritures critiques |
| **C.5** | Matrice de permissions : 14 endpoints × 6 rôles, JWT obligatoire, 403 ciblés | `backend/tests/c5-permissions.test.ts` — `npm test` | **Exécuté localement (succès)** | **43 tests standalone** (14×3 + 1), `supertest` sans base |
| **C.6** | Matrice RLS : 14 tables, policies/grants, RPC `SECURITY DEFINER` verrouillée, bucket `receipts` privé | `backend/tests/c6-rls-matrix.test.ts` + § 3 ci-dessous | Test statique **exécuté localement (succès)** ; validation RLS dynamique **à exécuter sur Supabase réel** | 5 tests statiques + preuves SQL du § 3 consignées dans `CONFORMITY-REPORT.md` |
| **C.7** | QR : URL déterministe `/scan/{registration_id}`, PNG identique, révocation ⇒ 404 neutre, réactivation, fiche publique sans montant | `backend/tests/c7-qr-reuse.test.ts`, `public-scan.test.ts`, `qr-revoke-reactivate.test.ts` — `npm test` | **Exécuté localement (succès)** | 8 + 7 + 2 tests Vitest ; rate-limit IP (20/min) et ID (60/min) couverts ; complément bout-en-bout **à exécuter sur Supabase réel** |
| **C.8** | Reçus : uniquement pour prestations payées, `no_payable_types`, transaction annulée, `receipt_already_issued`, réémission | `backend/tests/c8-receipts.test.ts` + `coverage-receipts.test.ts` — `npm test` | **Exécuté localement (succès)** ; checklist Phase 6 du README **à exécuter sur Supabase réel** | 4 tests C.8 + tests de couverture ; URL signée 1 h, bucket `receipts` privé, aucun `DELETE` |
| **C.9** | Rapports : transactions `validated` uniquement, `cancelled` exclu, `summary.total_remaining = expected - received`, arrondi DZD unique | `backend/tests/c9-report-consistency.test.ts` — `npm test` | **Exécuté localement (succès)** ; checklist Phase 8 du README **à exécuter sur Supabase réel** | 3 tests Vitest + cohérence `/reports` ↔ `/payments/status` ↔ `member_payment_totals` |
| **C.10** | Statuts : `resolveExpectedAmountMatrix`, `computeTypeStatus`, `computeGlobalStatus` (source de vérité unique) | `backend/tests/c10-status-consistency.test.ts` — `npm test` | **Exécuté localement (succès)** ; checklist Phase 7 du README **à exécuter sur Supabase réel** | 5 tests Vitest ; aucun statut recalculé dans le frontend |
| **Transversal** | Sécurité : Zod env, helmet CSP/HSTS, CORS, rate limits, redaction des logs, 5xx sans stack en prod | `backend/tests/security.test.ts`, `security-global-limit.test.ts` + § 5 de `DEPLOYMENT.md` | **Exécuté localement (succès)** ; vérifications d'en-têtes **à exécuter sur l'environnement déployé** | 12 tests Vitest + `curl -i` sur `/health` et endpoints protégés |

Les statuts « exécuté localement (succès) » ont été vérifiés en relançant `npm test` dans `backend/` pendant la Phase 9 : **17 fichiers, 214 tests réussis** (frontend : 1 fichier, 4 tests). `npm run test:coverage` applique des seuils > 70 % à `payments`, `receipts`, `catering` et `accommodation` ; le détail des résultats figure dans [`CONFORMITY-REPORT.md`](CONFORMITY-REPORT.md) § 6.

---

## 3. Procédure manuelle RLS — à exécuter sur Supabase réel

À réaliser sur un **projet Supabase neuf**, après avoir appliqué les migrations et les seeds dans l'ordre décrit dans [`DEPLOYMENT.md`](DEPLOYMENT.md). Aucune donnée de production ne doit être utilisée.

### 3.1 Vérifications statiques dans le SQL Editor

```sql
-- 1. RLS activée sur les 14 tables métier (relrowsecurity = true)
SELECT c.relname, c.relrowsecurity
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace
  AND c.relkind = 'r'
ORDER BY c.relname;

-- 2. Policies présentes et rôles ciblés
SELECT schemaname, tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 3. Grants explicites à authenticated
SELECT table_name, privilege_type
FROM information_schema.role_table_grants
WHERE grantee = 'authenticated'
  AND table_schema = 'public'
ORDER BY table_name, privilege_type;

-- 4. RPC de restauration : service_role seul
SELECT
  has_function_privilege(
    'service_role',
    'public.validate_meal(uuid, date, public.meal_type, uuid, text)',
    'EXECUTE'
  ) AS service_role_can_execute,
  has_function_privilege(
    'anon',
    'public.validate_meal(uuid, date, public.meal_type, uuid, text)',
    'EXECUTE'
  ) AS anon_can_execute;
-- Attendu : true / false

-- 5. Buckets privés et absence de politique Storage publique pour les reçus
SELECT id, public FROM storage.buckets WHERE id IN ('qr-codes', 'receipts') ORDER BY id;
-- Attendu : qr-codes false ; receipts false

SELECT count(*) AS public_receipt_policies
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
  AND policyname ILIKE '%receipt%';
-- Attendu : 0
```

Attendus complémentaires : aucune occurrence de `DISABLE ROW LEVEL SECURITY`, aucun `SET ROLE` dans le code applicatif, aucune policy `storage.objects` publique, aucune clé `service_role` dans le bundle frontend.

### 3.2 Test par rôle (SQL Editor)

```sql
-- anon : aucun accès aux tables métier (0 ligne ou erreur d'autorisation)
SET ROLE anon;
SELECT count(*) AS anon_members FROM public.members;
RESET ROLE;

-- authenticated : lecture des membres autorisée par members_read
SET ROLE authenticated;
SELECT count(*) AS authenticated_members FROM public.members;
RESET ROLE;

-- service_role : contournement RLS attendu, réservé au backend
SET ROLE service_role;
SELECT count(*) AS service_role_payments FROM public.payment_transactions;
RESET ROLE;
```

Dans le SQL Editor, `auth.uid()` est NULL : les policies liées aux rôles applicatifs (`has_app_role`, `has_any_app_role`) évaluent donc `false`. Pour tester les 6 rôles applicatifs réels, il faut utiliser des JWT Supabase avec le bon `app_role` dans `public.user_roles` et rejouer la matrice C.5 via l'API.

### 3.3 Test par rôle (API)

| Profil | Vérification | Résultat attendu |
|---|---|---|
| `anon` (clé anon, aucun JWT) | `GET /api/members`, `GET /api/reports/financial` | 401 |
| `anon` | `GET /api/public/participants/scan/<registration_id actif>` | 200, statuts seulement, aucun montant, audit `public_scan` sans IP |
| `anon` | `GET /api/public/participants/scan/<registration_id révoqué ou inconnu>` | 404 neutre `invalid_registration` |
| `anon` | `GET /api/public/participants/scan/!!invalid!!` | 400 `invalid_format` |
| `anon` | 21ᵉ appel rapide depuis une IP / 61ᵉ appel sur le même ID depuis 3 IP | 429 `rate_limit_exceeded` |
| Authentifié sans `app_role` | toute route protégée | 403 + message « Aucun rôle assigné » |
| `admin` | toutes les routes de la matrice C.5 | 200 partout |
| `member_manager` | `/members` en écriture, `/payments/status` en lecture ; `/payments/individual` | 200 / 200 / 403 |
| `accommodation_manager` | `/accommodation/assign` ; `/payments/status`, `/reports/financial` | 200 / 403 / 403 |
| `catering_manager` | `/catering/validate` ; `/payments/status` | 200 / 403 |
| `cashier` | `/payments/individual` ; `/reports/financial/export`, `/receipts/:id/cancel` | 200 / 403 / 403 |
| `finance_manager` | `/reports/financial/export`, `/payments/transactions/:id/cancel` | 200 |
| `service_role` | uniquement depuis le backend (`supabaseAdmin`) | Jamais exposé au frontend |

Consigner dans [`CONFORMITY-REPORT.md`](CONFORMITY-REPORT.md) la date, la référence du projet Supabase de test (sans secret) et le résultat de chaque ligne.

---

## 4. Scénario bout-en-bout sur Supabase réel

Une fois C.1 → C.10 validés localement et la matrice RLS du § 3 validée :

1. Appliquer migrations + seeds, dont [`999_test_scenario.sql`](../database/seed/999_test_scenario.sql).
2. Créer l'admin via Auth + `003_admin_user.sql`, puis se connecter sur `/login`.
3. Générer les QR des 10 membres via `POST /api/qr/generate` ; re-télécharger deux fois le même PNG et vérifier l'égalité des octets.
4. Affecter des chambres via `POST /api/accommodation/assign` (refus sans `replace`, remplacement, surcapacité).
5. Valider des repas via `POST /api/catering/validate` (201 puis 409 sur doublon), deux appels concurrents sur le même triplet.
6. Créer un paiement collectif puis un individuel partiel ; vérifier `/api/payments/status`.
7. Émettre un reçu pour une prestation payée ; vérifier `400 no_payable_types` sur une prestation non payée.
8. Annuler une transaction sans reçu lié ; vérifier qu'elle disparaît des rapports mais reste dans l'historique.
9. Générer `/api/reports/financial` et les exports XLSX/PDF ; vérifier `summary.total_remaining = expected - received`, arrondi DZD unique.
10. Révoquer un QR : `/scan/{member_id}` ⇒ 404 neutre, PNG supprimé du bucket privé, `/qr/generate` ⇒ 409 `qr_revoked` ; `/qr/reactivate` ⇒ 200, scan de nouveau valide et PNG régénéré à l'identique.

### 4.1 Checklist scan public (D.1 / D.3 / D.6)

| Référence | Action | Résultat attendu |
|---|---|---|
| D.1 | Scanner le PNG téléchargé (URL de la forme `http://<hôte>:5173/scan/KYK-001`) | Fiche publique avec nom, ID, pays, rôle, statuts de paiement, repas du jour et hébergement |
| D.1 | Ouvrir `/scan/kyk-001` en minuscules | 200, même fiche (comparaison case-insensitive) |
| D.3 | Ouvrir `/scan/KYK-999` puis `/scan/!!invalid!!` | 404 `invalid_registration` puis 400 `invalid_format`, messages neutres côté UI |
| D.6 | Révoquer `KYK-001`, rouvrir `/scan/KYK-001`, puis réactiver en tant qu'admin | 404 neutre, puis 200 ; badge « QR révoqué » puis « QR actif » |
| D.6 | 21 appels depuis une IP, puis 61 appels sur le même ID depuis 3 IP différentes | 429 dans les deux cas, y compris avec une IP propre pour le second cas |

Vérifier dans `audit_logs` que chaque scan a créé une ligne `public_scan` avec `details = {registration_id, ua_hash, timestamp}` et **aucune IP**.

Ce scénario est **à exécuter sur Supabase réel** : il couvre les effets de bord (Storage, RLS, transactions, audits) que les tests unitaires ne peuvent pas reproduire.
