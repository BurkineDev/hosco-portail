import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Api, errorMessage } from '../core/api';
import { fmtDateTime, fmtDay, fmtTime } from '../core/format';
import { resource } from '../shared/state';
import { StateView } from '../shared/ui';
import { SiteFooter, SiteHeader } from './site-chrome';

interface Service { id: string; name: string; slug?: string }
interface Practitioner { id: string; name: string; specialty: string }
interface Slots { days: { date: string; slots: { startsAt: string; available: boolean }[] }[] }

/** Prise de rendez-vous rapide, sans compte, depuis le site public. */
@Component({
  selector: 'app-public-booking',
  imports: [FormsModule, RouterLink, SiteHeader, SiteFooter, StateView],
  template: `
<app-site-header />
<main id="contenu" class="page">
  <div class="container narrow stack">
    <div class="intro">
      <p class="eyebrow">Rendez-vous en ligne</p>
      <h1>Prendre rendez-vous</h1>
      <p>Sans créer de compte, en moins d’une minute. Le secrétariat confirme ensuite votre rendez-vous.</p>
      <p class="alert alert-urgent">Urgence ? Ne prenez pas rendez-vous : appelez le <a href="tel:+22625361232">25 36 12 32</a> ou présentez-vous aux urgences, ouvertes 24h/24.</p>
    </div>

    <ol class="steps five" aria-label="Étapes">
      @for (s of labels; track s; let i = $index) { <li [class.done]="step() > i" [class.current]="step() === i + 1" [attr.aria-current]="step() === i + 1 ? 'step' : null"><span class="num">{{ i + 1 }}.</span> <span class="lbl">{{ s }}</span></li> }
    </ol>
    <p class="step-mobile" aria-hidden="true">Étape {{ step() }} sur 5 : {{ labels[step() - 1] }}</p>

    <section class="card stack">
      @switch (step()) {
        @case (1) {
          <h2 class="h">Quel service ?</h2>
          <app-state [loading]="services.loading()" [error]="services.error()" (retry)="services.reload()">
            <div class="grid choices">@for (s of services.data(); track s.id) {
              <button type="button" class="choice" [class.selected]="service()?.id === s.id" (click)="pickService(s)">{{ s.name }}</button>
            }</div>
          </app-state>
        }
        @case (2) {
          <h2 class="h">Avec quel professionnel ? <span class="muted">— {{ service()?.name }}</span></h2>
          <div class="grid choices">@for (p of practitioners(); track p.id) {
            <button type="button" class="choice" (click)="pickPractitioner(p)"><div>{{ p.name }}</div><div class="muted">{{ p.specialty }}</div></button>
          } @empty { <p class="empty">Aucun professionnel disponible en ligne pour ce service. Appelez le (+226) 25 36 15 64.</p> }</div>
          <button type="button" class="btn-link back" (click)="step.set(1)">← Changer de service</button>
        }
        @case (3) {
          <h2 class="h">Quand ? <span class="muted">— {{ practitioner()?.name }}</span></h2>
          <div class="row">
            <button type="button" class="btn btn-soft btn-sm" (click)="shift(-7)" [disabled]="offset() === 0">← Semaine précédente</button>
            <button type="button" class="btn btn-soft btn-sm" (click)="shift(7)" [disabled]="offset() >= 49">Semaine suivante →</button>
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
          <button type="button" class="btn-link back" (click)="step.set(2)">← Retour</button>
        }
        @case (4) {
          <h2 class="h">Vos coordonnées</h2>
          <p class="recap cap">{{ service()?.name }} · {{ practitioner()?.name }} · {{ slotLabel() }}</p>
          <form class="stack" (ngSubmit)="submit()">
            <div class="grid">
              <label class="field">Nom<input name="ln" [(ngModel)]="f.lastName" required maxlength="80" autocomplete="family-name"></label>
              <label class="field">Prénom(s)<input name="fn" [(ngModel)]="f.firstName" required maxlength="120" autocomplete="given-name"></label>
              <label class="field">Date de naissance<input type="date" name="bd" [(ngModel)]="f.birthDate" required autocomplete="bday"></label>
              <label class="field">Téléphone<input type="tel" name="ph" [(ngModel)]="f.phone" required placeholder="+226 70 00 00 00" autocomplete="tel"><span class="hint">Le secrétariat peut vous rappeler à ce numéro.</span></label>
              <label class="field">E-mail (facultatif)<input type="email" name="em" [(ngModel)]="f.email" autocomplete="email"><span class="hint">Pour confirmer tout de suite par un code.</span></label>
            </div>
            <!-- Champ piège invisible pour les robots -->
            <div class="hp" aria-hidden="true"><label>Site web<input name="website" [(ngModel)]="f.website" tabindex="-1" autocomplete="off"></label></div>
            <label class="check"><input type="checkbox" name="consent" [(ngModel)]="f.consent">J’accepte que ces informations soient utilisées par l’hôpital pour traiter ma demande de rendez-vous.</label>
            <p class="muted">N’indiquez aucune information médicale. Le motif sera abordé en consultation.</p>
            @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
            <div class="row">
              <button class="btn btn-primary" type="submit" [disabled]="busy() || !f.consent || !f.lastName || !f.firstName || !f.birthDate || !f.phone">{{ busy() ? 'Envoi…' : 'Envoyer ma demande' }}</button>
              <button type="button" class="btn-link" (click)="step.set(3)">← Changer de créneau</button>
            </div>
          </form>
        }
        @case (5) {
          @if (needsCode()) {
            <h2 class="h">Confirmez votre demande</h2>
            <p>Un code à 6 chiffres a été envoyé à <strong>{{ maskedEmail() }}</strong>. Le créneau vous est réservé pendant 15 minutes.</p>
            <form class="stack" (ngSubmit)="verify()">
              <label class="field">Code de confirmation<input name="code" [(ngModel)]="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" class="otp" required></label>
              @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
              <button class="btn btn-primary start" type="submit" [disabled]="busy() || code.length < 6">Confirmer</button>
            </form>
          } @else {
            <div class="done-box stack" role="status">
              <h2 class="h">Demande enregistrée</h2>
              <p class="cap"><strong>{{ slotLabel() }}</strong> — {{ practitioner()?.name }}</p>
              <p>Le secrétariat de l’Hôpital Saint Camille vous confirmera le rendez-vous{{ hadEmail() ? ' par e-mail' : ' par téléphone' }}. Le créneau vous est réservé.</p>
              <p class="muted">Venez 15 minutes à l’avance avec une pièce d’identité. Pour annuler : (+226) 25 36 15 64.</p>
              <div class="row"><a class="btn btn-outline" routerLink="/">Retour à l’accueil</a><a class="btn btn-soft" routerLink="/espace-patient/activer">Créer mon espace patient</a></div>
            </div>
          }
        }
      }
    </section>
    <p class="center muted">Déjà un espace patient ? <a routerLink="/connexion">Connectez-vous</a> pour retrouver vos rendez-vous et documents.</p>
  </div>
</main>
<app-site-footer />`,
  styles: `
.page { background: var(--bg); padding: 40px 0 64px; }
.narrow { max-width: 880px; }
.intro { display: flex; flex-direction: column; gap: 10px; }
.intro h1 { font-size: clamp(30px, 5vw, 42px); font-weight: 800; }
.five { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.h { font-size: 20px; font-weight: 800; }
.choices { grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
.back, .start { align-self: flex-start; } .cap { display: inline-block; } .cap::first-letter { text-transform: uppercase; } .day { gap: 8px; }
.recap { background: var(--bg); border-radius: 8px; padding: 12px 14px; font-weight: 700; color: var(--ink); }
.hp { position: absolute; left: -10000px; width: 1px; height: 1px; overflow: hidden; }
.otp { font-size: 20px !important; letter-spacing: .3em; max-width: 220px; }
.done-box { border-left: 4px solid var(--ok); padding-left: 16px; }
.center { text-align: center; }
.step-mobile { display: none; font-weight: 700; color: var(--ink); margin-top: -6px; }
@media (max-width: 600px) { .five .lbl { display: none; } .step-mobile { display: block; } }`,
})
export class PublicBooking {
  private api = inject(Api);
  readonly labels = ['Service', 'Professionnel', 'Créneau', 'Coordonnées', 'Confirmation'];
  readonly step = signal(1);
  readonly service = signal<Service | null>(null);
  readonly practitioner = signal<Practitioner | null>(null);
  readonly practitioners = signal<Practitioner[]>([]);
  readonly slots = signal<Slots | null>(null);
  readonly slot = signal<string | null>(null);
  readonly slotsLoading = signal(false);
  readonly offset = signal(0);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly needsCode = signal(false);
  readonly maskedEmail = signal('');
  readonly hadEmail = signal(false);
  readonly requestId = signal('');
  readonly services = resource(() => this.api.get<Service[]>('/public/services'));
  readonly slotLabel = computed(() => (this.slot() ? fmtDateTime(this.slot()!) : ''));
  f = { lastName: '', firstName: '', birthDate: '', phone: '', email: '', consent: false, website: '' };
  code = '';
  day = fmtDay; time = fmtTime;

