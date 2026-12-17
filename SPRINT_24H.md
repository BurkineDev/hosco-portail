# SPRINT 24 H — Espace patient HOSCO

Branche : `feature/patient-portal` · Base : `main` · Démarrage : 28/11/2026

## Avancement des lots

| Lot | Contenu | État | Validation |
|---|---|---|---|
| 00 | Audit, stack, plan, branche | ✅ Terminé | `docs/AUDIT.md`, `docs/DECISIONS.md` |
| 01 | Schéma PostgreSQL (20 entités + invitations, disponibilités, flags, paramètres, incidents), contraintes, index | ✅ Terminé | `database/migrations/0001_init.sql`, tests d'intégrité |
| 02 | Authentification (invitation, activation avec vérification d'identité, double facteur, réinitialisation, sessions, révocation), rôles, contrôle d'accès | ✅ Terminé | `security.test.ts`, `rate-limit.test.ts`, matrice `docs/SECURITY.md` |
| 03 | Interface Angular : site public (charte d'origine), tableau de bord patient, navigation ordinateur/smartphone, états de chargement/vides/erreurs, accessibilité | ✅ Terminé | Playwright + axe (aucune violation sérieuse) |
| 04 | Rendez-vous : service → praticien → créneau → confirmation, report, annulation, historique, 6 statuts, disponibilités, anti double réservation | ✅ Terminé | `booking.test.ts` (10 requêtes simultanées → 1 succès) |
| 05 | Documents et résultats : téléversement contrôlé, catégories, circuit brouillon → validation → publication, PDF par lien temporaire, notification générique, audit | ✅ Terminé | `e2e-scenario.test.ts` |
| 06 | Back-office : recherche patients autorisés, fiche, création/invitation, agenda, consultations, validation, comptes, permissions, historique | ✅ Terminé | Tests API + E2E navigateur |
| 07 | Pré-admission, consentements, factures/reçus (encaissement guichet), notifications internes + e-mail, messagerie sécurisée | ✅ Terminé (paiement en ligne, SMS, signature : **verrouillés** par flag) | Tests API |
| 08 | Tests unitaires, intégration, E2E, permissions, cloisonnement patients/établissements, téléversement, concurrence, responsive, dépendances, en-têtes | ✅ Terminé | 53 API + 7 Angular + 7 navigateur |
| 10 | **Ajout** : prise de rendez-vous sans compte depuis le site (code e-mail ou rappel), traitement par le secrétariat (rattachement / nouveau dossier / refus) | ✅ Terminé | `public-booking.test.ts` (13 tests) + E2E navigateur |
| 09 | Documentation, variables, sauvegarde/restauration, rollback, rapport | ✅ Terminé · préproduction : **configuration prête, déploiement en attente des comptes** | `docs/OPERATIONS.md`, `render.yaml`, `netlify.toml` |

## Rapport final

### Résumé exécutif
Le portail est fonctionnel de bout en bout en environnement de démonstration : un secrétaire crée un patient, le patient active son compte (code d'invitation + date de naissance + IPP), se connecte avec double facteur, prend rendez-vous ; le professionnel confirme, enregistre la consultation, dépose un document qui n'est publié qu'après validation ; le patient est notifié (message générique) et télécharge son PDF par lien temporaire. Un autre patient ne peut y accéder ni par l'interface, ni par l'API, ni avec un lien volé. Ce scénario est automatisé deux fois (API et navigateur Chrome).

### Fonctionnalités livrées
Voir tableau ci-dessus et `docs/SECURITY.md`. Quatre espaces : patient, professionnel, secrétariat, administration (sans accès médical).

### Fonctionnalités partielles ou reportées
- Paiement en ligne (Mobile Money/carte), SMS, signature électronique : désactivés et verrouillés (prérequis contractuels et réglementaires).
- Double facteur par application TOTP pour le personnel (le plugin le permet) — recommandé.
- Analyse antivirus des fichiers (ClamAV) avant production.
- Questionnaires médicaux personnalisés (seul le consentement d'admission est livré).
- Pages « À propos », « Services » détaillées et actualités du site public : la refonte couvre la page d'accueil complète.
- Export PDF des factures (affichage et statut livrés, reçu PDF à générer).

### Migrations
`0001_init.sql` — 31 tables, contraintes d'exclusion anti-chevauchement, CHECK de validation avant publication, journal d'audit en ajout seul.

### Résultats des tests
| Suite | Résultat |
|---|---|
| API (Vitest + Supertest, PostgreSQL réel) | 66 / 66 |
| Angular (Vitest) | 7 / 7 |
| Navigateur (Playwright, Chrome, axe-core) | 10 / 10 |
| `npm audit` (api, web, e2e) | 0 vulnérabilité |
| Build de production API + Angular | OK (bundle initial 81 ko compressé) |

### Anomalies identifiées et corrigées pendant le sprint
- Contraste insuffisant du sous-titre de l'en-tête (axe) → corrigé.
- Navigation mobile trop haute → grille deux colonnes.
- Limite OTP par IP trop stricte pour un réseau hospitalier partagé → seuils configurables, valeurs par défaut relevées.
- `esbuild` vulnérable (transitif, outil CLI) → forcé en version corrigée.

### Vérifications de sécurité
Voir `docs/SECURITY.md` (IDOR, jetons forgés/expirés, cloisonnement établissements, rôles, injection SQL, fichiers malveillants, CSRF, en-têtes, audit immuable).

### Préproduction
Démonstration en ligne : https://hosco-portail-demo.onrender.com (Render, plan gratuit, Francfort ; base gratuite expirant le 28/12/2026 ; scénario E2E navigateur 7/7 passé en ligne). Préproduction cible (Neon + R2) : voir `docs/OPERATIONS.md`.

### Instructions de démonstration
Voir `README.md` (comptes fictifs, boîte d'envoi de démo, code d'invitation).

### Prérequis réglementaires (Burkina Faso) — à valider par l'établissement
- Déclaration/autorisation auprès de la **CIL** (Commission de l'Informatique et des Libertés) pour le traitement de données de santé (loi n° 001-2021/AN).
- Désignation d'un référent protection des données ; registre des traitements ; politique de confidentialité et conditions d'utilisation à faire valider juridiquement.
- Choix d'un hébergeur offrant les garanties requises pour les données de santé ; contrat de sous-traitance.
- Procédure de gestion des violations de données.

### Recommandations pour le sprint suivant
1. Déployer la préproduction et faire tester par le secrétariat et deux médecins.
2. TOTP pour le personnel, ClamAV, export PDF des reçus.
3. Paiement Mobile Money (après contrats) derrière son flag.
4. Pages publiques complémentaires et actualités.
5. Tests de charge et exercice de restauration documenté.

### Retours de validation (17/12/2026, Arnaud) — traités
- **Services** : les 15 départements réels de l'hôpital (contenu de saintcamillebf.net) ont chacun leur page `/services/:slug` — description, spécialités et expertises, chef de service, équipe, horaires — avec « Prendre un rendez-vous » qui ouvre la réservation directement sur ce service. Les services réservables en ligne sont exactement ceux du site (laboratoire, pharmacie, service social et aumônerie : sans rendez-vous, avec les modalités d'accès).
- **Connexion sur iPhone** : l'écran de connexion (et mot de passe oublié) garde l'en-tête et le menu du site ; le parcours d'activation garde un retour au site.
- **En-tête** : une seule ligne sur smartphone (logo, Rendez-vous, Espace patient, menu) ; dans l'espace patient, « Prendre rendez-vous » et « Profil » sont en évidence en haut de chaque page.
