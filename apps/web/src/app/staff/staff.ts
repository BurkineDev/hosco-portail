import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, errorMessage } from '../core/api';
import { AuthService } from '../core/auth';
import { APPOINTMENT_STATUS, DateTimePipe, XofPipe, fmtTime } from '../core/format';
import { Shell, NavItem } from '../shared/shell';
import { StateView, Badge } from '../shared/ui';
import { resource } from '../shared/state';

export interface StaffDash { role: 'practitioner' | 'secretary'; name: string; canValidate: boolean; practitionerId: string | null; todayAppointments: number; pendingAppointments: number; documentsToValidate: number; admissionsToReview: number; onlineRequests?: number }

@Component({
  selector: 'app-staff-shell',
  imports: [Shell],
  template: `<app-shell [nav]="nav()" [title]="isSecretary() ? 'HOSCO · Secrétariat' : 'HOSCO · Espace professionnel'" [subtitle]="isSecretary() ? 'Secrétariat' : 'Professionnel de santé'" [dark]="true" />`,
})
export class StaffShell {
  private auth = inject(AuthService);
  private api = inject(Api);
  readonly onlineRequests = signal(0);
  constructor() { this.api.get<StaffDash>('/staff/dashboard').then((d) => this.onlineRequests.set(d.onlineRequests ?? 0)).catch(() => {}); }
  readonly isSecretary = computed(() => this.auth.user()?.role === 'secretary');
  readonly nav = computed<NavItem[]>(() => this.isSecretary()
    ? [
      { label: 'Tableau de bord', path: '/espace-pro', exact: true },
      { label: 'Demandes en ligne', path: '/espace-pro/demandes', badge: this.onlineRequests() },
      { label: 'Rendez-vous', path: '/espace-pro/rendez-vous' },
      { label: 'Patients', path: '/espace-pro/patients' },
      { label: 'Pré-admissions', path: '/espace-pro/admissions' },
      { label: 'Factures', path: '/espace-pro/factures' },
      { label: 'Messages', path: '/espace-pro/messages' },
      { label: 'Disponibilités', path: '/espace-pro/disponibilites' },
    ]
    : [
      { label: 'Tableau de bord', path: '/espace-pro', exact: true },
      { label: 'Agenda', path: '/espace-pro/rendez-vous' },
      { label: 'Mes patients', path: '/espace-pro/patients' },
      { label: 'À valider', path: '/espace-pro/validation' },
      { label: 'Messages patients', path: '/espace-pro/messages' },
      { label: 'Disponibilités', path: '/espace-pro/disponibilites' },
      { label: 'Historique', path: '/espace-pro/historique' },
    ]);
}

interface Appt { id: string; startsAt: string; status: string; reason: string | null; patientId: string; patientName: string; ipp: string; practitionerName: string; serviceName: string }

