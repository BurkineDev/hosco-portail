import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { KeyValuePipe } from '@angular/common';
import { Api, errorMessage } from '../core/api';
import { DateTimePipe } from '../core/format';
import { Shell, NavItem } from '../shared/shell';
import { StateView } from '../shared/ui';
import { resource } from '../shared/state';

@Component({
  selector: 'app-admin-shell',
  imports: [Shell],
  template: `
<div class="demo-banner" role="note">Ce rôle n’a aucun accès au contenu médical des patients : seules les métadonnées techniques sont visibles.</div>
<app-shell [nav]="nav" title="HOSCO · Administration" subtitle="Administration technique" [dark]="true" />`,
})
export class AdminShell {
  readonly nav: NavItem[] = [
    { label: 'Utilisateurs', path: '/admin', exact: true },
    { label: 'Services médicaux', path: '/admin/services' },
    { label: 'Rôles et permissions', path: '/admin/permissions' },
    { label: 'Journal d’audit', path: '/admin/audit' },
    { label: 'Supervision et incidents', path: '/admin/supervision' },
    { label: 'Fonctionnalités et conservation', path: '/admin/configuration' },
  ];
}

interface U { id: string; name: string; email: string; role: string; active: boolean; twoFactorEnabled: boolean; lastSessionAt: string | null; serviceName: string | null; canValidate: boolean | null }
const ROLE: Record<string, string> = { practitioner: 'Professionnel', secretary: 'Secrétariat', admin: 'Administration' };

@Component({
  selector: 'app-admin-users',
  imports: [FormsModule, DateTimePipe, StateView],
  template: `
<h1 class="page-title">Utilisateurs du personnel</h1>
@if (msg()) { <p class="alert" [class.alert-ok]="ok()" [class.alert-err]="!ok()" role="status">{{ msg() }}</p> }
<section class="card">
  <app-state [loading]="users.loading()" [error]="users.error()" (retry)="users.reload()">
    <div class="table-wrap"><table class="table">
      <thead><tr><th scope="col">Nom</th><th scope="col">Rôle</th><th scope="col">Service</th><th scope="col">Double facteur</th><th scope="col">Dernière connexion</th><th scope="col">Actions</th></tr></thead>
      <tbody>@for (u of users.data(); track u.id) {
        <tr [class.off]="!u.active"><td><div class="list-title">{{ u.name }}</div><div class="muted">{{ u.email }}</div></td>
          <td>{{ role(u.role) }}@if (u.canValidate) { <span class="badge badge-ok">valideur</span> }</td><td>{{ u.serviceName || '—' }}</td>
          <td><span class="badge" [class.badge-ok]="u.twoFactorEnabled" [class.badge-wait]="!u.twoFactorEnabled">{{ u.twoFactorEnabled ? 'Activé' : 'À configurer' }}</span></td>
          <td>{{ u.lastSessionAt ? (u.lastSessionAt | dt) : 'Jamais' }}</td>
          <td><div class="row">
            <button type="button" class="btn btn-soft btn-sm" (click)="toggle(u)">{{ u.active ? 'Désactiver' : 'Réactiver' }}</button>
            @if (u.role === 'practitioner') { <button type="button" class="btn btn-soft btn-sm" (click)="toggleValidator(u)">{{ u.canValidate ? 'Retirer valideur' : 'Rendre valideur' }}</button> }
            <button type="button" class="btn btn-soft btn-sm danger" (click)="revoke(u)">Révoquer les sessions</button>
          </div></td></tr>
      }</tbody></table></div>
  </app-state>
</section>
<section class="card stack">
  <h2 class="h">Ajouter un membre du personnel</h2>
  <form class="grid" (ngSubmit)="create()">
    <label class="field">Nom complet<input name="n" [(ngModel)]="nu.name" required></label>
    <label class="field">E-mail professionnel<input type="email" name="e" [(ngModel)]="nu.email" required></label>
    <label class="field">Rôle<select name="r" [(ngModel)]="nu.role"><option value="practitioner">Professionnel de santé</option><option value="secretary">Secrétariat</option><option value="admin">Administration</option></select></label>
    @if (nu.role === 'practitioner') {
      <label class="field">Service<select name="s" [(ngModel)]="nu.serviceId"><option value="">—</option>@for (s of services.data(); track s.id) { <option [value]="s.id">{{ s.name }}</option> }</select></label>
      <label class="field">Spécialité<input name="sp" [(ngModel)]="nu.specialty"></label>
      <label class="check"><input type="checkbox" name="cv" [(ngModel)]="nu.canValidate">Habilité à valider les documents</label>
    }
    <button class="btn btn-primary" type="submit" [disabled]="!nu.name || !nu.email">Créer le compte</button>
  </form>
  <p class="muted">L’utilisateur reçoit un e-mail et définit lui-même son mot de passe. La vérification en deux étapes est activée d’office.</p>
</section>`,
  styles: `.h { font-size: 19px; font-weight: 800; } .off { opacity: .55; } .danger { color: var(--no); } form.grid { align-items: end; }`,
})
export class AdminUsers {
  private api = inject(Api);
  readonly users = resource(() => this.api.get<U[]>('/admin/users'));
  readonly services = resource(() => this.api.get<{ id: string; name: string }[]>('/admin/services'));
  readonly msg = signal(''); readonly ok = signal(true);
  nu = { name: '', email: '', role: 'practitioner', serviceId: '', specialty: '', canValidate: false };
  role = (r: string) => ROLE[r] ?? r;
  private async act(fn: () => Promise<unknown>, m: string) {
    try { await fn(); this.ok.set(true); this.msg.set(m); await this.users.reload(); } catch (e) { this.ok.set(false); this.msg.set(errorMessage(e)); }
  }
  toggle(u: U) { return this.act(() => this.api.patch(`/admin/users/${u.id}`, { active: !u.active }), u.active ? 'Compte désactivé et sessions fermées.' : 'Compte réactivé.'); }
  toggleValidator(u: U) { return this.act(() => this.api.patch(`/admin/users/${u.id}`, { canValidate: !u.canValidate }), 'Habilitation mise à jour.'); }
  revoke(u: U) { return this.act(() => this.api.post(`/admin/users/${u.id}/revoke-sessions`), 'Sessions révoquées.'); }
  create() {
    const body = { name: this.nu.name, email: this.nu.email, role: this.nu.role, practitioner: this.nu.role === 'practitioner' ? { serviceId: this.nu.serviceId, specialty: this.nu.specialty, canValidate: this.nu.canValidate } : undefined };
    return this.act(async () => { await this.api.post('/admin/users', body); this.nu = { name: '', email: '', role: 'practitioner', serviceId: '', specialty: '', canValidate: false }; }, 'Compte créé. Un e-mail a été envoyé.');
  }
}

