import { Component, inject, input } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth';

export interface NavItem { label: string; path: string; exact?: boolean; badge?: number }

/** Coquille commune des espaces connectés : en-tête + navigation latérale (empilée sur smartphone). */
@Component({
  selector: 'app-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
<header class="app-header" [class.dark]="dark()">
  <div class="inner">
    <div class="row">
      @if (dark()) {
        <img src="images/logo-mark.png" alt="Logo HOSCO" width="42" height="42">
        <strong>{{ title() }}</strong>
      } @else {
        <a routerLink="/" aria-label="Retour au site"><img src="images/logo.png" alt="Hôpital Saint Camille de Ouagadougou" class="logo" width="800" height="173"></a>
      }
    </div>
    <div class="row">
      <span class="avatar" aria-hidden="true">{{ auth.initials() }}</span>
      <div class="who"><div class="name">{{ auth.user()?.name }}</div><div class="sub">{{ subtitle() }}</div></div>
      <button type="button" class="btn btn-sm" [class.btn-soft]="!dark()" [class.btn-outline]="dark()" (click)="auth.signOut()">Déconnexion</button>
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
}
