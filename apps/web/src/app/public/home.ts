import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SiteHeader, SiteFooter } from './site-chrome';

@Component({
  selector: 'app-home',
  imports: [RouterLink, SiteHeader, SiteFooter],
  styleUrl: './home.css',
  template: `
<app-site-header />
<main id="contenu">
  <section id="accueil" class="hero">
    <div class="container two-col">
      <div class="stack hero-text">
        <p class="eyebrow">Bienvenue à l'hôpital Saint Camille</p>
        <h1>Des soins de <span class="accent">qualité</span> pour votre santé</h1>
        <p class="lead">À l’Hôpital Saint Camille de Ouagadougou, nous vous accompagnons avec cœur et expertise.</p>
        <div class="row">
          <a class="btn btn-primary" routerLink="/rendez-vous">Prendre rendez-vous</a>
          <a class="btn btn-outline" href="tel:+22625361232">25 36 12 32</a>
        </div>
        <div class="mini-cards">
          <div class="mini-card"><span class="icon-dot" aria-hidden="true">+</span><div><h3>Soins d’urgence</h3><p>Une prise en charge rapide et efficace, disponible 24/7</p></div></div>
          <div class="mini-card"><span class="icon-dot" aria-hidden="true">✓</span><div><h3>Consultations spécialisées</h3><p>Des médecins experts pour tous vos besoins de santé</p></div></div>
        </div>
      </div>
      <div class="hero-photos">
        <img src="images/dsc22.jpg" alt="Technicien du laboratoire de l'hôpital" width="600" height="800" fetchpriority="high">
        <img src="images/dsc63.jpg" alt="Chapelle de l'Hôpital Saint Camille" width="750" height="800" loading="lazy" class="offset">
        <div class="years"><strong>+59</strong><span>Ans d’expérience</span></div>
      </div>
    </div>
  </section>

  <section id="apropos" class="section">
    <div class="container two-col">
      <img src="images/dsc_0159.jpg" alt="Bâtiments de l'Hôpital Saint Camille" class="photo" loading="lazy" width="1600" height="1067">
      <div class="stack">
        <p class="eyebrow">À propos de nous</p>
        <h2 class="h2">Nous sommes l’Hôpital Saint Camille, dédié à votre bien-être</h2>
        <p>Fondé sur les valeurs de compassion et de foi, l’Hôpital Saint Camille de Ouagadougou offre des soins de qualité à tous, avec une équipe dévouée et des équipements modernes.</p>
        <blockquote class="motto">« Soigner avec amour, guérir avec foi »</blockquote>
      </div>
    </div>
  </section>

  <section id="services" class="section soft">
    <div class="container stack gap-lg">
      <div class="row between"><div><p class="eyebrow">Nos services</p><h2 class="h2">Nos services pour la santé</h2></div>
        <a class="btn btn-primary" routerLink="/rendez-vous">Prendre rendez-vous</a></div>
      <div class="grid services">
        @for (s of services; track s.title) {
          <article class="service">
            <img [src]="'images/' + s.img" [alt]="s.alt" loading="lazy" width="1600" height="1067">
            <div class="service-body"><h3>{{ s.title }}</h3><p>{{ s.text }}</p></div>
          </article>
        }
      </div>
    </div>
  </section>

  <section class="section dark-band">
    <div class="container two-col">
      <div class="stack">
        <p class="eyebrow light">Notre méthodologie</p>
        <h2 class="h2 white">Notre approche pour des soins de qualité</h2>
        <p class="light-text">À l’Hôpital Saint Camille, nous combinons expertise médicale, compassion et technologies modernes pour offrir des soins adaptés à chaque patient. Notre priorité est de vous garantir une prise en charge humaine et efficace.</p>
        <ol class="method">
          <li><span>01</span><div><h3>Écoute et diagnostic</h3><p>Nous commençons par comprendre vos besoins pour un diagnostic précis.</p></div></li>
          <li><span>02</span><div><h3>Soins personnalisés</h3><p>Des traitements adaptés à chaque patient, avec une approche humaine.</p></div></li>
          <li><span>03</span><div><h3>Suivi et prévention</h3><p>Un accompagnement continu pour votre santé à long terme.</p></div></li>
        </ol>
      </div>
      <img src="images/dsc_0078.jpg" alt="Échographie réalisée par une praticienne" class="photo" loading="lazy" width="1600" height="1067">
    </div>
  </section>

  <section class="section">
    <div class="container two-col">
      <img src="images/dsc_0035.jpg" alt="Analyse au microscope au laboratoire" class="photo" loading="lazy" width="1600" height="1067">
      <div class="stack">
        <h2 class="h2">Pourquoi choisir l’Hôpital Saint Camille ?</h2>
        <div class="why"><h3>Soins accessibles</h3><p>Des services pour tous, avec une attention aux plus vulnérables.</p></div>
        <div class="why"><h3>Équipe dévouée</h3><p>Nos soignants sont passionnés et expérimentés.</p></div>
      </div>
    </div>
  </section>

  <section id="espace-patient" class="section soft">
    <div class="container two-col">
      <div class="stack">
        <p class="eyebrow">Espace patient en ligne</p>
        <h2 class="h2">Votre parcours de soins, accessible partout</h2>
        <p>Prenez rendez-vous, consultez vos documents et résultats validés par votre médecin, téléchargez vos ordonnances et vos factures, et échangez en toute sécurité avec l’équipe soignante.</p>
        <p class="muted">Pas encore de compte ? Vous pouvez <a routerLink="/rendez-vous">prendre rendez-vous sans compte</a>. Votre espace patient est créé par le secrétariat : vous recevez un code d’invitation pour l’activer.</p>
        <div class="row">
          <a class="btn btn-primary" routerLink="/connexion">Accéder à mon espace</a>
          <a class="btn btn-outline" routerLink="/espace-patient/activer">Activer mon compte</a>
        </div>
      </div>
      <div class="grid features">
        @for (f of features; track f.t) {
          <div class="feature"><span class="dot" aria-hidden="true"></span><h3>{{ f.t }}</h3><p>{{ f.d }}</p></div>
        }
      </div>
    </div>
  </section>

  <section class="cta">
    <div class="container row between">
      <div><h2>Besoin de soins ? Contactez-nous dès maintenant</h2><p>Prenez un rendez-vous ou appelez-nous pour toute urgence. Nous sommes là pour vous.</p></div>
      <a class="btn cta-btn" routerLink="/rendez-vous">Prendre un rendez-vous</a>
    </div>
  </section>

  <section id="contact" class="section">
    <div class="container two-col top">
      <div class="stack">
        <p class="eyebrow">Retrouvez-nous dès maintenant</p>
        <h2 class="h2">Nos établissements</h2>
        <p>L’Hôpital Saint Camille de Ouagadougou (HOSCO) vous accueille au cœur de la capitale burkinabè. Nos équipes sont à votre disposition pour toute urgence, consultation ou prise de rendez-vous.</p>
        <div class="address card-soft">
          <h3>Adresse principale – Ouagadougou</h3>
          <p>Centre de Santé Saint Camille, Secteur 23, 23 Ave Babanguida, Ouagadougou, Burkina Faso</p>
          <p class="strong">(+226) 25 36 15 64 · contact&#64;saintcamillebf.net</p>
          <a href="https://maps.google.com/?q=Centre%20de%20Sant%C3%A9%20Saint%20Camille%20Ouagadougou" target="_blank" rel="noopener">Voir sur Google Maps</a>
        </div>
      </div>
      <div class="card-soft stack">
        <h2 class="h3">Contactez-nous</h2>
        <p>Pour une question administrative, écrivez-nous à <a href="mailto:contact@saintcamillebf.net">contact&#64;saintcamillebf.net</a> ou appelez le (+226) 25 36 15 64.</p>
        <p class="alert alert-urgent">Ne transmettez aucune information médicale par e-mail. Pour échanger avec l’équipe soignante, utilisez la messagerie sécurisée de l’espace patient.</p>
        <div class="row"><a class="btn btn-primary" routerLink="/connexion">Espace patient</a></div>
        <h3 class="h3 mt">Suivez-nous</h3>
        <p>Suivez l’actualité de l’hôpital, les campagnes de santé et conseils médicaux sur nos réseaux sociaux.</p>
      </div>
    </div>
  </section>
</main>
<app-site-footer />
`,
})
export class Home {
  readonly services = [
    { title: 'ÉCOUTE ET DIAGNOSTIC', text: 'Nous commençons par comprendre vos besoins pour un diagnostic précis.', img: 'dsc_0022.jpg', alt: 'Technicien au laboratoire' },
    { title: 'URGENCES MÉDICALES', text: 'Un service disponible 24h/24 pour assurer une prise en charge rapide et efficace des cas critiques.', img: 'dsc_0159.jpg', alt: 'Bâtiments de l’hôpital' },
    { title: 'CONSULTATIONS SPÉCIALISÉES', text: 'Des médecins experts à votre écoute : pédiatrie, gynécologie, cardiologie, etc.', img: 'dsc_0078.jpg', alt: 'Consultation avec échographie' },
    { title: 'LABORATOIRE ET ANALYSES', text: 'Des équipements de pointe pour des examens fiables et rapides, appuyés par une équipe qualifiée.', img: 'dsc_0035.jpg', alt: 'Analyse au microscope' },
    { title: 'IMAGERIE MÉDICALE', text: 'Radiologie, échographie, scanner… pour une vision claire de votre santé.', img: 'dsc_0088.jpg', alt: 'Appareil d’IRM' },
    { title: 'PHARMACIE HOSPITALIÈRE', text: 'Un large stock de médicaments essentiels directement sur place, au service des patients.', img: 'dsc22.jpg', alt: 'Personnel de l’hôpital' },
  ];
  readonly features = [
    { t: 'Rendez-vous en ligne', d: 'Choisissez le service, le médecin et le créneau.' },
    { t: 'Documents médicaux', d: 'Comptes rendus publiés après validation.' },
    { t: 'Résultats d’analyses', d: 'Disponibles une fois validés.' },
    { t: 'Ordonnances', d: 'Téléchargement sécurisé au format PDF.' },
    { t: 'Factures et reçus', d: 'Historique de vos factures.' },
    { t: 'Messagerie sécurisée', d: 'Hors urgences : appelez le 25 36 12 32.' },
  ];
}