@Component({
  selector: 'app-admin-services',
  imports: [FormsModule, StateView],
  template: `
<h1 class="page-title">Services médicaux</h1>
<section class="card">
  <app-state [loading]="list.loading()" [error]="list.error()" (retry)="list.reload()">
    @for (s of list.data(); track s.id) {
      <div class="list-row"><span class="list-title">{{ s.name }}</span><div class="row">
        <label class="check"><input type="checkbox" [checked]="s.bookable" (change)="patch(s.id, { bookable: !s.bookable })">Réservable en ligne</label>
        <label class="check"><input type="checkbox" [checked]="s.active" (change)="patch(s.id, { active: !s.active })">Actif</label></div></div>
    }
  </app-state>
</section>
<form class="card row" (ngSubmit)="add()"><label class="field grow">Nouveau service<input name="n" [(ngModel)]="name"></label><button class="btn btn-primary" type="submit" [disabled]="name.length < 2">Ajouter</button></form>
@if (err()) { <p class="alert alert-err" role="alert">{{ err() }}</p> }`,
  styles: `.grow { flex: 1 1 260px; } form.row { align-items: end; }`,
})
export class AdminServices {
  private api = inject(Api);
  readonly list = resource(() => this.api.get<{ id: string; name: string; bookable: boolean; active: boolean }[]>('/admin/services'));
  readonly err = signal('');
  name = '';
  async patch(id: string, body: object) { try { await this.api.patch(`/admin/services/${id}`, body); await this.list.reload(); } catch (e) { this.err.set(errorMessage(e)); } }
  async add() { try { await this.api.post('/admin/services', { name: this.name }); this.name = ''; await this.list.reload(); } catch (e) { this.err.set(errorMessage(e)); } }
}

@Component({
  selector: 'app-admin-permissions',
  imports: [KeyValuePipe, StateView],
  template: `
<h1 class="page-title">Matrice des permissions</h1>
<p class="muted">Appliquée côté serveur sur chaque route. Les professionnels n’accèdent qu’aux patients pour lesquels ils ont un droit d’accès actif ; les patients uniquement à leurs propres données publiées.</p>
<section class="card">
  <app-state [loading]="m.loading()" [error]="m.error()" (retry)="m.reload()">
    <div class="table-wrap"><table class="table">
      <thead><tr><th scope="col">Permission</th>@for (r of roles; track r) { <th scope="col">{{ label[r] }}</th> }</tr></thead>
      <tbody>@for (p of m.data() | keyvalue; track p.key) {
        <tr><td class="list-title">{{ p.key }}</td>@for (r of roles; track r) { <td>@if (p.value.includes(r)) { <span class="badge badge-ok">Oui</span> } @else { <span class="muted">—</span> }</td> }</tr>
      }</tbody></table></div>
  </app-state>
</section>`,
})
export class AdminPermissions {
  private api = inject(Api);
  readonly roles = ['patient', 'practitioner', 'secretary', 'admin'];
  readonly label: Record<string, string> = { patient: 'Patient', practitioner: 'Professionnel', secretary: 'Secrétariat', admin: 'Admin technique' };
  readonly m = resource(() => this.api.get<Record<string, string[]>>('/admin/permissions'));
}

