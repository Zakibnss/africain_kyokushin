# Rapport de conformité — Kyokushin Event Manager (Phase 9)

Périmètre : phases 1 à 8 livrées, finalisation Phase 9. Ce rapport enregistre l'état des tests, de la sécurité applicative, de la matrice RLS C.6 et des décisions prises face aux vulnérabilités npm connues.

> Aucune instance Supabase réelle n'est disponible dans ce dépôt. Les vérifications qui en dépendent sont explicitement marquées **à exécuter sur Supabase réel**. Le commit initial des phases 1-8 (`144cbff`, tag `v0.8.0-pre-deploy`) existe ; la Phase 9 est consignée dans le commit final tagué `v1.0.0-rc1`. Aucun déploiement en production ni push n'ont été effectués.

---

## 1. Matrice de conformité C.1 → C.10

| ID | Domaine | Statut | Preuve |
|---|---|---|---|
| **C.1** | Concurrence hébergement | **Exécuté localement (succès)** | `backend/tests/c1-accommodation-concurrency.test.ts` — 6 tests : `SELECT … FOR UPDATE`, surcapacité + rollback, `one_active_room_per_member`, remplacement dans la même transaction, refus de réduction sous l'occupation, conservation de l'historique. |
| **C.2** | Concurrence restauration | **Exécuté localement (succès)** | `backend/tests/c2-catering-concurrency.test.ts` — 4 tests : un seul `inserted=true`, aucun `SELECT` avant la RPC, DTO membre complet, fenêtre J-7/J+7. |
| **C.3** | Paiement collectif | **Exécuté localement (succès)** | `backend/tests/c3-collective-payment.test.ts` — 5 tests : total recalculé serveur, exclusions, doublons, pays unique, override admin. |
| **C.4** | Atomicité paiement individuel | **Exécuté localement (succès)** | `backend/tests/c4-individual-payment-atomicity.test.ts` — 4 tests : transaction + allocation atomiques, rollback, refus double paiement, override tracé. |
| **C.5** | Permissions 14 endpoints / 6 rôles | **Exécuté localement (succès)** | `backend/tests/c5-permissions.test.ts` — **43 tests standalone** (14×3 + 1), `supertest` sans base : 200 autorisés, 403 refusés, 401 sans JWT. |
| **C.6** | Matrice RLS au niveau base | Test statique **exécuté localement (succès)** ; validation dynamique **à exécuter sur Supabase réel** | `backend/tests/c6-rls-matrix.test.ts` — 5 tests : RLS sur 14 tables, policies/grants, bucket `receipts` privé, `SECURITY DEFINER` + `search_path=''` + `REVOKE`/`GRANT` sur `validate_meal`, absence de secrets, et présence de la mention « Supabase réel » dans le présent rapport. Procédure complète : [`TEST-PLAN.md`](TEST-PLAN.md) § 3. |
| **C.7** | QR : réutilisation et révocation | **Exécuté localement (succès)** | `backend/tests/c7-qr-reuse.test.ts` — 5 tests : PNG réutilisé sans régénération du token, `409 qr_png_missing`, révocation invalide le token et supprime le PNG, fiche publique sans montant, 404 neutre. Complément Storage **à exécuter sur Supabase réel**. |
| **C.8** | Reçus | **Exécuté localement (succès)** ; checklist Phase 6 **à exécuter sur Supabase réel** | `backend/tests/c8-receipts.test.ts` — 4 tests : reçus uniquement pour prestations payées, `no_payable_types`, transaction `cancelled` refusée, `receipt_already_issued` puis réémission `reissue=true`. Compléments Storage/PDF : `backend/tests/coverage-receipts.test.ts`. |
| **C.9** | Rapports financiers | **Exécuté localement (succès)** ; checklist Phase 8 **à exécuter sur Supabase réel** | `backend/tests/c9-report-consistency.test.ts` — 3 tests : transactions `validated` uniquement, `cancelled` exclu, `summary.total_remaining = expected - received` (négatif possible en cas de trop-perçu), lignes ≥ 0, arrondi DZD unique, filtres inconnus refusés. |
| **C.10** | Statuts de paiement | **Exécuté localement (succès)** ; checklist Phase 7 **à exécuter sur Supabase réel** | `backend/tests/c10-status-consistency.test.ts` — 5 tests : `computeTypeStatus`, `computeGlobalStatus`, `computePaymentTotals`, priorité des tarifs pays/rôle, matrice en 2 requêtes, interdiction de réimplémenter la règle. Source de vérité unique : `backend/src/modules/payments/payment-status.service.ts`. |

