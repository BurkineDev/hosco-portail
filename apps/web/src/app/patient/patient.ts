import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, errorMessage } from '../core/api';
import { AuthService } from '../core/auth';
import { DateTimePipe, XofPipe, APPOINTMENT_STATUS, CATEGORY } from '../core/format';
import { Shell, NavItem, HeaderAction } from '../shared/shell';
import { StateView, Badge } from '../shared/ui';
import { resource } from '../shared/state';

interface Dashboard {
  nextAppointment: { id: string; startsAt: string; status: string; serviceName: string; practitionerName: string } | null;
  recentDocuments: { id: string; title: string; category: string; publishedAt: string }[];
  counts: { results: number; activePrescriptions: number; amountDueXof: number; unreadMessages: number; unreadNotifications: number };
  notifications: { id: string; title: string; createdAt: string; readAt: string | null; link: string | null }[];
}

@Component({
  selector: 'app-patient-shell',
  imports: [Shell],
  template: `
<app-shell [nav]="nav()" title="Espace patient" [subtitle]="'Dossier patient'" [actions]="actions">
  <p nav-footer class="alert alert-urgent urgent"><strong>Urgence :</strong> appelez le 25 36 12 32. La messagerie n’est pas surveillée en continu.</p>
</app-shell>`,
  styles: `.urgent { flex: 1 1 100%; margin-top: 8px; font-weight: 500; font-size: 13px; }`,
})
export class PatientShell {
  readonly actions: HeaderAction[] = [
    { label: 'Prendre rendez-vous', path: '/espace-patient/rendez-vous', primary: true, icon: 'calendar' },
    { label: 'Profil', path: '/espace-patient/profil', icon: 'user' },
  ];
  private api = inject(Api);
  private counts = signal<Dashboard['counts'] | null>(null);
  readonly nav = computed<NavItem[]>(() => [
    { label: 'Tableau de bord', path: '/espace-patient', exact: true },
    { label: 'Rendez-vous', path: '/espace-patient/rendez-vous' },
    { label: 'Documents', path: '/espace-patient/documents' },
    { label: 'Résultats', path: '/espace-patient/resultats' },
    { label: 'Ordonnances', path: '/espace-patient/ordonnances' },
    { label: 'Factures', path: '/espace-patient/factures' },
    { label: 'Messages', path: '/espace-patient/messages', badge: this.counts()?.unreadMessages },
    { label: 'Notifications', path: '/espace-patient/notifications', badge: this.counts()?.unreadNotifications },
    { label: 'Pré-admission', path: '/espace-patient/pre-admission' },
    { label: 'Profil et sécurité', path: '/espace-patient/profil' },
  ]);
  constructor() { this.api.get<Dashboard>('/me/dashboard').then((d) => this.counts.set(d.counts)).catch(() => {}); }
}