@Component({
  selector: 'app-staff-agenda',
  imports: [FormsModule, RouterLink, StateView, Badge],
  template: `
<section class="card stack">
  <div class="row between">
    <h2 class="h">Agenda</h2>
    <div class="row">
      <label class="field inline">Du<input type="date" name="from" [(ngModel)]="from" (change)="list.reload()"></label>
      <label class="field inline">Au<input type="date" name="to" [(ngModel)]="to" (change)="list.reload()"></label>
      @if (isSecretary()) {
        <label class="field inline">Praticien<select name="pr" [(ngModel)]="practitionerId" (change)="list.reload()"><option value="">Tous</option>
          @for (p of practitioners.data(); track p.id) { <option [value]="p.id">{{ p.name }}</option> }</select></label>
      }
    </div>
  </div>
  @if (msg()) { <p class="alert" [class.alert-ok]="ok()" [class.alert-err]="!ok()" role="status">{{ msg() }}</p> }
  <app-state [loading]="list.loading()" [error]="list.error()" [empty]="!list.data()?.length" emptyText="Aucun rendez-vous sur cette période." (retry)="list.reload()">
    <div class="table-wrap"><table class="table">
      <thead><tr><th scope="col">Date</th><th scope="col">Patient</th><th scope="col">Service · praticien</th><th scope="col">Statut</th><th scope="col">Actions</th></tr></thead>
      <tbody>@for (a of list.data(); track a.id) {
        <tr>
          <td class="list-title">{{ day(a.startsAt) }} {{ time(a.startsAt) }}</td>
          <td>@if (isSecretary()) { {{ a.patientName }} } @else { <a [routerLink]="['/espace-pro/patients', a.patientId]" [queryParams]="{ rdv: a.id }">{{ a.patientName }}</a> } <span class="muted">{{ a.ipp }}</span></td>
          <td>{{ a.serviceName }} · {{ a.practitionerName }}</td>
          <td><app-badge [value]="a.status" [map]="statusMap" /></td>
          <td><div class="row">
            @if (a.status === 'pending') { <button type="button" class="btn btn-primary btn-sm" (click)="setStatus(a, 'confirmed')">Confirmer</button> }
            @if (a.status === 'confirmed' && !isSecretary()) { <a class="btn btn-dark btn-sm" [routerLink]="['/espace-pro/patients', a.patientId]" [queryParams]="{ rdv: a.id }">Consultation</a> }
            @if (a.status === 'confirmed') { <button type="button" class="btn btn-soft btn-sm" (click)="setStatus(a, 'no_show')">Absent</button> }
            @if (a.status === 'pending' || a.status === 'confirmed') { <button type="button" class="btn btn-soft btn-sm" (click)="setStatus(a, 'cancelled')">Annuler</button> }
          </div></td>
        </tr>
      }</tbody>
    </table></div>
  </app-state>
  @if (isSecretary()) {
    <details class="book"><summary class="list-title">Réserver pour un patient</summary>
      <form class="grid" (ngSubmit)="book()">
        <label class="field">Patient (IPP ou nom)<input name="q" [(ngModel)]="q" (change)="search()" placeholder="Rechercher…"></label>
        <label class="field">Patient<select name="patientId" [(ngModel)]="bk.patientId" required><option value="">—</option>
          @for (p of found(); track p.id) { <option [value]="p.id">{{ p.lastName }} {{ p.firstName }} · {{ p.ipp }}</option> }</select></label>
        <label class="field">Praticien<select name="bpr" [(ngModel)]="bk.practitionerId" required><option value="">—</option>
          @for (p of practitioners.data(); track p.id) { <option [value]="p.id">{{ p.name }} · {{ p.serviceName }}</option> }</select></label>
        <label class="field">Date et heure (UTC = heure de Ouagadougou)<input type="datetime-local" name="at" [(ngModel)]="bk.at" required step="1800"></label>
        <button class="btn btn-primary" type="submit" [disabled]="!bk.patientId || !bk.practitionerId || !bk.at">Réserver (confirmé)</button>
      </form>
    </details>
  }
</section>`,
  styles: `.h { font-size: 19px; font-weight: 800; } .inline { flex-direction: row; align-items: center; gap: 6px; } .inline input, .inline select { width: auto; } .book { border-top: 1px solid var(--line); padding-top: 12px; } .book summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; } .book form { margin-top: 12px; align-items: end; }`,
})
export class StaffAgenda {
  private api = inject(Api);
  private auth = inject(AuthService);
  readonly statusMap = APPOINTMENT_STATUS;
  readonly isSecretary = computed(() => this.auth.user()?.role === 'secretary');
  from = new Date().toISOString().slice(0, 10);
  to = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  practitionerId = '';
  q = '';
  bk = { patientId: '', practitionerId: '', at: '' };
  readonly found = signal<{ id: string; lastName: string; firstName: string; ipp: string }[]>([]);
  readonly msg = signal(''); readonly ok = signal(true);
  readonly list = resource(() => this.api.get<Appt[]>('/staff/appointments', { from: this.from, to: this.to, practitionerId: this.practitionerId || undefined }));
  readonly practitioners = resource(() => this.api.get<{ id: string; name: string; serviceName: string }[]>('/staff/practitioners'));
  time = fmtTime;
  day = (v: string) => new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Africa/Ouagadougou' }).format(new Date(v));

  async setStatus(a: Appt, status: string) {
    this.msg.set('');
    try { await this.api.post(`/staff/appointments/${a.id}/status`, { status }); this.ok.set(true); this.msg.set('Rendez-vous mis à jour. Le patient a été notifié.'); await this.list.reload(); }
    catch (e) { this.ok.set(false); this.msg.set(errorMessage(e)); }
  }
  async search() { if (this.q.trim().length >= 2) this.found.set(await this.api.get('/staff/patients', { q: this.q.trim() })); }
  async book() {
    this.msg.set('');
    try {
      await this.api.post('/staff/appointments', { patientId: this.bk.patientId, practitionerId: this.bk.practitionerId, startsAt: new Date(this.bk.at + ':00Z').toISOString() });
      this.ok.set(true); this.msg.set('Rendez-vous réservé et confirmé.'); this.bk = { patientId: '', practitionerId: '', at: '' }; await this.list.reload();
    } catch (e) { this.ok.set(false); this.msg.set(errorMessage(e)); }
  }
}