Commandes de référence : `npm test`, `npm run test:coverage`, `npm run typecheck`, `npm run build` (détails dans [`TEST-PLAN.md`](TEST-PLAN.md) § 1). La suite backend a été relancée intégralement pendant la Phase 9 : **12 fichiers, 96 tests au vert** avant ajout des tests de couverture (total final indiqué en § 6).

---

## 2. Checklist sécurité (code vérifié)

- [x] Validation Zod de toutes les variables d'environnement au démarrage (`src/config/env.ts`) ; refus si une variable manque.
- [x] Helmet : CSP stricte (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), HSTS en production uniquement, `frameguard: deny`.
- [x] CORS limité à `FRONTEND_URL`, `credentials: true`.
- [x] `express.json({ limit: '1mb' })` ; `X-Powered-By` désactivé.
- [x] Rate limits : global 100/min/IP, login 5/15 min/IP (succès non comptés), `/public` 30/min/IP, import 10/h/utilisateur ; réponses 429 neutres.
- [x] En-têtes complémentaires : `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`.
- [x] Rédaction des journaux (`src/utils/log.ts`) : Bearer, JWT, mots de passe, secrets, `SUPABASE_SERVICE_ROLE_KEY` et hashes 64 hex remplacés.
- [x] `errorHandler.ts` : erreurs Zod ⇒ 400 détaillé ; erreurs HTTP 4xx de `body-parser` (dont 413 au-delà de 1 Mo) ⇒ statut conservé sans message brut ; 5xx sans stack ni secret en production (stack en dev uniquement).
- [x] Tests de sécurité dédiés : en-têtes/CSP, CORS statique, HSTS en production, corps > 1 Mo, 4 limiteurs (login/public/import/global), redaction, 5xx sans stack (`backend/tests/security.test.ts`, `security-global-limit.test.ts`).
- [x] `SUPABASE_SERVICE_ROLE_KEY` et `DATABASE_URL` backend only ; `.env.example` à placeholders vides ; aucune clé exposée au frontend.
- [x] RLS activée sur les 14 tables métier ; aucun `DISABLE ROW LEVEL SECURITY` ni `SET ROLE` applicatif.
- [x] RPC `validate_meal` : `SECURITY DEFINER`, `search_path = ''`, `REVOKE ALL … FROM PUBLIC`, `GRANT EXECUTE … TO service_role`.
- [x] Buckets Storage `qr-codes` et `receipts` privés ; aucune policy `storage.objects` publique ; PDF par URL signée 1 h.
- [x] Aucun token QR en clair dans les logs ou audits ; révocation invalide le token et supprime le PNG.
- [x] Fiche publique : statuts uniquement, aucun montant, reçu, coordonnée ou note interne ; 404 neutre sur token invalide/révoqué.
- [x] Annulations logiques : transactions, reçus et affectations par `UPDATE` ; aucun `DELETE` applicatif sur ces entités.
- [ ] À valider sur l'environnement déployé : en-têtes HTTP réels, CORS effectif, rate limits sous charge, absence de stack dans les 5xx de production.
- [ ] À valider sur Supabase réel : policies RLS avec de vrais JWT (6 rôles), grants, accès Storage et privilèges RPC.

---

## 3. Matrice RLS C.6 — à exécuter sur Supabase réel

La partie statique de **C.6** est couverte par `backend/tests/c6-rls-matrix.test.ts` et passe localement. La partie dynamique doit être exécutée **à exécuter sur Supabase réel** sur un projet neuf, selon le [`TEST-PLAN.md`](TEST-PLAN.md) § 3. Requêtes de vérification à consigner avec la date et la référence du projet de test (sans secret) :

```sql
-- 1. RLS active sur les 14 tables métier
SELECT c.relname, c.relrowsecurity
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace
  AND c.relkind = 'r'
ORDER BY c.relname;
-- Attendu : relrowsecurity = true pour profiles, user_roles, countries, members,
-- accommodation_blocks, rooms, room_assignments, meal_distributions,
-- payment_types, payment_rates, payment_transactions, payment_allocations,
-- receipts, audit_logs.

-- 2. Policies et grants
SELECT schemaname, tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

SELECT table_name, privilege_type
FROM information_schema.role_table_grants
WHERE grantee = 'authenticated'
  AND table_schema = 'public'
ORDER BY table_name, privilege_type;

-- 3. RPC de restauration : service_role seul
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

-- 4. Storage privé
SELECT id, public FROM storage.buckets WHERE id IN ('qr-codes', 'receipts') ORDER BY id;
SELECT count(*) AS public_receipt_policies
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
  AND policyname ILIKE '%receipt%';
-- Attendu : qr-codes false, receipts false, 0 policy

-- 5. Comportement par rôle
SET ROLE anon;
SELECT count(*) AS anon_members FROM public.members;  -- 0 ligne ou refus
RESET ROLE;

SET ROLE authenticated;
SELECT count(*) AS authenticated_members FROM public.members;  -- lecture autorisée
RESET ROLE;

SET ROLE service_role;
SELECT count(*) AS service_role_payments FROM public.payment_transactions;  -- contournement RLS attendu
RESET ROLE;
```