@Component({
  selector: 'app-patient-dashboard',
  imports: [RouterLink, DateTimePipe, XofPipe, StateView],
  template: `
<div class="row between">
  <div><h1 class="page-title">Bonjour {{ firstName() }}</h1><p>Voici un aperçu de votre parcours de soins.</p></div>
  <a class="btn btn-primary" routerLink="rendez-vous">Prendre rendez-vous</a>
</div>
<app-state [loading]="d.loading()" [error]="d.error()" (retry)="d.reload()">
  @if (d.data(); as v) {
    <div class="grid two">
      <section class="next card">
        <h2 class="label">Prochain rendez-vous</h2>
        @if (v.nextAppointment; as n) {
          <p class="when">{{ n.startsAt | dt }}</p>
          <p class="strong">{{ n.serviceName }} — {{ n.practitionerName }}</p>
          <p class="soft">Statut : {{ statusLabel(n.status) }}</p>
          <a class="btn btn-light" routerLink="rendez-vous">Gérer</a>
        } @else {
          <p class="when">Aucun rendez-vous à venir</p>
          <a class="btn btn-light" routerLink="rendez-vous">Prendre rendez-vous</a>
        }
      </section>
      <section class="card stack">
        <div class="row between"><h2 class="h">Notifications</h2><a routerLink="notifications">Tout voir</a></div>
        @for (n of v.notifications; track n.id) {
          <div class="notif"><span class="dot" [class.read]="!!n.readAt" aria-hidden="true"></span><div><div class="list-title">{{ n.title }}</div><div class="muted">{{ n.createdAt | dt }}</div></div></div>
        } @empty { <p class="empty">Aucune notification.</p> }
      </section>
    </div>
    <div class="grid tiles">
      <a class="tile card" routerLink="resultats"><span class="label-dark">Résultats</span><strong>{{ v.counts.results }}</strong><span>résultat(s) validé(s)</span></a>
      <a class="tile card" routerLink="ordonnances"><span class="label-dark">Ordonnances</span><strong>{{ v.counts.activePrescriptions }}</strong><span>ordonnance(s) active(s)</span></a>
      <a class="tile card" routerLink="factures"><span class="label-dark">Factures</span><strong>{{ v.counts.amountDueXof | xof }}</strong><span>à régler</span></a>
      <a class="tile card" routerLink="messages"><span class="label-dark">Messages</span><strong>{{ v.counts.unreadMessages }}</strong><span>non lu(s)</span></a>
    </div>
    <section class="card">
      <div class="row between"><h2 class="h">Documents récemment publiés</h2><a routerLink="documents">Tous mes documents</a></div>
      @for (doc of v.recentDocuments; track doc.id) {
        <div class="list-row"><div><div class="list-title">{{ doc.title }}</div><div class="muted">{{ category(doc.category) }} · publié le {{ doc.publishedAt | dt: 'date' }}</div></div>
          <button class="btn btn-soft btn-sm" type="button" (click)="download(doc.id)">Télécharger</button></div>
      } @empty { <p class="empty">Aucun document publié pour le moment.</p> }
      @if (dlError()) { <p class="alert alert-err" role="alert">{{ dlError() }}</p> }
    </section>
  }
</app-state>`,
  styles: `
.two { grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); }
.next { background: var(--bordeaux); color: #fff; display: flex; flex-direction: column; gap: 8px; }
.label { color: #f3d6d6; font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; }
.when { font-size: 24px; font-weight: 800; text-transform: capitalize; }
.strong { font-weight: 600; } .soft { color: #f3d6d6; font-size: 14px; }
.btn-light { background: #fff; color: var(--bordeaux); align-self: flex-start; }
.h { font-size: 17px; font-weight: 800; }
.notif { display: flex; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--line); }
.dot { flex: none; width: 8px; height: 8px; margin-top: 8px; border-radius: 50%; background: var(--red); } .dot.read { background: var(--line-strong); }
.tiles { grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); }
.tile { text-decoration: none; color: var(--text); display: flex; flex-direction: column; gap: 6px; }
.tile strong { color: var(--ink); font-size: 28px; }
.label-dark { font-size: 13px; font-weight: 600; text-transform: uppercase; }`,
})
export class PatientDashboard {
  private api = inject(Api);
  private auth = inject(AuthService);
  readonly firstName = computed(() => (this.auth.user()?.name ?? '').split(' ')[0]);
  readonly d = resource(() => this.api.get<Dashboard>('/me/dashboard'));
  readonly dlError = signal('');
  statusLabel = (s: string) => APPOINTMENT_STATUS[s]?.label ?? s;
  category = (c: string) => CATEGORY[c] ?? c;
  async download(id: string) {
    this.dlError.set('');
    try { await this.api.download(`/me/documents/${id}/link`); } catch (e) { this.dlError.set(errorMessage(e)); }
  }
}

