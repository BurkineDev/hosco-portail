import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorMessage } from '../core/api';
import { APPOINTMENT_STATUS, DateTimePipe, fmtDateTime, fmtDay, fmtTime } from '../core/format';
import { StateView, Badge } from '../shared/ui';
import { resource } from '../shared/state';

interface Service { id: string; name: string }
interface Practitioner { id: string; name: string; specialty: string; serviceId: string }
interface Slots { days: { date: string; slots: { startsAt: string; available: boolean }[] }[] }
interface Appointment { id: string; startsAt: string; status: string; serviceName: string; practitionerName: string; practitionerId: string; reason: string | null }

@Component({
  selector: 'app-patient-appointments',
  imports: [FormsModule, DateTimePipe, StateView, Badge],
  template: `
<h1 class="page-title">{{ rescheduling() ? 'Reporter le rendez-vous' : 'Prendre rendez-vous' }}</h1>
<ol class="steps" aria-label="Étapes de réservation">
  @for (s of stepLabels; track s; let i = $index) { <li [class.done]="step() > i" [attr.aria-current]="step() === i + 1 ? 'step' : null">{{ i + 1 }}. {{ s }}</li> }
</ol>

<section class="card stack">
  @switch (step()) {
    @case (1) {
      <h2 class="h">1. Choisissez un service médical</h2>
      <app-state [loading]="services.loading()" [error]="services.error()" (retry)="services.reload()">
        <div class="grid choices">@for (s of services.data(); track s.id) {
          <button type="button" class="choice" [class.selected]="service()?.id === s.id" (click)="pickService(s)">{{ s.name }}</button>
        }</div>
      </app-state>
    }
    @case (2) {
      <h2 class="h">2. Choisissez un professionnel — {{ service()?.name }}</h2>
      @if (practitioners().length) {
        <div class="grid choices">@for (p of practitioners(); track p.id) {
          <button type="button" class="choice" (click)="pickPractitioner(p)"><div>{{ p.name }}</div><div class="muted">{{ p.specialty }}</div></button>
        }</div>
      } @else { <p class="empty">Aucun professionnel disponible pour ce service.</p> }
      <button type="button" class="btn-link back" (click)="step.set(1)">← Retour</button>
    }
    @case (3) {
      <h2 class="h">3. Créneaux disponibles — {{ practitioner()?.name }}</h2>
      <div class="row">
        <button type="button" class="btn btn-soft btn-sm" (click)="shiftWeek(-7)" [disabled]="weekOffset() === 0">← Semaine précédente</button>
        <button type="button" class="btn btn-soft btn-sm" (click)="shiftWeek(7)">Semaine suivante →</button>
      </div>
      @if (slotsLoading()) { <div class="skeleton" style="height: 120px" aria-busy="true"></div> }
      @else {
        @for (d of slots()?.days; track d.date) {
          <div class="stack day"><div class="list-title cap">{{ day(d.date) }}</div>
            <div class="row">@for (s of d.slots; track s.startsAt) {
              <button type="button" class="slot" [disabled]="!s.available" [class.selected]="slot() === s.startsAt" (click)="pickSlot(s.startsAt)"
                [attr.aria-label]="time(s.startsAt) + (s.available ? ', disponible' : ', indisponible')">{{ time(s.startsAt) }}</button>
            }</div></div>
        } @empty { <p class="empty">Aucun créneau cette semaine. Essayez la semaine suivante.</p> }
      }
      <p class="muted">Les créneaux barrés sont déjà réservés. La disponibilité est revérifiée au moment de la confirmation.</p>
      <button type="button" class="btn-link back" (click)="rescheduling() ? cancelReschedule() : step.set(2)">← Retour</button>
    }
    @case (4) {
      <h2 class="h">4. Confirmation</h2>
      <dl class="recap">
        <dt>Service</dt><dd>{{ service()?.name }}</dd>
        <dt>Professionnel</dt><dd>{{ practitioner()?.name }}</dd>
        <dt>Date et heure</dt><dd class="cap">{{ slotLabel() }}</dd>
      </dl>
      @if (!rescheduling()) {
        <label class="field">Motif (facultatif, sans détail médical)<input name="reason" [(ngModel)]="reason" maxlength="200" placeholder="Ex. : suivi, renouvellement"></label>
      }
      @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
      @if (success()) { <p class="alert alert-ok" role="status">{{ success() }}</p> }
      <div class="row">
        @if (!success()) {
          <button type="button" class="btn btn-primary" (click)="confirm()" [disabled]="busy()">{{ busy() ? 'Réservation…' : 'Confirmer le rendez-vous' }}</button>
          <button type="button" class="btn btn-outline" (click)="step.set(3)">Modifier</button>
        } @else {
          <button type="button" class="btn btn-outline" (click)="restart()">Prendre un autre rendez-vous</button>
        }
      </div>
    }
  }
</section>

<section class="card">
  <h2 class="h">Mes rendez-vous</h2>
  <app-state [loading]="history.loading()" [error]="history.error()" [empty]="!history.data()?.length" emptyText="Aucun rendez-vous." (retry)="history.reload()">
    <div class="table-wrap"><table class="table">
      <thead><tr><th scope="col">Date</th><th scope="col">Service</th><th scope="col">Professionnel</th><th scope="col">Statut</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>@for (a of history.data(); track a.id) {
        <tr><td>{{ a.startsAt | dt }}</td><td>{{ a.serviceName }}</td><td>{{ a.practitionerName }}</td><td><app-badge [value]="a.status" [map]="statusMap" /></td>
          <td><div class="row">@if (isActive(a)) {
            <button type="button" class="btn btn-soft btn-sm" (click)="startReschedule(a)">Reporter</button>
            <button type="button" class="btn btn-soft btn-sm danger" (click)="cancel(a)">Annuler</button>
          }</div></td></tr>
      }</tbody>
    </table></div>
  </app-state>
  @if (listError()) { <p class="alert alert-err" role="alert">{{ listError() }}</p> }
</section>`,
  styles: `
.h { font-size: 19px; font-weight: 800; }
.choices { grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
.back { align-self: flex-start; } .cap { display: inline-block; } .cap::first-letter { text-transform: uppercase; } .day { gap: 8px; }
.recap { margin: 0; display: grid; grid-template-columns: minmax(120px, 160px) 1fr; gap: 8px 16px; background: var(--bg); border-radius: 10px; padding: 18px; }
.recap dt { font-weight: 600; } .recap dd { margin: 0; color: var(--ink); font-weight: 700; }
.danger { color: var(--no); }`,
})
export class PatientAppointments {
  private api = inject(Api);
  readonly stepLabels = ['Service', 'Professionnel', 'Créneau', 'Confirmation'];
  readonly statusMap = APPOINTMENT_STATUS;
  readonly step = signal(1);
  readonly service = signal<Service | null>(null);
  readonly practitioner = signal<Practitioner | null>(null);
  readonly practitioners = signal<Practitioner[]>([]);
  readonly slot = signal<string | null>(null);
  readonly slots = signal<Slots | null>(null);
  readonly slotsLoading = signal(false);
  readonly weekOffset = signal(0);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly listError = signal('');
  readonly rescheduling = signal<Appointment | null>(null);
  reason = '';