Résultats attendus complémentaires via l'API : 401 pour `anon` sur les routes protégées, 403 pour les rôles non autorisés de la matrice C.5, 200 pour les rôles autorisés, 404 neutre sur un QR révoqué, aucun montant dans `/api/public/*`.

---

## 4. Vulnérabilités npm et décisions

`npm audit --json` dans `backend/` rapporte **6 vulnérabilités : 5 moderate, 1 high** (rapport brut : [`audit-backend.json`](audit-backend.json)). `npm audit fix --force` est **refusé** : les correctifs proposés sont des changements majeurs/downgrades (`archiver@7.0.1`, `exceljs@3.4.0`). `npm audit --json` dans `frontend/` rapporte **0 vulnérabilité** (rapport brut : [`audit-front.json`](audit-front.json)). `pdfkit@0.21.0` et `fontkit` ont été vérifiés spécifiquement : aucun avis applicable dans les versions installées.

| Package | Version installée | Sévérité | Origine | Décision | Justification / mitigation |
|---|---|---|---|---|---|
| `archiver` | 8.0.0 | moderate | direct, via `readdir-glob` → `minimatch` | **Conserver 8.0.0** ; refuser le downgrade 7.0.1 | Correctif proposé = downgrade majeur. Les ZIP sont générés à la volée à partir de noms de fichiers contrôlés (`{member_id}.png`, UUID), sans motif glob issu d'une entrée utilisateur. Limiter le nombre de membres par lot et surveiller une version 8 corrigée en amont. |
| `readdir-glob` | 3.0.0 | moderate | transitif (`archiver`), via `minimatch` | **Conserver** (transitif) | Aucun correctif direct ; suit la décision `archiver`. Aucune exposition de chemin utilisateur au moteur de glob. |
| `minimatch` | 10.2.6 | moderate | transitif (`readdir-glob`) — DoS par amplification `globparts` (GHSA-g3hv-75wg-m249) | **Conserver** (transitif) | Le backend n'évalue aucun pattern `minimatch` construit depuis une requête HTTP ; seul `archiver` l'utilise en interne sur des noms générés. |
| `exceljs` | 4.4.0 | moderate | direct, via `uuid` 8.3.2 | **Conserver 4.4.0** ; refuser le downgrade 3.4.0 | Correctif proposé = downgrade majeur avec perte de fonctionnalités (exports XLSX Phase 3/8). Le vecteur `uuid` concerne les appels v3/v5/v6 avec un buffer fourni, non utilisés ici. garde-fous en place : signature `PK`, 5 Mo, 2 000 lignes, timeout 15 s, `admin`/`member_manager` uniquement, rate-limit 10/h/utilisateur. |
| `uuid` | 8.3.2 | moderate | transitif (`exceljs`) — absence de vérification de bornes de buffer (GHSA-w5hq-g745-h8pq) | **Conserver** (transitif) | Même justification que `exceljs` ; aucune API sensible n'est appelée avec un buffer contrôlé par un utilisateur. |
| `xlsx` | 0.18.5 | **high** | direct — prototype pollution (GHSA-4r6h-8v6p-xvw6) et ReDoS (GHSA-5pgg-2g8v-p4x9) | **Accepter temporairement et documenter** ; `fixAvailable: false` | Aucun correctif proposé par npm. Usage limité au parsing backend de fichiers `.xlsx` uploadés par des comptes authentifiés et privilégiés, avec validation de signature, limite de taille/lignes, timeout de parsing et rate-limit. Plan de mitigation : migrer la lecture vers `exceljs` ou adopter une version corrigée distribuée hors registre npm après revue sécurité ; désactiver l'import si un nouveau vecteur exploitable est identifié. |

