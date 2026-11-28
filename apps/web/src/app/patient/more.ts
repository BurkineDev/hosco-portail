import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorMessage } from '../core/api';
import { AuthService } from '../core/auth';
import { DateTimePipe } from '../core/format';
import { StateView } from '../shared/ui';
import { resource } from '../shared/state';

interface Conv { id: string; subject: string; updatedAt: string }
interface Thread extends Conv { messages: { id: string; body: string; senderName: string; createdAt: string; mine: boolean }[] }

@Component({
  selector: 'app-patient-messages',
  imports: [FormsModule, DateTimePipe, StateView],
  template: `
<h1 class="page-title">Messagerie sécurisée</h1>
<p class="alert alert-urgent" role="note">Ce service n’est pas destiné aux urgences. Réponse sous 48 h ouvrées. En cas d’urgence : 25 36 12 32.</p>
<div class="layout">
  <section class="card list">
    <button type="button" class="btn btn-primary" (click)="composing.set(true); thread.set(null)">Nouveau message</button>
    <app-state [loading]="convs.loading()" [error]="convs.error()" [empty]="!convs.data()?.length" emptyText="Aucune conversation." (retry)="convs.reload()">
      @for (c of convs.data(); track c.id) {
        <button type="button" class="conv" [class.on]="thread()?.id === c.id" (click)="open(c.id)"><span class="list-title">{{ c.subject }}</span><span class="muted">{{ c.updatedAt | dt }}</span></button>
      }
    </app-state>
  </section>
  <section class="card stack thread">
    @if (composing()) {
      <h2 class="h">Nouveau message</h2>
      <label class="field">Destinataire
        <select name="to" [(ngModel)]="to"><option value="">Secrétariat</option>
          @for (p of careTeam.data(); track p.id) { <option [value]="p.id">{{ p.name }} — {{ p.specialty }}</option> }</select></label>
      <label class="field">Objet<input name="subject" [(ngModel)]="subject" maxlength="120"></label>
      <label class="field">Message<textarea name="body" [(ngModel)]="body" maxlength="4000"></textarea></label>
      @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
      <button type="button" class="btn btn-primary" (click)="create()" [disabled]="busy() || subject.length < 3 || !body.trim()">Envoyer</button>
    } @else if (thread(); as t) {
      <h2 class="h">{{ t.subject }}</h2>
      <div class="msgs" aria-live="polite">
        @for (m of t.messages; track m.id) {
          <div class="bubble" [class.mine]="m.mine"><div class="meta">{{ m.mine ? 'Vous' : m.senderName }} · {{ m.createdAt | dt }}</div>{{ m.body }}</div>
        }
      </div>
      <label class="field">Votre réponse<textarea name="reply" [(ngModel)]="reply" maxlength="4000"></textarea></label>
      @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
      <button type="button" class="btn btn-primary send" (click)="send()" [disabled]="busy() || !reply.trim()">Envoyer</button>
    } @else {
      <p class="empty">Sélectionnez une conversation ou écrivez un nouveau message.</p>
    }
  </section>
</div>`,
  styles: `
.layout { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
.list { flex: 1 1 260px; display: flex; flex-direction: column; gap: 8px; }
.thread { flex: 999 1 420px; min-width: 0; }
.conv { text-align: left; display: flex; flex-direction: column; gap: 2px; padding: 12px; border-radius: 8px; border: 0; background: transparent; cursor: pointer; min-height: 44px; }
.conv.on, .conv:hover { background: var(--tint-soft); }
.msgs { display: flex; flex-direction: column; gap: 10px; }
.h { font-size: 19px; font-weight: 800; } .send { align-self: flex-end; }`,
})
export class PatientMessages {
  private api = inject(Api);
  readonly convs = resource(() => this.api.get<Conv[]>('/me/conversations'));
  readonly careTeam = resource(() => this.api.get<{ id: string; name: string; specialty: string }[]>('/me/care-team'));
  readonly thread = signal<Thread | null>(null);
  readonly composing = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  to = ''; subject = ''; body = ''; reply = '';

  async open(id: string) {
    this.composing.set(false); this.error.set('');
    try { this.thread.set(await this.api.get<Thread>(`/me/conversations/${id}`)); } catch (e) { this.error.set(errorMessage(e)); }
  }
  async create() {
    this.busy.set(true); this.error.set('');
    try {
      const c = await this.api.post<Conv>('/me/conversations', { subject: this.subject, body: this.body, practitionerId: this.to || null });
      this.subject = this.body = ''; await this.convs.reload(); await this.open(c.id);
    } catch (e) { this.error.set(errorMessage(e)); } finally { this.busy.set(false); }
  }
  async send() {
    const t = this.thread(); if (!t) return;
    this.busy.set(true); this.error.set('');
    try { await this.api.post(`/me/conversations/${t.id}/messages`, { body: this.reply }); this.reply = ''; await this.open(t.id); }
    catch (e) { this.error.set(errorMessage(e)); } finally { this.busy.set(false); }
  }
}

