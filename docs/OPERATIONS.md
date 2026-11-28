# Exploitation

## Variables d'environnement (API)

Voir `apps/api/.env.example` (commentée). Validation stricte au démarrage : l'API refuse de démarrer si une variable est absente ou invalide, sans afficher les valeurs.

| Variable | Obligatoire | Rôle |
|---|---|---|
| `DATABASE_URL` | oui | PostgreSQL (`?sslmode=require` sur Neon) |
| `APP_URL` / `API_URL` | oui | Origine autorisée (CORS, CSRF), liens e-mails |
| `AUTH_SECRET` | oui | Signature des sessions, jetons de téléchargement, empreintes des codes d'invitation |
| `DATA_ENCRYPTION_KEY` | oui | Clé AES-256 des données médicales — **à sauvegarder séparément** |
| `STORAGE_DRIVER` + `R2_*` | prod | Stockage privé des documents |
| `MAIL_DRIVER` + `RESEND_API_KEY` | prod | Envoi des e-mails génériques |
| `DEMO_MODE` | non | `true` uniquement en démo (refusé en production) |

Frontend : aucune variable ; il appelle `/api` en même origine (proxy de l'hébergeur).

## Déploiement de préproduction (proposé)

```
Navigateur ──► Netlify (Angular, apps/web/dist/web/browser)
                 └── /api/*  ──proxy──►  Render (API Node, apps/api)
                                            ├── Neon PostgreSQL  (hosco-preprod)
                                            └── Cloudflare R2    (hosco-documents-preprod)
```

Le proxy `/api` garde l'API sur la même origine que le site : cookies `SameSite=Lax` sans configuration inter-domaines. Fichiers fournis : `netlify.toml` (racine), `render.yaml` (blueprint).

1. Neon : créer le projet `hosco-preprod` (région la plus proche, ex. `aws-eu-central-1`), récupérer l'URL.
2. Render : appliquer `render.yaml`, renseigner les secrets (`DATABASE_URL`, `AUTH_SECRET`, `DATA_ENCRYPTION_KEY`, `R2_*`), puis lancer `npm run db:migrate` et, en démo uniquement, `npm run db:seed`.
3. Netlify : base `apps/web`, build `npm run build`, publication `dist/web/browser` ; remplacer l'URL de l'API dans `netlify.toml`.
4. Vérifier : `GET /api/health`, connexion d'un compte de démo, scénario E2E (`cd e2e && BASE_URL=https://… npm test`).

## Migrations

`npm run db:migrate` applique dans l'ordre les fichiers `database/migrations/NNNN_*.sql` non encore appliqués (table `schema_migrations`, verrou consultatif, une transaction par fichier). Toujours **ajouter** une migration, jamais modifier une migration appliquée.

## Sauvegarde

- **Base** : Neon conserve un historique (point-in-time restore) selon le plan ; en complément, export quotidien chiffré :
  `pg_dump "$DATABASE_URL" -Fc -f hosco-$(date +%F).dump && age -r <clé-publique> hosco-*.dump > hosco-$(date +%F).dump.age`
  À stocker hors du fournisseur principal (ex. second bucket R2 avec verrouillage d'objets), rétention 30 jours.
- **Documents** : bucket R2 avec versionnement ; les fichiers sont déjà chiffrés par l'application.
- **Clés** : `DATA_ENCRYPTION_KEY` et `AUTH_SECRET` dans un coffre (Bitwarden/1Password organisation) avec au moins deux détenteurs. Sans `DATA_ENCRYPTION_KEY`, les sauvegardes sont inexploitables.

## Restauration

1. Créer une branche Neon depuis le point de restauration voulu (ou `pg_restore -d "$NEW_URL" --no-owner hosco-AAAA-MM-JJ.dump`).
2. Pointer `DATABASE_URL` de l'API vers la base restaurée ; redémarrer.
3. Vérifier `GET /api/admin/health`, un téléchargement de document, la présence des dernières entrées d'audit.
4. Tester la restauration **au moins une fois par trimestre** et consigner le résultat comme incident « exercice ».

## Rollback

- **Application** : Render et Netlify conservent les déploiements précédents → « Rollback to this deploy ».
- **Base** : les migrations sont additives. En cas de migration défaillante, restaurer la branche Neon créée juste avant (`neonctl branches create --name pre-deploy-AAAAMMJJ`), puis redéployer la version précédente de l'API.
- Procédure : 1) geler les déploiements, 2) rollback frontend + API, 3) si nécessaire bascule de la base sur la branche pré-déploiement, 4) déclarer l'incident dans l'administration, 5) post-mortem.

## Conservation des données

Paramètres modifiables par l'administration (`/admin/configuration`) : notifications (365 j), sessions expirées (7 j), journal d'audit (3650 j, purge réservée au propriétaire de la base, le journal étant en ajout seul pour l'application). La tâche de maintenance (toutes les 6 h) expire les ordonnances et invitations, et purge selon ces paramètres.