@Component({
  selector: 'app-admin-audit',
  imports: [FormsModule, DateTimePipe, StateView],
  template: `
<div class="row between"><h1 class="page-title">Journal d’audit</h1>
  <div class="row"><label class="field inline">Action<input name="a" [(ngModel)]="action" placeholder="ex. document" (change)="list.reload()"></label>
    <label class="field inline">Résultat<select name="o" [(ngModel)]="outcome" (change)="list.reload()"><option value="">Tous</option><option value="success">Succès</option><option value="denied">Refusé</option></select></label></div></div>
<p class="muted">Journal en ajout seul, non modifiable. Les identifiants patients sont pseudonymisés pour ce rôle.</p>
<section class="card">
  <app-state [loading]="list.loading()" [error]="list.error()" [empty]="!list.data()?.length" (retry)="list.reload()">
    <div class="table-wrap"><table class="table">
      <thead><tr><th scope="col">Horodatage</th><th scope="col">Acteur</th><th scope="col">Action</th><th scope="col">Ressource</th><th scope="col">Patient</th><th scope="col">Résultat</th></tr></thead>
      <tbody>@for (l of list.data(); track l.id) {
        <tr><td>{{ l.createdAt | dt }}</td><td>{{ l.actorName || l.actorRole || 'Système' }}</td><td class="list-title">{{ l.action }}</td><td>{{ l.resourceType }}</td><td>{{ l.patientRef || '—' }}</td>
          <td><span class="badge" [class.badge-ok]="l.outcome === 'success'" [class.badge-no]="l.outcome === 'denied'">{{ l.outcome === 'success' ? 'Succès' : l.outcome === 'denied' ? 'Refusé' : 'Erreur' }}</span></td></tr>
      }</tbody></table></div>
  </app-state>
</section>`,
  styles: `.inline { flex-direction: row; align-items: center; gap: 6px; } .inline input, .inline select { width: auto; }`,
})
export class AdminAudit {
  private api = inject(Api);
  action = ''; outcome = '';
  readonly list = resource(() => this.api.get<{ id: number; createdAt: string; actorName: string | null; actorRole: string | null; action: string; resourceType: string; patientRef: string | null; outcome: string }[]>('/admin/audit', { action: this.action || undefined, outcome: this.outcome || undefined, limit: 200 }));
}

@Component({
  selector: 'app-admin-supervision',
  imports: [FormsModule, DateTimePipe, StateView],
  template: `
<h1 class="page-title">Supervision et incidents</h1>
<div class="grid">
  <section class="card stack">
    <h2 class="h">État technique</h2>
    <app-state [loading]="h.loading()" [error]="h.error()" (retry)="h.reload()">
      @if (h.data(); as v) {
        <div class="list-row"><span>Base de données</span><span class="badge badge-ok">Opérationnelle · {{ v.database.latencyMs }} ms</span></div>
        <div class="list-row"><span>Migrations appliquées</span><strong>{{ v.database.migrations }}</strong></div>
        <div class="list-row"><span>Stockage des documents</span><strong>{{ v.storage === 'r2' ? 'Cloudflare R2 (chiffré)' : 'Local (chiffré)' }}</strong></div>
        <div class="list-row"><span>E-mails</span><strong>{{ v.mail }}</strong></div>
        <div class="list-row"><span>Accès refusés (24 h)</span><strong>{{ v.deniedAccessLast24h }}</strong></div>
      }
    </app-state>
  </section>
  <section class="card stack">
    <h2 class="h">Incidents</h2>
    <form class="row" (ngSubmit)="declare()"><label class="field grow">Titre<input name="t" [(ngModel)]="title"></label>
      <label class="field">Gravité<select name="s" [(ngModel)]="severity"><option value="low">Faible</option><option value="medium">Moyenne</option><option value="high">Élevée</option><option value="critical">Critique</option></select></label>
      <button class="btn btn-primary" type="submit" [disabled]="title.length < 3">Déclarer</button></form>
    @for (i of incidents.data(); track i.id) {
      <div class="list-row"><div><div class="list-title">{{ i.title }}</div><div class="muted">{{ i.createdAt | dt }} · gravité {{ i.severity }}</div></div>
        <div class="row"><span class="badge" [class.badge-ok]="i.status === 'resolved'" [class.badge-wait]="i.status !== 'resolved'">{{ i.status === 'resolved' ? 'Résolu' : i.status === 'investigating' ? 'En analyse' : 'Ouvert' }}</span>
          @if (i.status !== 'resolved') { <button type="button" class="btn btn-soft btn-sm" (click)="resolve(i.id)">Marquer résolu</button> }</div></div>
    } @empty { <p class="empty">Aucun incident.</p> }
  </section>
</div>`,
  styles: `.h { font-size: 19px; font-weight: 800; } .grow { flex: 1 1 200px; } form.row { align-items: end; }`,
})
export class AdminSupervision {
  private api = inject(Api);
  title = ''; severity = 'low';
  readonly h = resource(() => this.api.get<{ database: { latencyMs: number; migrations: number }; storage: string; mail: string; deniedAccessLast24h: number }>('/admin/health'));
  readonly incidents = resource(() => this.api.get<{ id: string; title: string; severity: string; status: string; createdAt: string }[]>('/admin/incidents'));
  async declare() { await this.api.post('/admin/incidents', { title: this.title, severity: this.severity }); this.title = ''; await this.incidents.reload(); }
  async resolve(id: string) { await this.api.patch(`/admin/incidents/${id}`, { status: 'resolved' }); await this.incidents.reload(); }
}