Les seules modifications de dépendances de la Phase 9 sont des **outils de développement** : `vitest`, `@vitest/coverage-v8`, `supertest` et `@types/supertest` dans `backend/`, `vitest` et `@vitest/coverage-v8` dans `frontend/`. Aucune dépendance d'exécution n'a été changée ; `npm audit fix --force` n'a pas été appliqué.

---

## 5. Dette technique

| Élément | État | Action recommandée |
|---|---|---|
| Avertissement Vitest : configuration ESM chargée en CommonJS | Bénin, observé localement | Renommer la config en `.mts` ou ajouter `"type": "module"` lors d'une maintenance dédiée ; ne pas bloquer la revue. |
| Binaire Rollup natif Windows parfois bloqué par la policy | Workaround connu : `@rollup/wasm-node@4.68.9` | Réappliquer temporairement le workaround si le build échoue, puis **restaurer** `package.json`/locks et vérifier `npm run build`. |
| `esbuild` postinstall bloqué par `allowScripts` | À surveiller | Contrôler que l'installation reste fonctionnelle ; ne pas activer les scripts npm globalement sans revue. |
| Aucun remote Git configuré | Constat | Ne pas pousser ; définir un remote et une politique de branches avant toute collaboration. |
| Aucune instance Supabase réelle dans ce dépôt | Bloquant pour C.6 dynamique et bout-en-bout | Créer un projet de validation neuf et consigner les preuves dans [`TEST-PLAN.md`](TEST-PLAN.md) § 3/§ 4. |
| Couverture des modules métier | Tests de couverture ajoutés en Phase 9 | Maintenir les seuils définis dans `backend/vitest.config.ts` et rejouer `npm run test:coverage` à chaque évolution. |

---

## 6. Résultats des validations locales (Phase 9)

| Commande | Résultat |
|---|---|
| `backend/` — `npm test` | **17 fichiers, 214 tests réussis** (C.1 → C.10, sécurité, couverture). |
| `backend/` — `npm run test:coverage` | **214 tests réussis**, seuils > 70 % respectés (voir tableau ci-dessous). |
| `backend/` — `npm run typecheck` | Réussi (`tsc --noEmit -p tsconfig.json`). |
| `backend/` — `npm run build` | Réussi (`tsc -p tsconfig.json` → `dist/`). |
| `frontend/` — `npm test` | **1 fichier, 4 tests réussis** (`apiMessage.test.ts`). |
| `frontend/` — `npm run test:coverage` | **4 tests réussis**, 100 % de couverture v8 sur `src/utils` (aucun seuil fixé sur les composants UI). |
| `frontend/` — `npm run typecheck` | Réussi (`tsc --noEmit`). |
| `frontend/` — `npm run build` | Réussi (`tsc --noEmit && vite build`) ; avertissements Zod/chunk > 500 kB bénins. |
| `backend/` — `npm audit --omit=dev` | 6 vulnérabilités de production (5 moderate, 1 high) : décisions au § 4. |
| `frontend/` — `npm audit --omit=dev` | `found 0 vulnerabilities`. |

Couverture v8 agrégée par module (seuils `71 %` sur statements/branches/functions/lines, vérifiés par `npm run test:coverage`) :

| Module | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `accommodation` | 97,11 % | 79,47 % | 99,14 % | 97,99 % |
| `catering` | 99,41 % | 82,52 % | 100 % | 100 % |
| `payments` | 89,79 % | 74,69 % | 92,30 % | 93,31 % |
| `receipts` | 91,51 % | 75,40 % | 93,93 % | 93,26 % |
| **Total (modules ciblés)** | **93,32 %** | **76,71 %** | **96,11 %** | **95,23 %** |

Le rendu PDF réel est couvert par `backend/tests/coverage-receipt-pdf.test.ts` : formatage DZD, reçu individuel/collectif, restes dus, filigrane d'annulation, pagination des participants et PDF combiné. Les tests de couverture n'utilisent ni base réelle ni réseau : `db.query`/`db.connect` sont simulés tout en exécutant le vrai `withTransaction`.

---

## 7. Conclusion

**prêt pour revue, pas de déploiement production**.

Les tests locaux C.1 → C.10, les tests de sécurité et les tests de couverture sont exécutés au vert (§ 6). La validation RLS dynamique **C.6**, les effets de bord Storage et le scénario complet restent **à exécuter sur Supabase réel**. Les vulnérabilités npm sont acceptées avec justification et mitigation documentées. Aucun déploiement ni push n'a été effectué. Le dépôt contient le commit initial `144cbff` (`v0.8.0-pre-deploy`) ; la livraison Phase 9 est consignée dans le commit final tagué `v1.0.0-rc1`.