@Component({
  selector: 'app-patient-admission',
  imports: [FormsModule, DateTimePipe, StateView],
  template: `
<div><h1 class="page-title">Pré-admission</h1><p>Préparez votre admission en ligne pour gagner du temps à l’accueil. Le secrétariat vérifiera vos renseignements.</p></div>
<form class="card stack" (ngSubmit)="submit()">
  <div class="grid">
    <label class="field">Service<select name="serviceId" [(ngModel)]="serviceId" required><option value="" disabled>Choisir…</option>
      @for (s of services.data(); track s.id) { <option [value]="s.id">{{ s.name }}</option> }</select></label>
    <label class="field">Date d’admission prévue<input type="date" name="plannedDate" [(ngModel)]="plannedDate" required></label>
    <label class="field">Personne à prévenir<input name="ecn" [(ngModel)]="emergencyContactName" maxlength="120"></label>
    <label class="field">Téléphone du contact<input type="tel" name="ecp" [(ngModel)]="emergencyContactPhone" maxlength="30"></label>
    <label class="field">Organisme de prise en charge<input name="insurer" [(ngModel)]="insurer" maxlength="120" placeholder="Assurance / mutuelle"></label>
  </div>
  <label class="check"><input type="checkbox" name="consent" [(ngModel)]="consent">J’accepte que mes données soient traitées pour la gestion de mon admission.</label>
  @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
  @if (ok()) { <p class="alert alert-ok" role="status">Demande envoyée. Vous serez notifié de sa validation.</p> }
  <button class="btn btn-primary start" type="submit" [disabled]="busy() || !consent || !serviceId || !plannedDate">Envoyer ma demande</button>
</form>
<section class="card">
  <h2 class="h">Mes demandes</h2>
  <app-state [loading]="list.loading()" [error]="list.error()" [empty]="!list.data()?.length" emptyText="Aucune demande." (retry)="list.reload()">
    @for (a of list.data(); track a.id) {
      <div class="list-row"><div><div class="list-title">{{ a.serviceName }} — {{ a.plannedDate | dt: 'date' }}</div>@if (a.reviewNote) { <div class="muted">{{ a.reviewNote }}</div> }</div>
        <span class="badge" [class.badge-ok]="a.status === 'accepted'" [class.badge-wait]="a.status === 'submitted' || a.status === 'needs_info'" [class.badge-no]="a.status === 'rejected'">{{ label(a.status) }}</span></div>
    }
  </app-state>
</section>`,
  styles: `.start { align-self: flex-start; } .h { font-size: 17px; font-weight: 800; }`,
})
export class PatientAdmission {
  private api = inject(Api);
  readonly services = resource(() => this.api.get<{ id: string; name: string }[]>('/booking/services'));
  readonly list = resource(() => this.api.get<{ id: string; serviceName: string; plannedDate: string; status: string; reviewNote: string | null }[]>('/me/admissions'));
  serviceId = ''; plannedDate = ''; emergencyContactName = ''; emergencyContactPhone = ''; insurer = ''; consent = false;
  readonly busy = signal(false); readonly error = signal(''); readonly ok = signal(false);
  label = (s: string) => ({ submitted: 'Envoyée', needs_info: 'Complément demandé', accepted: 'Validée', rejected: 'Refusée' } as Record<string, string>)[s] ?? s;
  async submit() {
    this.busy.set(true); this.error.set(''); this.ok.set(false);
    try {
      await this.api.post('/me/admissions', { serviceId: this.serviceId, plannedDate: this.plannedDate, emergencyContactName: this.emergencyContactName || undefined, emergencyContactPhone: this.emergencyContactPhone || undefined, insurer: this.insurer || undefined, consent: true });
      this.ok.set(true); await this.list.reload();
    } catch (e) { this.error.set(errorMessage(e)); } finally { this.busy.set(false); }
  }
}

interface Profile { firstName: string; lastName: string; birthDate: string; ipp: string; phone: string | null; email: string; address: string | null; emergencyContactName: string | null; emergencyContactPhone: string | null; insurer: string | null }