@Component({
  selector: 'app-admin-config',
  imports: [FormsModule, StateView],
  template: `
<h1 class="page-title">Fonctionnalités et conservation des données</h1>
<section class="card stack">
  <h2 class="h">Fonctionnalités (feature flags)</h2>
  <app-state [loading]="flags.loading()" [error]="flags.error()" (retry)="flags.reload()">
    @for (f of flags.data(); track f.key) {
      <label class="list-row"><span><span class="list-title">{{ f.description }}</span>@if (f.locked) { <span class="muted"> — verrouillé : prérequis techniques, contractuels ou réglementaires non satisfaits</span> }</span>
        <input type="checkbox" class="toggle" [checked]="f.enabled" [disabled]="f.locked" (change)="toggle(f.key, !f.enabled)"></label>
    }
  </app-state>
</section>
<section class="card stack">
  <h2 class="h">Politique de conservation</h2>
  <div class="grid">
    <label class="field">Journal d’audit (jours)<input type="number" name="a" [(ngModel)]="ret['retention.audit_logs_days']" min="365"></label>
    <label class="field">Notifications (jours)<input type="number" name="n" [(ngModel)]="ret['retention.notifications_days']" min="30"></label>
    <label class="field">Sessions expirées (jours)<input type="number" name="s" [(ngModel)]="ret['retention.expired_sessions_days']" min="1"></label>
  </div>
  <button type="button" class="btn btn-primary start" (click)="saveRetention()">Enregistrer</button>
</section>
@if (msg()) { <p class="alert" [class.alert-ok]="ok()" [class.alert-err]="!ok()" role="status">{{ msg() }}</p> }`,
  styles: `.h { font-size: 19px; font-weight: 800; } .toggle { width: 22px; height: 22px; } .start { align-self: flex-start; }`,
})
export class AdminConfig {
  private api = inject(Api);
  readonly flags = resource(() => this.api.get<{ key: string; description: string; enabled: boolean; locked: boolean }[]>('/admin/feature-flags'));
  readonly msg = signal(''); readonly ok = signal(true);
  ret: Record<string, number> = { 'retention.audit_logs_days': 3650, 'retention.notifications_days': 365, 'retention.expired_sessions_days': 7 };
  constructor() { this.api.get<Record<string, number>>('/admin/settings').then((s) => (this.ret = { ...this.ret, ...s })).catch(() => {}); }
  async toggle(key: string, enabled: boolean) {
    try { await this.api.patch(`/admin/feature-flags/${key}`, { enabled }); this.ok.set(true); this.msg.set('Fonctionnalité mise à jour.'); } catch (e) { this.ok.set(false); this.msg.set(errorMessage(e)); }
    await this.flags.reload();
  }
  async saveRetention() {
    try { await this.api.put('/admin/settings', Object.fromEntries(Object.entries(this.ret).map(([k, v]) => [k, Number(v)]))); this.ok.set(true); this.msg.set('Politique de conservation enregistrée.'); }
    catch (e) { this.ok.set(false); this.msg.set(errorMessage(e)); }
  }
}