@Component({
  selector: 'app-staff-dashboard',
  imports: [StateView, RouterLink, StaffAgenda],
  template: `
<h1 class="page-title">Tableau de bord</h1>
<app-state [loading]="d.loading()" [error]="d.error()" (retry)="d.reload()">
  @if (d.data(); as v) {
    <div class="grid tiles">
      <a class="card tile" routerLink="rendez-vous"><span>Rendez-vous du jour</span><strong>{{ v.todayAppointments }}</strong></a>
      <a class="card tile" routerLink="rendez-vous"><span>À confirmer</span><strong class="red">{{ v.pendingAppointments }}</strong></a>
      @if (v.role === 'practitioner') { <a class="card tile" routerLink="validation"><span>Documents à valider</span><strong>{{ v.documentsToValidate }}</strong></a> }
      @if (v.role === 'secretary') { <a class="card tile" routerLink="demandes"><span>Demandes en ligne</span><strong class="red">{{ v.onlineRequests }}</strong></a> }
      @if (v.role === 'secretary') { <a class="card tile" routerLink="admissions"><span>Pré-admissions à vérifier</span><strong>{{ v.admissionsToReview }}</strong></a> }
    </div>
  }
</app-state>
<app-staff-agenda />`,
  styles: `.tiles { grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); } @media (max-width: 700px) { .tiles { grid-template-columns: 1fr 1fr; gap: 10px; } .tile { padding: 14px; font-size: 11px; } .tile strong { font-size: 26px !important; } } .tile { text-decoration: none; color: var(--text); display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 600; text-transform: uppercase; } .tile strong { font-size: 32px; color: var(--ink); } .red { color: var(--red) !important; }`,
})
export class StaffDashboard {
  private api = inject(Api);
  readonly d = resource(() => this.api.get<StaffDash>('/staff/dashboard'));
}

