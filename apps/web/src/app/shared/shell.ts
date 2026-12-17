import { Component, inject, input } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth';

export interface NavItem { label: string; path: string; exact?: boolean; badge?: number }
export interface HeaderAction { label: string; path: string; primary?: boolean; icon: 'calendar' | 'user' }

/** Coquille commune des espaces connectés : en-tête + navigation latérale (empilée sur smartphone). */
@Component({
  selector: 'app-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
<header class="app-header" [class.dark]="dark()" [class.has-actions]="actions().length > 0">
  <div class="inner">
    <div class="row">
      @if (dark()) {
        <img src="images/logo-mark.png" alt="Logo HOSCO" width="42" height="42">
        <strong>{{ title() }}</strong>
      } @else {
        <a routerLink="/" aria-label="Retour au site"><img src="images/logo.png" alt="Hôpital Saint Camille de Ouagadougou" class="logo" width="800" height="173"></a>
      }
    </div>
    <div class="row right">
      @for (a of actions(); track a.path) {
        <a class="btn btn-sm hdr-action" [class.btn-primary]="a.primary" [class.btn-outline]="!a.primary" [routerLink]="a.path" routerLinkActive="on">
          @if (a.icon === 'calendar') { <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M7 2h2v2h6V2h2v2h3a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3V2Zm12 8H5v9h14v-9ZM5 8h14V6H5v2Z"/></svg> }
          @else { <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0 2c-4.4 0-8 2.2-8 5v3h16v-3c0-2.8-3.6-5-8-5Z"/></svg> }
          <span>{{ a.label }}</span>
        </a>
      }
      <span class="avatar" aria-hidden="true">{{ auth.initials() }}</span>
      <div class="who"><div class="name">{{ auth.user()?.name }}</div><div class="sub">{{ subtitle() }}</div></div>
      <button type="button" class="btn btn-sm logout" [class.btn-soft]="!dark()" [class.btn-outline]="dark()" (click)="auth.signOut()">Déconnexion</button>
    </div>
  </div>
</header>
<div class="app-body">
  <nav class="side-nav" [attr.aria-label]="title()">
    @for (n of nav(); track n.path) {
      <a [routerLink]="n.path" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: !!n.exact }" ariaCurrentWhenActive="page">
        <span>{{ n.label }}</span>
        @if (n.badge) { <span class="count" [attr.aria-label]="n.badge + ' non lus'">{{ n.badge }}</span> }
      </a>
    }
    <ng-content select="[nav-footer]" />
  </nav>
  <main id="contenu" class="app-main"><router-outlet /></main>
</div>`,
  styles: `
.logo { height: 40px; width: auto; }
.hdr-action { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.hdr-action.on.btn-outline { background: var(--bordeaux); border-color: var(--bordeaux); color: #fff; }
@media (max-width: 700px) {
  /* Ligne 1 : logo + déconnexion ; ligne 2 : Prendre rendez-vous + Profil, bien visibles */
  .has-actions .inner { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .has-actions .right { display: contents; }
  .has-actions .avatar, .has-actions .who { display: none; }
  .has-actions .logout { grid-row: 1; grid-column: 2; justify-self: end; }
  .has-actions .hdr-action { justify-content: center; }
  .has-actions .logo { height: 32px; }
}
.who { line-height: 1.2; } .name { font-weight: 700; font-size: 14px; color: inherit; } .sub { font-size: 12px; color: var(--text); }
.app-header.dark .sub { color: #dadada; }
.app-header.dark .name { color: #fff; }
.app-header.dark .btn-outline { background: transparent; color: #fff; border-color: #fff; }`,
})
export class Shell {
  readonly auth = inject(AuthService);
  readonly nav = input.required<NavItem[]>();
  readonly title = input('Espace');
  readonly subtitle = input('');
  readonly dark = input(false);
  readonly actions = input<HeaderAction[]>([]);
}