  readonly services = resource(() => this.api.get<Service[]>('/booking/services'));
  readonly history = resource(() => this.api.get<Appointment[]>('/me/appointments'));
  readonly slotLabel = computed(() => (this.slot() ? fmtDateTime(this.slot()!) : ''));
  day = fmtDay; time = fmtTime;
  isActive = (a: Appointment) => (a.status === 'pending' || a.status === 'confirmed') && new Date(a.startsAt) > new Date();

  async pickService(s: Service) {
    this.service.set(s); this.step.set(2);
    try { this.practitioners.set(await this.api.get<Practitioner[]>('/booking/practitioners', { serviceId: s.id })); } catch { this.practitioners.set([]); }
  }
  async pickPractitioner(p: Practitioner) { this.practitioner.set(p); this.weekOffset.set(0); this.step.set(3); await this.loadSlots(); }
  async shiftWeek(delta: number) { this.weekOffset.update((w) => Math.max(0, w + delta)); await this.loadSlots(); }
  private async loadSlots() {
    this.slotsLoading.set(true);
    const from = new Date(Date.now() + this.weekOffset() * 86400000).toISOString().slice(0, 10);
    try { this.slots.set(await this.api.get<Slots>('/booking/slots', { practitionerId: this.practitioner()!.id, from, days: 7 })); }
    catch (e) { this.error.set(errorMessage(e)); this.slots.set({ days: [] }); }
    finally { this.slotsLoading.set(false); }
  }
  pickSlot(s: string) { this.slot.set(s); this.error.set(''); this.step.set(4); }

  async confirm() {
    this.busy.set(true); this.error.set('');
    try {
      const r = this.rescheduling();
      if (r) {
        await this.api.post(`/me/appointments/${r.id}/reschedule`, { startsAt: this.slot() });
        this.success.set('Report enregistré — statut « En attente ». Vous serez notifié dès sa confirmation.');
      } else {
        await this.api.post('/me/appointments', { practitionerId: this.practitioner()!.id, startsAt: this.slot(), reason: this.reason || undefined });
        this.success.set('Demande enregistrée — statut « En attente ». Vous serez notifié dès sa confirmation par le service.');
      }
      await this.history.reload();
    } catch (e) {
      this.error.set(errorMessage(e));
      if ((e as { code?: string }).code === 'slot_unavailable') await this.loadSlots();
    } finally { this.busy.set(false); }
  }

  restart() { this.step.set(1); this.service.set(null); this.practitioner.set(null); this.slot.set(null); this.success.set(''); this.reason = ''; this.rescheduling.set(null); }

  async startReschedule(a: Appointment) {
    this.rescheduling.set(a); this.success.set(''); this.error.set('');
    this.service.set({ id: '', name: a.serviceName });
    this.practitioner.set({ id: a.practitionerId, name: a.practitionerName, specialty: '', serviceId: '' });
    this.weekOffset.set(0); this.step.set(3);
    window.scrollTo({ top: 0 });
    await this.loadSlots();
  }
  cancelReschedule() { this.restart(); }

  async cancel(a: Appointment) {
    if (!confirm(`Annuler le rendez-vous du ${fmtDateTime(a.startsAt)} ?`)) return;
    this.listError.set('');
    try { await this.api.post(`/me/appointments/${a.id}/cancel`); await this.history.reload(); }
    catch (e) { this.listError.set(errorMessage(e)); }
  }
}