// ── Liste / création de patients
@Component({
  selector: 'app-staff-patients',
  imports: [FormsModule, RouterLink, StateView],
  template: `
<div class="row between"><h1 class="page-title">{{ isSecretary() ? 'Patients' : 'Mes patients autorisés' }}</h1></div>
@if (!isSecretary()) { <p class="muted">Seuls les patients pour lesquels vous disposez d’un droit d’accès (rendez-vous, prise en charge, délégation) apparaissent. Chaque consultation de dossier est journalisée.</p> }
<section class="card stack">
  <label class="field">Rechercher<input type="search" name="q" [(ngModel)]="q" (input)="list.reload()" placeholder="Nom, prénom ou IPP"></label>
  <app-state [loading]="list.loading()" [error]="list.error()" [empty]="!list.data()?.length" emptyText="Aucun patient trouvé." (retry)="list.reload()">
    @for (p of list.data(); track p.id) {
      <div class="list-row"><div><a class="list-title" [routerLink]="[p.id]">{{ p.lastName }} {{ p.firstName }}</a><div class="muted">{{ p.ipp }} · né(e) le {{ p.birthDate }}</div></div>
        <span class="badge" [class.badge-ok]="p.hasAccount">{{ p.hasAccount ? 'Compte activé' : 'Sans compte' }}</span></div>
    }
  </app-state>
</section>
@if (isSecretary()) {
  <section class="card stack">
    <h2 class="h">Enregistrer un patient</h2>
    <form class="grid" (ngSubmit)="create()">
      <label class="field">Nom<input name="ln" [(ngModel)]="np.lastName" required maxlength="80"></label>
      <label class="field">Prénom(s)<input name="fn" [(ngModel)]="np.firstName" required maxlength="120"></label>
      <label class="field">Date de naissance<input type="date" name="bd" [(ngModel)]="np.birthDate" required></label>
      <label class="field">Sexe<select name="sex" [(ngModel)]="np.sex"><option value="F">Féminin</option><option value="M">Masculin</option></select></label>
      <label class="field">Téléphone<input type="tel" name="ph" [(ngModel)]="np.phone" maxlength="30"></label>
      <label class="field">E-mail<input type="email" name="em" [(ngModel)]="np.email"></label>
      <label class="field">Pièce d’identité vérifiée<select name="id" [(ngModel)]="np.identityDocument"><option>CNIB</option><option>Passeport</option><option>Autre</option></select></label>
      <label class="check"><input type="checkbox" name="inv" [(ngModel)]="np.invite">Envoyer une invitation à l’espace patient</label>
      <button class="btn btn-primary" type="submit" [disabled]="busy() || !np.lastName || !np.firstName || !np.birthDate">Créer le dossier</button>
    </form>
    @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
    @if (created(); as c) {
      <div class="alert alert-ok" role="status">Dossier <strong>{{ c.ipp }}</strong> créé.
        @if (c.invitationCode) { Invitation envoyée par e-mail. Code à remettre en main propre : <strong class="code">{{ c.invitationCode }}</strong> (usage unique, 72 h). }</div>
    }
  </section>
}`,
  styles: `.h { font-size: 19px; font-weight: 800; } .code { letter-spacing: .08em; } form.grid { align-items: end; }`,
})
export class StaffPatients {
  private api = inject(Api);
  private auth = inject(AuthService);
  readonly isSecretary = computed(() => this.auth.user()?.role === 'secretary');
  q = '';
  np = { lastName: '', firstName: '', birthDate: '', sex: 'F', phone: '', email: '', identityDocument: 'CNIB', invite: true };
  readonly busy = signal(false); readonly error = signal('');
  readonly created = signal<{ ipp: string; invitationCode: string | null } | null>(null);
  readonly list = resource(() => this.api.get<{ id: string; ipp: string; lastName: string; firstName: string; birthDate: string; hasAccount: boolean }[]>('/staff/patients', { q: this.q.trim() || undefined }));
  async create() {
    this.busy.set(true); this.error.set(''); this.created.set(null);
    try {
      const body = { ...this.np, phone: this.np.phone || undefined, email: this.np.email || undefined, invite: this.np.invite && !!this.np.email };
      this.created.set(await this.api.post('/staff/patients', body));
      this.np = { lastName: '', firstName: '', birthDate: '', sex: 'F', phone: '', email: '', identityDocument: 'CNIB', invite: true };
      await this.list.reload();
    } catch (e) { this.error.set(errorMessage(e)); } finally { this.busy.set(false); }
  }
}

// ── File de validation (valideurs)
@Component({
  selector: 'app-staff-validation',
  imports: [RouterLink, DateTimePipe, StateView],
  template: `
<h1 class="page-title">Documents à valider</h1>
<p class="muted">Un document n’est jamais publié automatiquement : il doit être validé par un professionnel habilité, puis publié.</p>
<section class="card">
  <app-state [loading]="list.loading()" [error]="list.error()" [empty]="!list.data()?.length" emptyText="Aucun document en attente." (retry)="list.reload()">
    @for (d of list.data(); track d.id) {
      <div class="list-row"><div><div class="list-title">{{ d.title }}</div><div class="muted">{{ d.patientName }} · déposé le {{ d.createdAt | dt }}</div></div>
        <a class="btn btn-ok btn-sm" [routerLink]="['/espace-pro/patients', d.patientId]">Examiner</a></div>
    }
  </app-state>
</section>`,
})
export class StaffValidation {
  private api = inject(Api);
  readonly list = resource(() => this.api.get<{ id: string; title: string; patientId: string; patientName: string; createdAt: string }[]>('/staff/documents/pending'));
}

