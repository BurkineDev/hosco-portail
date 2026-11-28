# Sécurité

## Matrice des permissions (appliquée côté serveur — `apps/api/src/lib/access.ts`)

| Permission | Patient | Professionnel | Secrétariat | Admin technique |
|---|---|---|---|---|
| Ses rendez-vous, documents **publiés**, résultats **publiés**, factures | Propres données | — | — | Non |
| Prendre / annuler / reporter un rendez-vous | Propres | Ses rendez-vous | Établissement | Non |
| Gérer les disponibilités | — | Les siennes | Tous les praticiens | Non |
| Créer un patient, inviter | — | — | Oui | Non |
| Données administratives d'un patient | — | Patients autorisés | Établissement | Non |
| Dossier médical (consultations, documents, résultats) | Publié seulement | **Patients autorisés** | **Non** | **Non** |
| Enregistrer une consultation, déposer un document | — | Patients autorisés | Non | Non |
| Valider / publier un document ou un résultat | — | Habilités (`can_validate`) | Non | Non |
| Pré-admissions, factures | Les siennes | — | Oui | Non |
| Messagerie | Avec son équipe de soins | Ses conversations | Conversations « secrétariat » | Non |
| Utilisateurs, services, flags, conservation, incidents | — | — | — | Oui |
| Journal d'audit | — | Ses propres actions | — | Métadonnées, patients pseudonymisés |

« Patients autorisés » = droit actif dans `patient_access_grants` (rendez-vous, équipe de soins, délégation ; expirable, révocable), **et** même établissement.

## Mesures (exigences non négociables du sprint)

| Exigence | Mise en œuvre |
|---|---|
| Chiffrement des communications | HTTPS imposé par l'hébergeur ; HSTS en production ; cookies `Secure` |
| Chiffrement au repos | AES-256-GCM applicatif (notes, constantes, conclusions, résultats, messages, fichiers) + chiffrement disque Neon/R2 |
| Contrôles côté serveur | Middlewares `requireAuth` / `requirePermission` / `assertPractitionerAccess` ; identifiant patient toujours tiré de la session |
| Moindre privilège | Matrice ci-dessus ; admin sans accès médical ; secrétariat sans accès médical |
| Stockage privé, liens temporaires | Clés de stockage aléatoires, jamais exposées ; jeton HMAC 5 min lié à l'utilisateur ; revérification au téléchargement |
| Limitation des tentatives | Better Auth (connexion, OTP, réinitialisation) + `express-rate-limit` (activation, API) ; verrouillage du second facteur après échecs |
| Validation des entrées | Zod sur chaque corps/paramètre ; UUID stricts ; tailles maximales |
| Injections SQL / XSS | Requêtes paramétrées (Drizzle) ; Angular échappe toutes les interpolations ; CSP `default-src 'none'` sur l'API ; `nosniff` |
| Fichiers | Type réel par signature binaire (PDF/JPG/PNG), refus des PDF actifs (JavaScript, Launch, fichiers embarqués), taille max, empreinte SHA-256 vérifiée au téléchargement |
| Journalisation des accès médicaux | `audit_logs` (ajout seul, déclencheur) : lecture de dossier, liens, téléchargements, validations, publications, refus |
| Pas de données médicales dans logs/e-mails/SMS | Logs Pino sans corps de requête + champs masqués ; e-mails génériques ; SMS désactivés |
| Secrets | Variables d'environnement validées au démarrage ; `.env` ignoré par Git ; jamais affichés |
| Révocation des sessions | Par l'utilisateur (autres appareils), par l'admin, automatique à la désactivation et à la réinitialisation du mot de passe |
| CSRF | Cookies `SameSite=Lax` + refus des écritures dont l'en-tête `Origin` n'est pas l'application |
| Conservation configurable | Paramètres `retention.*` (admin) appliqués par la tâche de maintenance |

## Vérifications effectuées

- `npm audit` : 0 vulnérabilité (API, web, e2e) — un `esbuild` transitif de `drizzle-kit` (outil CLI non exécuté) est forcé en version corrigée via `overrides`.
- Tests IDOR, jetons forgés/expirés/détournés, cloisonnement établissements, rôles, injection, fichiers malveillants, concurrence, CSRF, en-têtes : voir `apps/api/test/security.test.ts`.
- Accessibilité : axe-core (WCAG 2 A/AA) sans violation sérieuse ni critique sur le site et l'espace patient.

## Limites connues

- Le second facteur repose sur l'e-mail : une messagerie compromise affaiblit la protection. TOTP (application d'authentification) recommandé pour le personnel au sprint suivant.
- Pas encore d'analyse antivirus des fichiers (ClamAV) : prévue avant production.
- Les limites par IP lisent `X-Forwarded-For` : l'API doit être déployée derrière un proxy qui réécrit cet en-tête (Render, Fly, Nginx).
