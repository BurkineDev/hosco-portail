import { Component, computed, effect, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { SiteFooter, SiteHeader } from './site-chrome';
import { HOSPITAL_SERVICES, serviceBySlug } from './services.data';

/** Liste des services de l'hôpital. */
@Component({
  selector: 'app-services',
  imports: [RouterLink, SiteHeader, SiteFooter],
  template: `
<app-site-header />
<main id="contenu">
  <section class="banner">
    <div class="container">
      <p class="crumbs"><a routerLink="/">Accueil</a> / Nos services</p>
      <h1>Nos services</h1>
      <p class="lead">{{ services.length }} départements, avec leurs spécialités, leurs équipes et leurs horaires.</p>
    </div>
  </section>
  <section class="section">
    <div class="container stack gap-lg">
      @for (g of groups; track g.category) {
        <div class="stack">
          <h2 class="cat">{{ g.category }}</h2>
          <div class="grid svc-grid">
            @for (s of g.items; track s.slug) {
              <a class="svc" [routerLink]="['/services', s.slug]">
                @if (s.image) { <img [src]="'images/' + s.image" alt="" loading="lazy" width="1600" height="1067"> }
                <div class="svc-body">
                  <h3>{{ s.name }}</h3>
                  <p>{{ s.summary }}</p>
                  @if (s.specialties) { <p class="spec">{{ s.specialties.slice(0, 4).join(' · ') }}{{ s.specialties.length > 4 ? ' …' : '' }}</p> }
                  <span class="more">{{ s.bookable ? 'Voir le service et prendre rendez-vous' : 'Voir le service' }} →</span>
                </div>
              </a>
            }
          </div>
        </div>
      }
    </div>
  </section>
</main>
<app-site-footer />`,
  styleUrl: './services.css',
})
export class ServicesIndex {
  readonly services = HOSPITAL_SERVICES;
  readonly groups = (['Médecine', 'Mère et enfant', 'Chirurgie', 'Plateau technique', 'Accompagnement'] as const)
    .map((category) => ({ category, items: HOSPITAL_SERVICES.filter((s) => s.category === category) }));
}

/** Page d'un service : description, spécialités, chef de service, équipe, horaires, prise de rendez-vous. */
@Component({
  selector: 'app-service-detail',
  imports: [RouterLink, SiteHeader, SiteFooter],
  template: `
<app-site-header />
<main id="contenu">
  @if (svc(); as s) {
    <section class="banner">
      <div class="container">
        <p class="crumbs"><a routerLink="/">Accueil</a> / <a routerLink="/services">Nos services</a> / {{ s.name }}</p>
        <h1>{{ s.name }}</h1>
        <p class="lead">{{ s.summary }}</p>
      </div>
    </section>
    <section class="section">
      <div class="container detail">
        <article class="stack main-col">
          @if (s.image) { <img class="photo" [src]="'images/' + s.image" alt="" width="1600" height="1067"> }
          <h2 class="h3">Description</h2>
          @for (p of s.description; track $index) { <p>{{ p }}</p> }
          @if (s.specialties) {
            <h2 class="h3">Spécialités et expertises</h2>
            <ul class="chips">@for (x of s.specialties; track x) { <li>{{ x }}</li> }</ul>
          }
          @if (s.team) {
            <h2 class="h3">L’équipe</h2>
            <ul class="team">@for (t of s.team; track t) { <li>{{ t }}</li> }</ul>
          }
        </article>
        <aside class="stack side-col">
          <div class="card-soft stack book">
            @if (s.bookable) {
              <h2 class="h3">Prendre un rendez-vous</h2>
              <p>En ligne, sans créer de compte. Le secrétariat confirme ensuite votre rendez-vous.</p>
              <a class="btn btn-primary" [routerLink]="['/rendez-vous']" [queryParams]="{ service: s.slug }">Prendre un rendez-vous</a>
            } @else {
              <h2 class="h3">Accès au service</h2>
              <p>{{ s.bookingNote }}</p>
            }
            <p class="muted">Urgence : appelez le <a href="tel:+22625361232">25 36 12 32</a>, 24h/24.</p>
          </div>
          @if (s.chief) {
            <div class="card-soft stack">
              <h2 class="h3">Chef de service</h2>
              <p class="strong">{{ s.chief.name }}</p>
              @if (s.chief.note) { <p class="muted">{{ s.chief.note }}</p> }
            </div>
          }
          @if (s.hours) {
            <div class="card-soft stack">
              <h2 class="h3">Horaires</h2>
              <ul class="hours">@for (h of s.hours; track h) { <li>{{ h }}</li> }</ul>
            </div>
          }
        </aside>
      </div>
    </section>
    <section class="section soft">
      <div class="container stack">
        <h2 class="h3">Autres services</h2>
        <ul class="others">@for (o of others(); track o.slug) { <li><a [routerLink]="['/services', o.slug]">{{ o.name }}</a></li> }</ul>
      </div>
    </section>
  } @else {
    <section class="section"><div class="container stack">
      <h1>Service introuvable</h1>
      <p><a routerLink="/services">Voir tous nos services</a></p>
    </div></section>
  }
</main>
<app-site-footer />`,
  styleUrl: './services.css',
})
export class ServiceDetail {
  private slug = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('slug') ?? '')), { initialValue: '' });
  readonly svc = computed(() => serviceBySlug(this.slug()));
  readonly others = computed(() => HOSPITAL_SERVICES.filter((s) => s.slug !== this.slug()));
  constructor() {
    const title = inject(Title);
    effect(() => title.setTitle(`${this.svc()?.name ?? 'Service'} — Hôpital Saint Camille`));
  }
}