// ── Messagerie (personnel)
@Component({
  selector: 'app-staff-messages',
  imports: [FormsModule, DateTimePipe, StateView],
  template: `
<h1 class="page-title">Messages des patients</h1>
<div class="layout">
  <section class="card list">
    <app-state [loading]="convs.loading()" [error]="convs.error()" [empty]="!convs.data()?.length" emptyText="Aucune conversation." (retry)="convs.reload()">
      @for (c of convs.data(); track c.id) {
        <button type="button" class="conv" [class.on]="thread()?.id === c.id" (click)="open(c.id)"><span class="list-title">{{ c.patientName }}</span><span class="muted">{{ c.subject }} · {{ c.updatedAt | dt }}</span></button>
      }
    </app-state>
  </section>
  <section class="card stack thread">
    @if (thread(); as t) {
      <h2 class="h">{{ t.subject }}</h2>
      @for (m of t.messages; track m.id) { <div class="bubble" [class.mine]="m.mine"><div class="meta">{{ m.mine ? 'Vous' : m.senderName }} · {{ m.createdAt | dt }}</div>{{ m.body }}</div> }
      <label class="field">Réponse<textarea name="r" [(ngModel)]="reply" maxlength="4000"></textarea></label>
      @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
      <button type="button" class="btn btn-primary send" (click)="send()" [disabled]="!reply.trim()">Envoyer</button>
    } @else { <p class="empty">Sélectionnez une conversation.</p> }
  </section>
</div>`,
  styles: `.layout { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; } .list { flex: 1 1 260px; display: flex; flex-direction: column; gap: 6px; } .thread { flex: 999 1 420px; min-width: 0; } .conv { text-align: left; display: flex; flex-direction: column; padding: 12px; border-radius: 8px; border: 0; background: transparent; cursor: pointer; } .conv.on, .conv:hover { background: var(--tint-soft); } .h { font-size: 19px; font-weight: 800; } .send { align-self: flex-end; }`,
})
export class StaffMessages {
  private api = inject(Api);
  readonly convs = resource(() => this.api.get<{ id: string; subject: string; patientName: string; updatedAt: string }[]>('/staff/conversations'));
  readonly thread = signal<{ id: string; subject: string; messages: { id: string; body: string; senderName: string; createdAt: string; mine: boolean }[] } | null>(null);
  readonly error = signal('');
  reply = '';
  async open(id: string) { this.error.set(''); try { this.thread.set(await this.api.get(`/staff/conversations/${id}`)); } catch (e) { this.error.set(errorMessage(e)); } }
  async send() {
    const t = this.thread(); if (!t) return;
    try { await this.api.post(`/staff/conversations/${t.id}/messages`, { body: this.reply }); this.reply = ''; await this.open(t.id); } catch (e) { this.error.set(errorMessage(e)); }
  }
}

// ── Pré-admissions (secrétariat)
@Component({
  selector: 'app-staff-admissions',
  imports: [DateTimePipe, StateView],
  template: `
<h1 class="page-title">Pré-admissions</h1>
<section class="card">
  <app-state [loading]="list.loading()" [error]="list.error()" [empty]="!list.data()?.length" emptyText="Aucune demande." (retry)="list.reload()">
    @for (a of list.data(); track a.id) {
      <div class="list-row"><div><div class="list-title">{{ a.patientName }} ({{ a.ipp }}) — {{ a.serviceName }}, {{ a.plannedDate | dt: 'date' }}</div>
        <div class="muted">Contact : {{ a.emergencyContactName || '—' }} {{ a.emergencyContactPhone || '' }} · Prise en charge : {{ a.insurer || '—' }}</div></div>
        <div class="row"><span class="badge" [class.badge-wait]="a.status === 'submitted'" [class.badge-ok]="a.status === 'accepted'">{{ label(a.status) }}</span>
          @if (a.status === 'submitted' || a.status === 'needs_info') {
            <button type="button" class="btn btn-ok btn-sm" (click)="review(a.id, 'accepted')">Valider</button>
            <button type="button" class="btn btn-soft btn-sm" (click)="review(a.id, 'needs_info')">Demander un complément</button>
          }</div></div>
    }
  </app-state>
  @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
</section>`,
})
export class StaffAdmissions {
  private api = inject(Api);
  readonly list = resource(() => this.api.get<{ id: string; patientName: string; ipp: string; serviceName: string; plannedDate: string; status: string; insurer: string | null; emergencyContactName: string | null; emergencyContactPhone: string | null }[]>('/staff/admissions'));
  readonly error = signal('');
  label = (s: string) => ({ submitted: 'À vérifier', needs_info: 'Complément demandé', accepted: 'Validée', rejected: 'Refusée' } as Record<string, string>)[s] ?? s;
  async review(id: string, status: string) {
    const note = status === 'needs_info' ? prompt('Précisez le complément demandé (sans information médicale) :') ?? undefined : undefined;
    try { await this.api.post(`/staff/admissions/${id}/review`, { status, note }); await this.list.reload(); } catch (e) { this.error.set(errorMessage(e)); }
  }
}