  constructor() {
    // Arrivée depuis la page d'un service (/rendez-vous?service=pediatrie) : le service est présélectionné.
    const wanted = inject(ActivatedRoute).snapshot.queryParamMap.get('service');
    let done = false;
    effect(() => {
      const list = this.services.data();
      if (done || !wanted || !list) return;
      done = true;
      const s = list.find((x) => x.slug === wanted);
      if (s) void this.pickService(s);
    });
  }

  async pickService(s: Service) {
    this.service.set(s); this.step.set(2);
    try { this.practitioners.set(await this.api.get<Practitioner[]>('/public/practitioners', { serviceId: s.id })); } catch { this.practitioners.set([]); }
  }
  async pickPractitioner(p: Practitioner) { this.practitioner.set(p); this.offset.set(0); this.step.set(3); await this.load(); }
  async shift(d: number) { this.offset.update((o) => Math.max(0, o + d)); await this.load(); }
  private async load() {
    this.slotsLoading.set(true);
    const from = new Date(Date.now() + this.offset() * 86400000).toISOString().slice(0, 10);
    try { this.slots.set(await this.api.get<Slots>('/public/slots', { practitionerId: this.practitioner()!.id, from, days: 7 })); }
    catch { this.slots.set({ days: [] }); }
    finally { this.slotsLoading.set(false); }
  }
  pickSlot(s: string) { this.slot.set(s); this.error.set(''); this.step.set(4); }

  async submit() {
    this.busy.set(true); this.error.set('');
    try {
      const r = await this.api.post<{ requestId: string; needsVerification: boolean; email: string | null }>('/public/appointment-requests', {
        practitionerId: this.practitioner()!.id, startsAt: this.slot(), lastName: this.f.lastName, firstName: this.f.firstName,
        birthDate: this.f.birthDate, phone: this.f.phone, email: this.f.email || undefined, consent: true, website: this.f.website || undefined,
      });
      this.requestId.set(r.requestId); this.needsCode.set(r.needsVerification); this.maskedEmail.set(r.email ?? ''); this.hadEmail.set(!!r.email);
      this.step.set(5);
    } catch (e) {
      this.error.set(errorMessage(e));
      if ((e as { code?: string }).code === 'slot_unavailable') { await this.load(); this.step.set(3); }
    } finally { this.busy.set(false); }
  }

  async verify() {
    this.busy.set(true); this.error.set('');
    try { await this.api.post(`/public/appointment-requests/${this.requestId()}/verify`, { code: this.code.trim() }); this.needsCode.set(false); }
    catch (e) { this.error.set(errorMessage(e)); } finally { this.busy.set(false); }
  }
}