@Component({
  selector: 'app-patient-profile',
  imports: [FormsModule, DateTimePipe, StateView],
  template: `
<h1 class="page-title">Profil et sécurité</h1>
<div class="grid two">
  <section class="card stack">
    <h2 class="h">Coordonnées</h2>
    <app-state [loading]="p.loading()" [error]="p.error()" (retry)="p.reload()">
      @if (p.data(); as v) {
        <p><strong>{{ v.firstName }} {{ v.lastName }}</strong> · né(e) le {{ v.birthDate | dt: 'date' }} · {{ v.ipp }}</p>
        <form class="stack" (ngSubmit)="save()">
          <label class="field">Téléphone<input type="tel" name="phone" [(ngModel)]="form.phone" maxlength="30"></label>
          <label class="field">Adresse<input name="address" [(ngModel)]="form.address" maxlength="200"></label>
          <label class="field">Personne à prévenir<input name="ecn" [(ngModel)]="form.emergencyContactName" maxlength="120"></label>
          <label class="field">Téléphone de la personne à prévenir<input type="tel" name="ecp" [(ngModel)]="form.emergencyContactPhone" maxlength="30"></label>
          <p class="muted">Nom, date de naissance et numéro de dossier sont modifiables uniquement par le secrétariat.</p>
          @if (msg()) { <p class="alert alert-ok" role="status">{{ msg() }}</p> }
          @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
          <button class="btn btn-primary start" type="submit">Enregistrer</button>
        </form>
      }
    </app-state>
  </section>
  <section class="card stack">
    <h2 class="h">Sécurité</h2>
    <div class="row between"><span>Vérification en deux étapes (code par e-mail)</span><span class="badge badge-ok">Activée</span></div>
    <h3 class="sub">Sessions actives</h3>
    @for (s of sessions(); track s.token) {
      <div class="list-row"><span class="muted">{{ agent(s.userAgent) }} · ouverte le {{ s.createdAt | dt }}</span>
        <button type="button" class="btn-link" (click)="revoke(s.token)">Révoquer</button></div>
    }
    <button type="button" class="btn btn-outline start" (click)="revokeOthers()">Déconnecter mes autres appareils</button>
    <h3 class="sub">Changer le mot de passe</h3>
    <form class="stack" (ngSubmit)="changePassword()">
      <label class="field">Mot de passe actuel<input type="password" name="cur" [(ngModel)]="cur" autocomplete="current-password"></label>
      <label class="field">Nouveau mot de passe<input type="password" name="nw" [(ngModel)]="nw" autocomplete="new-password" minlength="10"></label>
      @if (pwMsg()) { <p class="alert" [class.alert-ok]="pwOk()" [class.alert-err]="!pwOk()" role="status">{{ pwMsg() }}</p> }
      <button class="btn btn-dark start" type="submit" [disabled]="!cur || nw.length < 10">Modifier</button>
    </form>
  </section>
</div>`,
  styles: `.two { grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); } .h { font-size: 17px; font-weight: 800; } .sub { font-size: 15px; margin-top: 8px; } .start { align-self: flex-start; }`,
})
export class PatientProfile {
  private api = inject(Api);
  private auth = inject(AuthService);
  form = { phone: '', address: '', emergencyContactName: '', emergencyContactPhone: '' };
  cur = ''; nw = '';
  readonly msg = signal(''); readonly error = signal(''); readonly pwMsg = signal(''); readonly pwOk = signal(false);
  readonly sessions = signal<{ token: string; userAgent: string | null; createdAt: string }[]>([]);
  readonly p = resource(async () => {
    const v = await this.api.get<Profile>('/me/profile');
    this.form = { phone: v.phone ?? '', address: v.address ?? '', emergencyContactName: v.emergencyContactName ?? '', emergencyContactPhone: v.emergencyContactPhone ?? '' };
    return v;
  });
  constructor() { void this.loadSessions(); }
  agent = (ua: string | null) => (ua ? (/Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Navigateur') : 'Appareil');
  async loadSessions() { try { this.sessions.set(await this.auth.listSessions()); } catch { /* ignoré */ } }
  async save() {
    this.msg.set(''); this.error.set('');
    try { await this.api.patch('/me/profile', this.form); this.msg.set('Coordonnées enregistrées.'); } catch (e) { this.error.set(errorMessage(e)); }
  }
  async revoke(token: string) { await this.auth.revokeSession(token).catch(() => {}); await this.loadSessions(); }
  async revokeOthers() { await this.auth.revokeOtherSessions().catch(() => {}); await this.loadSessions(); }
  async changePassword() {
    this.pwMsg.set('');
    if (!/\d/.test(this.nw) || !/[A-Za-z]/.test(this.nw)) { this.pwOk.set(false); return this.pwMsg.set('Le mot de passe doit contenir des lettres et des chiffres.'); }
    try { await this.auth.changePassword(this.cur, this.nw); this.pwOk.set(true); this.pwMsg.set('Mot de passe modifié. Vos autres sessions ont été fermées.'); this.cur = this.nw = ''; await this.loadSessions(); }
    catch (e) { this.pwOk.set(false); this.pwMsg.set(errorMessage(e)); }
  }
}