// ── Factures (secrétariat)
@Component({
  selector: 'app-staff-invoices',
  imports: [FormsModule, DateTimePipe, XofPipe, StateView],
  template: `
<h1 class="page-title">Factures</h1>
<section class="card stack">
  <h2 class="h">Nouvelle facture</h2>
  <form class="grid" (ngSubmit)="create()">
    <label class="field">Patient (nom ou IPP)<input name="q" [(ngModel)]="q" (change)="search()"></label>
    <label class="field">Patient<select name="p" [(ngModel)]="inv.patientId"><option value="">—</option>@for (p of found(); track p.id) { <option [value]="p.id">{{ p.lastName }} {{ p.firstName }} · {{ p.ipp }}</option> }</select></label>
    <label class="field">Libellé<input name="l" [(ngModel)]="inv.label" maxlength="120"></label>
    <label class="field">Montant (FCFA)<input type="number" name="a" [(ngModel)]="inv.amountXof" min="1"></label>
    <button class="btn btn-primary" type="submit" [disabled]="!inv.patientId || !inv.label || !inv.amountXof">Émettre</button>
  </form>
  @if (msg()) { <p class="alert" [class.alert-ok]="ok()" [class.alert-err]="!ok()" role="status">{{ msg() }}</p> }
</section>
<section class="card">
  <app-state [loading]="list.loading()" [error]="list.error()" [empty]="!list.data()?.length" emptyText="Aucune facture." (retry)="list.reload()">
    @for (x of list.data(); track x.id) {
      <div class="list-row"><div><div class="list-title">{{ x.number }} — {{ x.label }}</div><div class="muted">{{ x.patientName }} · {{ x.issuedAt | dt: 'date' }} · {{ x.amountXof | xof }}</div></div>
        <div class="row"><span class="badge" [class.badge-ok]="x.status === 'paid'" [class.badge-wait]="x.status === 'issued'">{{ x.status === 'paid' ? 'Payée' : x.status === 'issued' ? 'À régler' : 'Annulée' }}</span>
          @if (x.status === 'issued') { <button type="button" class="btn btn-dark btn-sm" (click)="pay(x)">Encaisser (espèces)</button> }</div></div>
    }
  </app-state>
</section>
<p class="muted">Le paiement en ligne (Mobile Money, carte) reste désactivé tant que les prérequis contractuels et réglementaires ne sont pas satisfaits.</p>`,
  styles: `.h { font-size: 19px; font-weight: 800; } form.grid { align-items: end; }`,
})
export class StaffInvoices {
  private api = inject(Api);
  q = ''; inv = { patientId: '', label: '', amountXof: 0 };
  readonly found = signal<{ id: string; lastName: string; firstName: string; ipp: string }[]>([]);
  readonly msg = signal(''); readonly ok = signal(true);
  readonly list = resource(() => this.api.get<{ id: string; number: string; label: string; amountXof: number; status: string; issuedAt: string; patientName: string }[]>('/staff/invoices'));
  async search() { if (this.q.trim().length >= 2) this.found.set(await this.api.get('/staff/patients', { q: this.q.trim() })); }
  async create() {
    try { await this.api.post('/staff/invoices', { ...this.inv, amountXof: Number(this.inv.amountXof) }); this.ok.set(true); this.msg.set('Facture émise.'); this.inv = { patientId: '', label: '', amountXof: 0 }; await this.list.reload(); }
    catch (e) { this.ok.set(false); this.msg.set(errorMessage(e)); }
  }
  async pay(x: { id: string; amountXof: number }) {
    try { await this.api.post(`/staff/invoices/${x.id}/payments`, { amountXof: x.amountXof, method: 'cash' }); this.ok.set(true); this.msg.set('Paiement enregistré.'); await this.list.reload(); }
    catch (e) { this.ok.set(false); this.msg.set(errorMessage(e)); }
  }
}

