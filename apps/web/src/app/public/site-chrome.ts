import { Component, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-site-header',
  imports: [RouterLink],
  template: `
<div class="topbar">
  <div class="container topbar-inner">
    <div class="row gap"><strong>Urgences 24h/24 : 25 36 12 32</strong><span>(+226) 25 36 15 64</span><span>contact&#64;saintcamillebf.net</span></div>
    <span>Secteur 23, 23 Ave Babanguida, Ouagadougou</span>
  </div>
</div>
<header class="site-header">
  <div class="container head-inner">
    <a routerLink="/" aria-label="Hôpital Saint Camille de Ouagadougou — accueil"><img src="images/logo.png" alt="Hôpital Saint Camille de Ouagadougou" class="logo" width="800" height="173"></a>
    <button type="button" class="menu-btn" [attr.aria-expanded]="open()" aria-controls="nav-principale" (click)="open.set(!open())">Menu</button>
    <nav id="nav-principale" aria-label="Navigation principale" class="nav" [class.open]="open()">
      <a routerLink="/" fragment="accueil">ACCUEIL</a>
      <a routerLink="/" fragment="apropos">À PROPOS</a>
      <a routerLink="/" fragment="services">NOS SERVICES</a>
      <a routerLink="/" fragment="contact">CONTACT</a>
    </nav>
    <div class="actions">
      <a class="btn btn-primary" routerLink="/rendez-vous">Prendre rendez-vous</a>
      <a class="btn btn-outline" routerLink="/connexion">Espace patient</a>
    </div>
  </div>
</header>`,
  styles: `
.topbar { background: var(--bordeaux); color: #fff; font-size: 13px; }
.topbar-inner { display: flex; flex-wrap: wrap; gap: 6px 24px; justify-content: space-between; padding-top: 8px; padding-bottom: 8px; }
.gap { gap: 6px 24px; }
.site-header { background: #fff; box-shadow: 0 2px 12px rgba(0,0,0,.07); position: sticky; top: 0; z-index: 20; }
.head-inner { display: flex; flex-wrap: wrap; gap: 12px 28px; align-items: center; justify-content: space-between; padding-top: 12px; padding-bottom: 12px; }
.logo { height: 52px; width: auto; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.actions .btn { padding: 9px 16px; font-size: 14px; }
.nav { display: flex; flex-wrap: wrap; gap: 4px 20px; font-weight: 700; font-size: 14px; letter-spacing: .02em; }
.nav a { color: var(--ink); text-decoration: none; padding: 10px 0; }
.nav a:hover { color: var(--red); }
.menu-btn { display: none; min-height: 44px; padding: 8px 14px; border: 2px solid var(--ink); border-radius: 6px; background: #fff; font-weight: 700; }
@media (max-width: 900px) {
  .menu-btn { display: inline-block; }
  .nav { display: none; flex-basis: 100%; flex-direction: column; }
  .nav.open { display: flex; }
  .logo { height: 42px; }
}`,
})
export class SiteHeader {
  readonly open = signal(false);
}

@Component({
  selector: 'app-site-footer',
  imports: [RouterLink],
  template: `
<footer class="foot">
  <div class="container foot-grid">
    <div class="stack"><img src="images/logo-mark.png" alt="Logo HOSCO" width="84" height="84" class="mark">
      <p>L’Hôpital Saint Camille de Ouagadougou offre des soins de qualité, fondés sur la compassion et la foi, avec une équipe dévouée et des équipements modernes.</p></div>
    <div class="col"><h3>Liens rapides</h3><a routerLink="/">Accueil</a><a routerLink="/" fragment="apropos">À propos de nous</a><a routerLink="/" fragment="services">Nos services</a><a routerLink="/" fragment="contact">Contactez nous</a><a routerLink="/connexion">Espace patient</a></div>
    <div class="col"><h3>Nos services</h3><span>Urgences</span><span>Pédiatrie</span><span>Médecine générale</span><span>Maternité</span><span>Laboratoire</span></div>
    <div class="col"><h3>Adresse de l'hôpital</h3><span>Centre de Santé Saint Camille, Secteur 23, 23 Ave Babanguida, Ouagadougou</span><h3 class="mt">Horaires</h3><span>Lundi – Dimanche : 24h/24</span></div>
  </div>
  <p class="container copy">© {{ year }} Hôpital Saint Camille de Ouagadougou – Tous droits réservés.</p>
</footer>`,
  styles: `
.foot { background: #111; color: #c9c7c7; padding-top: 56px; }
.foot-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 32px; padding-bottom: 32px; }
.mark { width: 84px; height: 84px; }
.col { display: flex; flex-direction: column; gap: 10px; }
.col h3 { color: #fff; font-size: 17px; margin-bottom: 4px; }
.col a { color: #ececec; text-decoration: none; }
.col a:hover { color: #fff; text-decoration: underline; }
.mt { margin-top: 10px; }
.copy { border-top: 1px solid #333; padding-top: 18px; padding-bottom: 18px; font-size: 13px; }`,
})
export class SiteFooter {
  readonly year = new Date().getFullYear();
}
