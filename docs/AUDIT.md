# LOT 00 — Audit initial

## Site existant (saintcamillebf.net)

- **CMS** : WordPress, constructeur Elementor (+ Elementor Pro, Royal Elementor Addons), thème Divi, WPForms Lite.
- **Charte** : Montserrat (400 → 800) ; couleurs globales Elementor `primary #FF0303`, `accent #7B0D0D`, `secondary #54595F`, `text #7A7A7A`.
- **Contenu** : une page d'accueil longue (héros, à propos, 6 services, méthodologie, « pourquoi nous », chiffres, contact, réseaux sociaux, pied de page).
- **Constats** : compteurs à « 0 » ; contradiction « +59 ans » / « plus de 15 ans » ; liens « Lire plus » factices ; carte Google en iframe ; formulaire de contact sans avertissement sur les données de santé.
- **Authentification / données patients** : aucune. Pas de dépôt Git fourni pour le site actuel.

## Conséquence d'architecture

Un portail médical (authentification forte, données de santé, journal d'audit, workflows) ne peut pas reposer sur WordPress/Elementor sans risque disproportionné. Décision : **application dédiée** (Angular + API Node/PostgreSQL) qui **reprend la charte et le contenu** du site, déployable sur un sous-domaine (`portail.saintcamillebf.net`) ou en remplacement complet du site.
Le site WordPress actuel n'est pas modifié : aucune régression possible sur l'existant.

## État initial des tests

Aucun test existant (pas de dépôt). Le socle de tests est créé dans ce sprint.

## Plan d'implémentation

Voir `SPRINT_24H.md` (ordre des lots, dépendances, critères d'acceptation).