// ── Disponibilités
const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
@Component({
  selector: 'app-staff-availability',
  imports: [FormsModule],
  template: `
<h1 class="page-title">Disponibilités</h1>
<section class="card stack">
  @if (isSecretary()) {
    <label class="field">Praticien<select name="p" [(ngModel)]="practitionerId" (change)="load()"><option value="">—</option>
      @for (p of practitioners(); track p.id) { <option [value]="p.id">{{ p.name }}</option> }</select></label>
  }
  @if (practitionerId) {
    <p class="muted">Plages hebdomadaires (heure de Ouagadougou). Les créneaux sont générés automatiquement selon la durée de consultation.</p>
    @for (w of windows(); track $index; let i = $index) {
      <div class="row">
        <label class="field inline">Jour<select [name]="'d' + i" [(ngModel)]="w.weekday">@for (d of days; track $index) { <option [ngValue]="$index + 1">{{ d }}</option> }</select></label>
        <label class="field inline">De<input type="time" [name]="'s' + i" [(ngModel)]="w.startTime"></label>
        <label class="field inline">À<input type="time" [name]="'e' + i" [(ngModel)]="w.endTime"></label>
        <button type="button" class="btn-link" (click)="remove(i)">Supprimer</button>
      </div>
    }
    <div class="row"><button type="button" class="btn btn-soft" (click)="add()">Ajouter une plage</button><button type="button" class="btn btn-primary" (click)="save()">Enregistrer</button></div>
    @if (msg()) { <p class="alert" [class.alert-ok]="ok()" [class.alert-err]="!ok()" role="status">{{ msg() }}</p> }
  }
</section>`,
  styles: `.inline { flex-direction: row; align-items: center; gap: 6px; } .inline input, .inline select { width: auto; }`,
})
export class StaffAvailability {
  private api = inject(Api);
  private auth = inject(AuthService);
  readonly days = WEEKDAYS;
  readonly isSecretary = computed(() => this.auth.user()?.role === 'secretary');
  practitionerId = '';
  readonly practitioners = signal<{ id: string; name: string }[]>([]);
  readonly windows = signal<{ weekday: number; startTime: string; endTime: string }[]>([]);
  readonly msg = signal(''); readonly ok = signal(true);
  constructor() {
    void (async () => {
      if (this.isSecretary()) this.practitioners.set(await this.api.get('/staff/practitioners'));
      else { const d = await this.api.get<StaffDash>('/staff/dashboard'); this.practitionerId = d.practitionerId ?? ''; await this.load(); }
    })();
  }
  async load() {
    if (!this.practitionerId) return;
    const rows = await this.api.get<{ weekday: number; startTime: string; endTime: string }[]>(`/staff/practitioners/${this.practitionerId}/availabilities`);
    this.windows.set(rows.map((r) => ({ weekday: r.weekday, startTime: r.startTime.slice(0, 5), endTime: r.endTime.slice(0, 5) })));
  }
  add() { this.windows.update((w) => [...w, { weekday: 1, startTime: '08:00', endTime: '12:00' }]); }
  remove(i: number) { this.windows.update((w) => w.filter((_, j) => j !== i)); }
  async save() {
    try { await this.api.put(`/staff/practitioners/${this.practitionerId}/availabilities`, this.windows().map((w) => ({ ...w, weekday: Number(w.weekday) }))); this.ok.set(true); this.msg.set('Disponibilités enregistrées.'); }
    catch (e) { this.ok.set(false); this.msg.set(errorMessage(e)); }
  }
}

// ── Historique des interventions (praticien)
@Component({
  selector: 'app-staff-history',
  imports: [DateTimePipe, StateView],
  template: `
<h1 class="page-title">Historique de mes interventions</h1>
<section class="card">
  <app-state [loading]="list.loading()" [error]="list.error()" [empty]="!list.data()?.length" (retry)="list.reload()">
    <div class="table-wrap"><table class="table"><thead><tr><th scope="col">Date</th><th scope="col">Action</th><th scope="col">Ressource</th><th scope="col">Résultat</th></tr></thead>
      <tbody>@for (l of list.data(); track l.id) { <tr><td>{{ l.createdAt | dt }}</td><td class="list-title">{{ l.action }}</td><td>{{ l.resourceType }}</td><td><span class="badge" [class.badge-ok]="l.outcome === 'success'" [class.badge-no]="l.outcome !== 'success'">{{ l.outcome === 'success' ? 'Succès' : 'Refusé' }}</span></td></tr> }</tbody></table></div>
  </app-state>
</section>`,
})
export class StaffHistory {
  private api = inject(Api);
  readonly list = resource(() => this.api.get<{ id: number; action: string; resourceType: string; outcome: string; createdAt: string }[]>('/staff/history'));
}
