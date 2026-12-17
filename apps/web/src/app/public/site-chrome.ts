import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService, HOME_BY_ROLE } from '../core/auth';
import { HOSPITAL_SERVICES } from './services.data';

/**
 * En-tête du site public, aussi utilisé sur les écrans de connexion.
 * « Rendez-vous » et « Espace patient » restent visibles sur une seule ligne, y compris sur smartphone ;
 * la variante `minimal` (parcours d'activation) garde seulement le logo et le retour au site.
 */
@Component({
  selector: 'app-site-header',
  imports: [RouterLink, RouterLinkActive],
  template: `
@if (!minimal()) {
<div class="topbar">
  <div class="container topbar-inner">
    <ul class="info">
      <li class="urgent"><span class="lbl">Urgences 24h/24</span> <a href="tel:+22625361232">25 36 12 32</a></li>
      <li class="std"><span class="lbl">Standard</span> <a href="tel:+22625361564">(+226) 25 36 15 64</a></li>
      <li class="email"><a href="mailto:contact@saintcamillebf.net">contact&#64;saintcamillebf.net</a></li>
    </ul>
    <span class="address">Secteur 23, 23 Ave Babanguida, Ouagadougou</span>
  </div>
</div>
}
<header class="site-header">
  <div class="container head-inner">
    <a routerLink="/" class="brand" aria-label="Hôpital Saint Camille de Ouagadougou — accueil">
      <img src="images/logo.png" alt="Hôpital Saint Camille de Ouagadougou" class="logo" width="800" height="173">
      <img src="images/logo-mark.png" alt="" class="mark" width="84" height="84" aria-hidden="true">
    </a>
    @if (minimal()) {
      <a routerLink="/" class="btn btn-soft back">← Retour au site</a>
    } @else {
      <nav id="nav-principale" aria-label="Navigation principale" class="nav" [class.open]="open()">
        <a routerLink="/" [routerLinkActiveOptions]="{ exact: true }" routerLinkActive="on" (click)="open.set(false)">ACCUEIL</a>
        <a routerLink="/" fragment="apropos" (click)="open.set(false)">À PROPOS</a>
        <a routerLink="/services" routerLinkActive="on" (click)="open.set(false)">NOS SERVICES</a>
        <a routerLink="/" fragment="contact" (click)="open.set(false)">CONTACT</a>
        <div class="nav-services">
          <span class="nav-sub">Services</span>
          @for (s of services; track s.slug) { <a [routerLink]="['/services', s.slug]" (click)="open.set(false)">{{ s.name }}</a> }
        </div>
      </nav>
      <div class="actions">
        <a class="btn btn-primary rdv" routerLink="/rendez-vous" routerLinkActive="on">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M7 2h2v2h6V2h2v2h3a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3V2Zm12 8H5v9h14v-9ZM5 8h14V6H5v2Z"/></svg>
          <span class="full">Prendre rendez-vous</span><span class="short">Rendez-vous</span>
        </a>
        <a class="btn btn-outline me" [routerLink]="spaceLink()" routerLinkActive="on" [attr.aria-label]="spaceLabel()">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0 2c-4.4 0-8 2.2-8 5v3h16v-3c0-2.8-3.6-5-8-5Z"/></svg>
          <span class="me-txt">{{ spaceLabel() }}</span>
        </a>
        <button type="button" class="menu-btn" [attr.aria-expanded]="open()" aria-controls="nav-principale" (click)="open.set(!open())">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" [attr.d]="open() ? 'M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6Z' : 'M3 6h18v2H3V6Zm0 5h18v2H3v-2Zm0 5h18v2H3v-2Z'"/></svg>
          <span class="sr-only">Menu</span>
        </button>
      </div>
    }
  </div>
</header>`,
  styles: `
.topbar { background: var(--bordeaux); color: #fff; font-size: 13px; }
.topbar a { color: #fff; text-decoration: none; }
.topbar a:hover { text-decoration: underline; }
.topbar-inner { display: flex; flex-wrap: wrap; gap: 6px 24px; justify-content: space-between; align-items: center; padding-top: 8px; padding-bottom: 8px; }
.info { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 24px; align-items: center; }
.info li { white-space: nowrap; }
.urgent { font-weight: 700; }
.lbl { opacity: .9; margin-right: 4px; }
.lbl::after { content: ' :'; }
.site-header { background: #fff; box-shadow: 0 2px 12px rgba(0,0,0,.07); position: sticky; top: 0; z-index: 20; }
.head-inner { display: flex; gap: 12px 28px; align-items: center; justify-content: space-between; padding-top: 12px; padding-bottom: 12px; position: relative; }
.brand { display: flex; align-items: center; flex: none; }
.logo { height: 52px; width: auto; }
.mark { display: none; height: 40px; width: 40px; }
.nav { display: flex; flex-wrap: wrap; gap: 4px 20px; font-weight: 700; font-size: 14px; letter-spacing: .02em; }
.nav > a { color: var(--ink); text-decoration: none; padding: 10px 0; border-bottom: 3px solid transparent; }
.nav > a:hover, .nav > a.on { color: var(--red); }
.nav-services { display: none; }
.actions { display: flex; align-items: center; gap: 8px; flex: none; }
.actions .btn { padding: 9px 14px; font-size: 14px; gap: 6px; display: inline-flex; align-items: center; white-space: nowrap; }
.me.on { background: var(--bordeaux); border-color: var(--bordeaux); color: #fff; }
.menu-btn { display: none; width: 44px; height: 44px; align-items: center; justify-content: center; border: 0; border-radius: 8px; background: var(--bg); color: var(--ink); }
.back { padding: 9px 14px; font-size: 14px; }
.short { display: none; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (max-width: 1100px) { .actions .me-txt, .full { display: none; } .short { display: inline; } .actions .me { padding: 9px 11px; } }
@media (max-width: 900px) {
  .head-inner { gap: 8px; padding-top: 8px; padding-bottom: 8px; }
  .logo { height: 40px; }
  .menu-btn { display: inline-flex; }
  /* Le menu s'ouvre sous la barre, par-dessus la page, avec la liste des services */
  .nav { display: none; position: absolute; left: 0; right: 0; top: 100%; background: #fff; flex-direction: column; flex-wrap: nowrap; gap: 0;
    padding: 8px 20px 16px; box-shadow: 0 12px 24px rgba(0,0,0,.12); max-height: calc(100vh - 70px); overflow-y: auto; }
  .nav.open { display: flex; }
  .nav > a { padding: 12px 0; border-bottom: 1px solid var(--line); }
  .nav-services { display: flex; flex-direction: column; padding-top: 10px; }
  .nav-sub { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; padding: 6px 0; }
  .nav-services a { color: var(--ink); text-decoration: none; font-weight: 600; padding: 9px 0 9px 12px; border-left: 3px solid var(--line); }
  .nav-services a:hover { border-left-color: var(--red); color: var(--red); }
}
@media (max-width: 700px) {
  /* Bandeau supérieur réduit à une ligne : le numéro des urgences */
  .topbar-inner { padding-top: 5px; padding-bottom: 5px; justify-content: center; }
  .info .std, .info .email, .address { display: none; }
}
@media (max-width: 480px) {
  .logo { height: 30px; }
  .actions { gap: 6px; }
  .actions .rdv { padding: 8px 10px; font-size: 13px; }
  .actions .rdv svg { display: none; }
  .actions .me { padding: 8px 9px; }
  .menu-btn { width: 40px; height: 40px; }
}
@media (max-width: 359px) { .logo { display: none; } .mark { display: block; } }`,
})
export class SiteHeader {
  private auth = inject(AuthService);
  readonly minimal = input(false);
  readonly open = signal(false);
  readonly services = HOSPITAL_SERVICES;
  readonly spaceLink = computed(() => { const u = this.auth.user(); return u ? HOME_BY_ROLE[u.role] : '/connexion'; });
  readonly spaceLabel = computed(() => { const u = this.auth.user(); return !u ? 'Espace patient' : u.role === 'patient' ? 'Mon espace' : 'Espace pro'; });
  constructor() { if (!this.auth.loaded()) void this.auth.refresh(); }
}

@Component({
  selector: 'app-site-footer',
  imports: [RouterLink],
  template: `
<footer class="foot">
  <div class="container foot-grid">
    <div class="stack"><img src="images/logo-mark.png" alt="Logo HOSCO" width="84" height="84" class="mark">
      <p>L’Hôpital Saint Camille de Ouagadougou offre des soins de qualité, fondés sur la compassion et la foi, avec une équipe dévouée et des équipements modernes.</p></div>
    <div class="col"><h3>Liens rapides</h3><a routerLink="/">Accueil</a><a routerLink="/" fragment="apropos">À propos de nous</a><a routerLink="/services">Nos services</a><a routerLink="/rendez-vous">Prendre rendez-vous</a><a routerLink="/" fragment="contact">Contactez nous</a><a routerLink="/connexion">Espace patient</a></div>
    <div class="col"><h3>Nos services</h3><a routerLink="/services/medecine-generale">Médecine générale</a><a routerLink="/services/pediatrie">Pédiatrie</a><a routerLink="/services/gynecologie-obstetrique">Maternité</a><a routerLink="/services/laboratoire">Laboratoire</a><a routerLink="/services">Tous les services</a></div>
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