// ── Listes : documents / résultats / ordonnances / factures / notifications
@Component({
  selector: 'app-patient-documents',
  imports: [DateTimePipe, StateView],
  template: `
<div><h1 class="page-title">Documents médicaux</h1><p>Documents publiés après validation par un professionnel habilité.</p></div>
<div class="row">
  @for (c of filters; track c.value) {
    <button type="button" class="btn btn-sm" [class.btn-dark]="filter() === c.value" [class.btn-soft]="filter() !== c.value" (click)="setFilter(c.value)">{{ c.label }}</button>
  }
</div>
<section class="card">
  <app-state [loading]="docs.loading()" [error]="docs.error()" [empty]="!docs.data()?.length" emptyText="Aucun document publié." (retry)="docs.reload()">
    @for (doc of docs.data(); track doc.id) {
      <div class="list-row"><div><div class="list-title">{{ doc.title }}</div><div class="muted">{{ cat(doc.category) }} · publié le {{ doc.publishedAt | dt: 'date' }} · {{ kb(doc.sizeBytes) }}</div></div>
        <button class="btn btn-soft btn-sm" type="button" (click)="download(doc.id)">Télécharger</button></div>
    }
  </app-state>
  @if (dlError()) { <p class="alert alert-err" role="alert">{{ dlError() }}</p> }
</section>
<p class="muted">Chaque consultation de document est enregistrée dans le journal d’audit. Les liens de téléchargement expirent après 5 minutes.</p>`,
})
export class PatientDocuments {
  private api = inject(Api);
  readonly filters = [{ value: '', label: 'Tous' }, { value: 'report', label: 'Comptes rendus' }, { value: 'imaging', label: 'Imagerie' }, { value: 'lab_result', label: 'Analyses' }, { value: 'other', label: 'Autres' }];
  readonly filter = signal('');
  readonly docs = resource(() => this.api.get<{ id: string; title: string; category: string; publishedAt: string; sizeBytes: number }[]>('/me/documents', { category: this.filter() }));
  readonly dlError = signal('');
  cat = (c: string) => CATEGORY[c] ?? c;
  kb = (n: number) => `${Math.max(1, Math.round(n / 1024))} Ko`;
  setFilter(v: string) { this.filter.set(v); void this.docs.reload(); }
  async download(id: string) {
    this.dlError.set('');
    try { await this.api.download(`/me/documents/${id}/link`); } catch (e) { this.dlError.set(errorMessage(e)); }
  }
}

@Component({
  selector: 'app-patient-results',
  imports: [DateTimePipe, StateView],
  template: `
<div><h1 class="page-title">Résultats d’analyses</h1><p>Seuls les résultats validés sont visibles. Parlez-en avec votre médecin.</p></div>
<section class="card">
  <app-state [loading]="r.loading()" [error]="r.error()" [empty]="!r.data()?.length" emptyText="Aucun résultat disponible." (retry)="r.reload()">
    <div class="table-wrap"><table class="table">
      <thead><tr><th scope="col">Examen</th><th scope="col">Résultat</th><th scope="col">Valeurs de référence</th><th scope="col">Date</th></tr></thead>
      <tbody>@for (x of r.data(); track x.id) {
        <tr><td class="list-title">{{ x.testName }}</td><td>{{ x.value }} {{ x.unit }}</td><td>{{ x.referenceRange || '—' }}</td><td>{{ x.publishedAt | dt: 'date' }}</td></tr>
      }</tbody>
    </table></div>
  </app-state>
</section>`,
})
export class PatientResults {
  private api = inject(Api);
  readonly r = resource(() => this.api.get<{ id: string; testName: string; value: string; unit: string | null; referenceRange: string | null; publishedAt: string }[]>('/me/results'));
}

