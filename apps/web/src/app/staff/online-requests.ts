import { Component, inject, signal } from '@angular/core';
import { Api, errorMessage } from '../core/api';
import { DateTimePipe } from '../core/format';
import { StateView } from '../shared/ui';
import { resource } from '../shared/state';

interface Candidate { id: string; ipp: string; lastName: string; firstName: string; birthDate: string; phone: string | null }
interface OnlineRequest {
  id: string; createdAt: string; lastName: string; firstName: string; birthDate: string; phone: string; email: string | null;
  startsAt: string; practitionerName: string; serviceName: string; candidates: Candidate[];
}

/** Secrétariat : demandes de rendez-vous faites sans compte depuis le site public. */
@Component({
  selector: 'app-staff-online-requests',
  imports: [DateTimePipe, StateView],
  template: `
<div><h1 class="page-title">Demandes de rendez-vous en ligne</h1>
<p>Demandes faites sans compte depuis le site. Le créneau est déjà réservé. Vérifiez l’identité (rappel si besoin), rattachez la demande au bon dossier, puis le rendez-vous est confirmé.</p></div>
@if (flash()) { <p class="alert" [class.alert-ok]="ok()" [class.alert-err]="!ok()" role="status">{{ flash() }}</p> }
<app-state [loading]="list.loading()" [error]="list.error()" [empty]="!list.data()?.length" emptyText="Aucune demande en attente." (retry)="list.reload()">
  @for (r of list.data(); track r.id) {
    <section class="card stack">
      <div class="row between">
        <div>
          <h2 class="h">{{ r.firstName }} {{ r.lastName }} <span class="muted">· né(e) le {{ r.birthDate | dt: 'date' }}</span></h2>
          <p class="cap"><strong>{{ r.startsAt | dt }}</strong> — {{ r.serviceName }} · {{ r.practitionerName }}</p>
          <p class="muted">Tél. <a [href]="'tel:' + r.phone">{{ r.phone }}</a>@if (r.email) { · {{ r.email }} <span class="badge badge-ok">e-mail vérifié</span> } @else { <span class="badge badge-wait">à rappeler</span> } · reçue {{ r.createdAt | dt }}</p>
        </div>
      </div>
      @if (r.candidates.length) {
        <div class="stack match">
          <p class="list-title">Dossier(s) existant(s) correspondant(s)</p>
          @for (c of r.candidates; track c.id) {
            <div class="list-row"><span>{{ c.lastName }} {{ c.firstName }} · {{ c.ipp }} · {{ c.birthDate | dt: 'date' }}@if (c.phone) { · {{ c.phone }} }</span>
              <button type="button" class="btn btn-ok btn-sm" [disabled]="busy()" (click)="link(r, c)">Rattacher à ce dossier et confirmer</button></div>
          }
          <p class="muted">En cas de doute sur l’identité, appelez le demandeur avant de rattacher.</p>
        </div>
      } @else {
        <p class="muted">Aucun dossier existant ne correspond (même date de naissance et même nom ou téléphone).</p>
      }
      <div class="row">
        <button type="button" class="btn btn-primary btn-sm" [disabled]="busy()" (click)="createPatient(r)">Nouveau dossier et confirmer</button>
        <button type="button" class="btn btn-soft btn-sm danger" [disabled]="busy()" (click)="reject(r)">Refuser (libérer le créneau)</button>
      </div>
    </section>
  }
</app-state>`,
  styles: `.h { font-size: 18px; font-weight: 800; } .cap { display: inline-block; } .cap::first-letter { text-transform: uppercase; } .match { background: var(--bg); border-radius: 8px; padding: 12px 14px; gap: 6px; } .danger { color: var(--no); }`,
})
export class StaffOnlineRequests {
  private api = inject(Api);
  readonly list = resource(() => this.api.get<OnlineRequest[]>('/staff/appointment-requests'));
  readonly busy = signal(false); readonly flash = signal(''); readonly ok = signal(true);

  private async act(fn: () => Promise<string>) {
    this.busy.set(true);
    try { this.ok.set(true); this.flash.set(await fn()); await this.list.reload(); }
    catch (e) { this.ok.set(false); this.flash.set(errorMessage(e)); }
    finally { this.busy.set(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  }
  link(r: OnlineRequest, c: Candidate) {
    if (!confirm(`Rattacher la demande de ${r.firstName} ${r.lastName} au dossier ${c.ipp} ?`)) return;
    return this.act(async () => { await this.api.post(`/staff/appointment-requests/${r.id}/link`, { patientId: c.id, confirm: true }); return `Rattachée au dossier ${c.ipp}. Rendez-vous confirmé.`; });
  }
  createPatient(r: OnlineRequest) {
    const invite = !!r.email && confirm('Envoyer aussi une invitation à l’espace patient par e-mail ?');
    return this.act(async () => {
      const res = await this.api.post<{ ipp: string; invitationCode: string | null }>(`/staff/appointment-requests/${r.id}/create-patient`, { confirm: true, invite });
      return `Dossier ${res.ipp} créé, rendez-vous confirmé.${res.invitationCode ? ` Code d’invitation : ${res.invitationCode}` : ''} Pièce d’identité à vérifier à l’accueil.`;
    });
  }
  reject(r: OnlineRequest) {
    if (!confirm('Refuser cette demande et libérer le créneau ?')) return;
    return this.act(async () => { await this.api.post(`/staff/appointment-requests/${r.id}/reject`, {}); return 'Demande refusée, créneau libéré.'; });
  }
}
