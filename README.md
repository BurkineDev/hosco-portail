# HOSCO Portail — Hôpital Saint Camille de Ouagadougou

Refonte du site public et **espace patient** sécurisé : patients, professionnels de santé, secrétariat et administration technique.

| Brique | Technologie |
|---|---|
| Frontend | Angular 22 (composants autonomes, signaux, chargement différé), charte du site saintcamillebf.net |
| API | Node.js 22, Express 5, TypeScript, Zod |
| Authentification | Better Auth — sessions httpOnly, double facteur par e-mail, limitation des tentatives |
| Base de données | PostgreSQL 16 (Neon en préproduction/production), Drizzle ORM, migrations SQL versionnées |
| Fichiers | Stockage privé chiffré (AES-256-GCM) — disque local en dev, Cloudflare R2 en préprod/prod |
| Tests | Vitest + Supertest (API), Vitest (Angular), Playwright + axe-core (navigateur) |

## Démarrage local

Prérequis : Node 22, PostgreSQL 16.

```bash
# 1. API
cd apps/api
cp .env.example .env        # renseigner AUTH_SECRET et DATA_ENCRYPTION_KEY (voir commentaires)
npm ci
npm run db:migrate
DEMO_MODE=true npm run db:seed   # données 100 % fictives
npm run dev                  # http://localhost:3000

# 2. Frontend (proxy /api → :3000)
cd apps/web
npm ci
npm start                    # http://localhost:4200
```

### Comptes de démonstration (fictifs)

Mot de passe commun : `Demo-HOSCO-2026`. Le code de vérification envoyé à chaque connexion est lisible dans la boîte d'envoi de démo : `GET /api/dev/mailbox` (uniquement si `DEMO_MODE=true`).

| Rôle | E-mail |
|---|---|
| Patiente | awa.ouedraogo@demo.hosco.bf |
| Patient | moussa.ilboudo@demo.hosco.bf |
| Cardiologue (valideur) | dr.kabore@demo.hosco.bf |
| Généraliste (valideuse) | dr.traore@demo.hosco.bf |
| Généraliste (non valideur) | dr.zongo@demo.hosco.bf |
| Secrétariat | secretariat@demo.hosco.bf |
| Administration technique | admin@demo.hosco.bf |

Activation d'un compte : Fatimata Sanou — code `HOSCO-DEMO-2026`, née le 20/11/1981, IPP `IPP-000003`.

## Tests

```bash
cd apps/api && npm test                 # 53 tests : E2E API, cloisonnement, concurrence, sécurité
cd apps/web && npx ng test --watch=false
cd e2e && npm test                      # navigateur (API + Angular démarrés, DEMO_MODE=true)
```

## Documentation

- [SPRINT_24H.md](SPRINT_24H.md) — avancement des lots et rapport final
- [docs/DECISIONS.md](docs/DECISIONS.md) — registre des décisions techniques
- [docs/SECURITY.md](docs/SECURITY.md) — matrice des permissions et mesures de sécurité
- [docs/OPERATIONS.md](docs/OPERATIONS.md) — variables d'environnement, déploiement, sauvegarde, restauration, rollback
- [docs/AUDIT.md](docs/AUDIT.md) — audit initial (LOT 00)

> Aucune donnée médicale réelle ne doit être utilisée hors production.