@Component({
  selector: 'app-patient-prescriptions',
  imports: [DateTimePipe, StateView],
  template: `
<div><h1 class="page-title">Ordonnances</h1><p>Téléchargez vos ordonnances pour la pharmacie.</p></div>
<section class="card">
  <app-state [loading]="r.loading()" [error]="r.error()" [empty]="!r.data()?.length" emptyText="Aucune ordonnance." (retry)="r.reload()">
    @for (x of r.data(); track x.id) {
      <div class="list-row"><div><div class="list-title">Ordonnance — {{ x.practitionerName }}</div><div class="muted">Émise le {{ x.issuedAt | dt: 'date' }}@if (x.validUntil) { · valable jusqu’au {{ x.validUntil | dt: 'date' }} }</div></div>
        <div class="row"><span class="badge" [class.badge-ok]="x.status === 'active'">{{ x.status === 'active' ? 'Active' : x.status === 'expired' ? 'Expirée' : 'Annulée' }}</span>
          <button class="btn btn-soft btn-sm" type="button" (click)="download(x.documentId)">Télécharger (PDF)</button></div></div>
    }
  </app-state>
  @if (dlError()) { <p class="alert alert-err" role="alert">{{ dlError() }}</p> }
</section>`,
})
export class PatientPrescriptions {
  private api = inject(Api);
  readonly r = resource(() => this.api.get<{ id: string; issuedAt: string; validUntil: string | null; status: string; documentId: string; practitionerName: string }[]>('/me/prescriptions'));
  readonly dlError = signal('');
  async download(id: string) {
    this.dlError.set('');
    try { await this.api.download(`/me/documents/${id}/link`); } catch (e) { this.dlError.set(errorMessage(e)); }
  }
}

@Component({
  selector: 'app-patient-invoices',
  imports: [DateTimePipe, XofPipe, StateView],
  template: `
<div><h1 class="page-title">Factures et reçus</h1><p>Consultez vos factures. Le paiement en ligne n’est pas encore ouvert : réglez à la caisse de l’hôpital.</p></div>
<section class="card">
  <app-state [loading]="r.loading()" [error]="r.error()" [empty]="!r.data()?.length" emptyText="Aucune facture." (retry)="r.reload()">
    @for (x of r.data(); track x.id) {
      <div class="list-row"><div><div class="list-title">{{ x.number }} — {{ x.label }}</div><div class="muted">{{ x.issuedAt | dt: 'date' }} · {{ x.amountXof | xof }}</div></div>
        <span class="badge" [class.badge-ok]="x.status === 'paid'" [class.badge-wait]="x.status === 'issued'">{{ x.status === 'paid' ? 'Payée' : x.status === 'issued' ? 'À régler' : 'Annulée' }}</span></div>
    }
  </app-state>
</section>`,
})
export class PatientInvoices {
  private api = inject(Api);
  readonly r = resource(() => this.api.get<{ id: string; number: string; label: string; amountXof: number; status: string; issuedAt: string }[]>('/me/invoices'));
}

@Component({
  selector: 'app-patient-notifications',
  imports: [DateTimePipe, StateView, RouterLink],
  template: `
<div class="row between"><div><h1 class="page-title">Notifications</h1><p>Les notifications ne contiennent jamais de détail médical.</p></div>
  <button type="button" class="btn btn-soft" (click)="readAll()">Tout marquer comme lu</button></div>
<section class="card">
  <app-state [loading]="r.loading()" [error]="r.error()" [empty]="!r.data()?.length" emptyText="Aucune notification." (retry)="r.reload()">
    @for (n of r.data(); track n.id) {
      <div class="list-row"><div><div class="list-title">{{ n.title }}</div><div class="muted">{{ n.createdAt | dt }}</div></div>
        <div class="row">@if (!n.readAt) { <span class="badge badge-no">Non lue</span> }
          @if (n.link) { <a class="btn btn-soft btn-sm" [routerLink]="n.link" (click)="read(n.id)">Ouvrir</a> }</div></div>
    }
  </app-state>
</section>`,
})
export class PatientNotifications {
  private api = inject(Api);
  readonly r = resource(() => this.api.get<{ id: string; title: string; createdAt: string; readAt: string | null; link: string | null }[]>('/me/notifications'));
  async read(id: string) { await this.api.post(`/me/notifications/${id}/read`).catch(() => {}); }
  async readAll() { await this.api.post('/me/notifications/read-all'); await this.r.reload(); }
}
