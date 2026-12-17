# Registre des décisions techniques

| # | Décision | Raison | Alternatives écartées |
|---|---|---|---|
| D01 | Application dédiée hors WordPress | Données de santé, contrôle d'accès serveur, audit : hors de portée d'Elementor sans risque | Plugin WordPress « espace membre » |
| D02 | Angular 22 (frontend) | Demande du commanditaire ; composants autonomes + signaux, chargement différé par espace | — |
| D03 | API Express 5 + TypeScript + Zod | Simple, testable, validation stricte des entrées à chaque route | NestJS (plus lourd pour un sprint 24 h) |
| D04 | PostgreSQL + migrations SQL versionnées (`/database/migrations`) | Contraintes d'exclusion (`btree_gist`), CHECK, déclencheurs impossibles à exprimer proprement via un ORM | Migrations générées par drizzle-kit |
| D05 | Drizzle ORM pour les requêtes | Requêtes paramétrées (anti-injection), typage, indépendance fournisseur (doctrine WendTech) | Prisma |
| D06 | Neon (préprod/prod) | Doctrine d'infrastructure : nouveaux projets sur Neon, un projet par application (`hosco-preprod`, `hosco-production`) | Supabase (réservé aux projets historiques) |
| D07 | Better Auth, inscription désactivée | Comptes créés par invitation (patients) ou par l'admin (personnel) ; sessions httpOnly ; plugin double facteur | Auth maison, Auth.js |
| D08 | Double facteur par code e-mail pour tous | Aucun SMS (désactivé) ; TOTP possible plus tard via le même plugin | SMS (prérequis contractuels non remplis) |
| D09 | Anti double réservation par contrainte `EXCLUDE USING gist` | Garantie transactionnelle en base, même sous forte concurrence (testé : 10 requêtes simultanées → 1 succès) | Verrou applicatif, `SELECT … FOR UPDATE` |
| D10 | Droits d'accès praticien → patient explicites (`patient_access_grants`) | Moindre privilège : un praticien ne voit que les patients liés (rendez-vous, équipe de soins, délégation) | Accès à tout l'établissement |
| D11 | Réponse 404 (et non 403) sur les ressources d'autrui | Ne pas révéler l'existence d'un dossier | — |
| D12 | Chiffrement applicatif AES-256-GCM des notes, constantes, résultats, messages et fichiers | Données sensibles illisibles même avec un accès brut à la base ou au stockage | Chiffrement disque seul |
| D13 | Téléchargements par jeton HMAC (5 min) lié à l'utilisateur + revérification des droits | Pas d'URL permanente ; un lien volé est inutilisable par un autre compte | URL présignées R2 directes |
| D14 | Circuit documentaire imposé : brouillon → à valider → validé → publié | Exigence « jamais de publication sans validation », doublée d'une contrainte CHECK en base | — |
| D15 | Journal d'audit en ajout seul (déclencheur PostgreSQL) | Intégrité des traces ; aucune donnée médicale dans `metadata` | Journal applicatif modifiable |
| D16 | Notifications génériques (« Un nouveau document est disponible ») | Aucune donnée médicale dans les e-mails/notifications | — |
| D17 | Cloisonnement par établissement (`organization_id` partout) | Prépare le multi-établissements ; testé avec un second établissement fictif | Base par établissement |
| D18 | Feature flags en base ; paiement en ligne, SMS, signature électronique **verrouillés** | Prérequis contractuels/réglementaires non satisfaits ; impossible à activer depuis l'interface | — |
| D19 | Fuseau unique Africa/Ouagadougou (UTC+0) | Pas d'heure d'été ; créneaux stockés en UTC | — |
| D20 | Limites par IP modérées (10 connexions / 15 min) | Le réseau de l'hôpital peut partager une IP publique ; verrouillage par compte assuré par le plugin double facteur | Limites très strictes (bloqueraient tout un service) |
| D21 | Rendez-vous sans compte : dossier « provisoire » + rattachement par le secrétariat | Jamais de fusion automatique avec un dossier existant (pas d'usurpation, aucune fuite sur l'existence d'un patient) ; créneau protégé par la même contrainte d'exclusion | Création directe d'un compte ; fusion automatique par nom/date |
| D22 | Vérification par code e-mail OU rappel téléphonique | Beaucoup de patients sans e-mail ; SMS verrouillé | Code SMS (prérequis non remplis) |
| D23 | Services = départements réels du site saintcamillebf.net (15), une page par service | Retour d'Arnaud : la section « Nos services » ne correspondait pas aux services de la prise de rendez-vous. Même slug côté site et côté base ; synchronisation idempotente au démarrage (`syncServiceCatalog`) ; l'ancien service « Cardiologie » est fondu dans « Médecine spécialisée I » et désactivé (historique conservé) | Garder une liste marketing séparée des services réservables |
| D24 | En-tête unique sur une ligne, y compris sur les écrans de connexion | Retour d'Arnaud : la page de connexion était un cul-de-sac sur iPhone ; « Rendez-vous » et « Espace patient » visibles partout sauf dans le parcours d'activation (en-tête réduit : logo + retour au site) | Bouton retour seul |
