import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, errorMessage } from '../core/api';
import { AuthService } from '../core/auth';
import { CATEGORY, DOCUMENT_STATUS, DateTimePipe } from '../core/format';
import { StateView, Badge } from '../shared/ui';

interface Detail {
  id: string; ipp: string; lastName: string; firstName: string; birthDate: string; sex: string | null; phone: string | null; email: string | null; hasAccount: boolean;
  invitations?: { id: string; expiresAt: string; usedAt: string | null; revokedAt: string | null; createdAt: string }[];
  encounters?: { id: string; encounterAt: string; practitionerName: string; conclusion: string | null }[];
  documents?: { id: string; title: string; category: string; status: string; createdAt: string }[];
  labResults?: { id: string; testName: string; value: string; unit: string | null; status: string; collectedAt: string }[];
}

@Component({
  selector: 'app-staff-patient',
  imports: [FormsModule, RouterLink, DateTimePipe, StateView, Badge],
  template: `
<a routerLink="/espace-pro/patients">← Patients</a>
<app-state [loading]="loading()" [error]="error()" (retry)="load()">
  @if (p(); as v) {
    <div class="row between">
      <div><h1 class="page-title">{{ v.firstName }} {{ v.lastName }}</h1><p>{{ v.ipp }} · né(e) le {{ v.birthDate | dt: 'date' }} · {{ v.hasAccount ? 'Compte patient activé' : 'Compte patient non activé' }}</p></div>
      @if (!isSecretary()) { <span class="badge badge-wait">Accès journalisé</span> }
    </div>
    @if (flash()) { <p class="alert" [class.alert-ok]="ok()" [class.alert-err]="!ok()" role="status">{{ flash() }}</p> }

    @if (isSecretary()) {
      <section class="card stack">
        <h2 class="h">Renseignements administratifs</h2>
        <p>Téléphone : {{ v.phone || '—' }} · E-mail : {{ v.email || '—' }}</p>
        <p class="muted">Le secrétariat n’a pas accès au contenu médical.</p>
        @if (!v.hasAccount) {
          <div class="row"><button type="button" class="btn btn-primary" (click)="invite()">Envoyer une nouvelle invitation</button></div>
          @if (code()) { <p class="alert alert-ok">Code à remettre en main propre : <strong>{{ code() }}</strong> (usage unique, 72 h).</p> }
        }
        <h3 class="sub">Invitations</h3>
        @for (i of v.invitations; track i.id) {
          <div class="list-row"><span>Envoyée le {{ i.createdAt | dt }}</span><span class="badge" [class.badge-ok]="i.usedAt" [class.badge-no]="i.revokedAt">{{ i.usedAt ? 'Utilisée' : i.revokedAt ? 'Révoquée/expirée' : 'En attente' }}</span></div>
        } @empty { <p class="empty">Aucune invitation.</p> }
      </section>
    } @else {
      <section class="card stack">
        <h2 class="h">Enregistrer une consultation</h2>
        @if (rdv()) { <p class="muted">Liée au rendez-vous sélectionné : il passera au statut « Terminé ».</p> }
        <div class="grid">
          <label class="field">Tension (mmHg)<input name="bp" [(ngModel)]="enc.bloodPressure" maxlength="20"></label>
          <label class="field">Pouls (bpm)<input name="pu" [(ngModel)]="enc.pulse" maxlength="10"></label>
          <label class="field">Poids (kg)<input name="w" [(ngModel)]="enc.weightKg" maxlength="10"></label>
          <label class="field">Température (°C)<input name="t" [(ngModel)]="enc.temperature" maxlength="10"></label>
        </div>
        <label class="field">Observations<textarea name="notes" [(ngModel)]="enc.notes" maxlength="10000"></textarea></label>
        <label class="field">Conclusion / conduite à tenir<textarea name="concl" [(ngModel)]="enc.conclusion" maxlength="5000"></textarea></label>
        <button type="button" class="btn btn-primary start" (click)="saveEncounter()" [disabled]="busy()">Enregistrer la consultation</button>
      </section>

      <section class="card stack">
        <h2 class="h">Ajouter un document</h2>
        <div class="grid">
          <label class="field">Catégorie<select name="cat" [(ngModel)]="doc.category"><option value="report">Compte rendu</option><option value="lab_result">Résultat d’analyse</option><option value="imaging">Imagerie</option><option value="other">Autre</option><option value="prescription">Ordonnance</option></select></label>
          <label class="field">Titre<input name="title" [(ngModel)]="doc.title" maxlength="200"></label>
          <label class="field">Fichier (PDF, JPG, PNG · 20 Mo max)<input type="file" accept="application/pdf,image/jpeg,image/png" (change)="pickFile($event)"></label>
        </div>
        <p class="muted">Le document reste en brouillon. Il ne sera visible du patient qu’après validation par un professionnel habilité puis publication.</p>
        <button type="button" class="btn btn-dark start" (click)="uploadDoc()" [disabled]="busy() || !file || doc.title.length < 3">Enregistrer en brouillon</button>
      </section>

      <section class="card">
        <h2 class="h">Documents</h2>
        @for (d of v.documents; track d.id) {
          <div class="list-row"><div><div class="list-title">{{ d.title }}</div><div class="muted">{{ cat(d.category) }} · {{ d.createdAt | dt }}</div></div>
            <div class="row"><app-badge [value]="d.status" [map]="docStatus" />
              <button type="button" class="btn btn-soft btn-sm" (click)="view(d.id)">Voir</button>
              @if (d.status === 'draft') { <button type="button" class="btn btn-dark btn-sm" (click)="transition(d.id, 'submit')">Soumettre à validation</button> }
              @if (d.status === 'pending_validation' && canValidate()) { <button type="button" class="btn btn-ok btn-sm" (click)="transition(d.id, 'validate')">Valider</button> }
              @if (d.status === 'validated') { <button type="button" class="btn btn-primary btn-sm" (click)="transition(d.id, 'publish')">Publier au patient</button> }
            </div></div>
        } @empty { <p class="empty">Aucun document.</p> }
      </section>

      <section class="card stack">
        <h2 class="h">Résultats d’analyses</h2>
        <div class="grid">
          <label class="field">Examen<input name="tn" [(ngModel)]="lab.testName" maxlength="120"></label>
          <label class="field">Valeur<input name="lv" [(ngModel)]="lab.value" maxlength="500"></label>
          <label class="field">Unité<input name="lu" [(ngModel)]="lab.unit" maxlength="30"></label>
          <label class="field">Références<input name="lr" [(ngModel)]="lab.referenceRange" maxlength="60"></label>
        </div>
        <button type="button" class="btn btn-dark start" (click)="addLab()" [disabled]="!lab.testName || !lab.value">Saisir le résultat</button>
        @for (l of v.labResults; track l.id) {
          <div class="list-row"><div><div class="list-title">{{ l.testName }} : {{ l.value }} {{ l.unit }}</div><div class="muted">{{ l.collectedAt | dt }}</div></div>
            <div class="row"><app-badge [value]="l.status" [map]="docStatus" />
              @if (l.status === 'pending_validation' && canValidate()) { <button type="button" class="btn btn-ok btn-sm" (click)="labAction(l.id, 'validate')">Valider</button> }
              @if (l.status === 'validated') { <button type="button" class="btn btn-primary btn-sm" (click)="labAction(l.id, 'publish')">Publier</button> }</div></div>
        }
      </section>

      <section class="card">
        <h2 class="h">Historique des consultations</h2>
        @for (e of v.encounters; track e.id) {
          <div class="list-row"><div><div class="list-title">{{ e.encounterAt | dt }} — {{ e.practitionerName }}</div><div class="muted">{{ e.conclusion || 'Sans conclusion' }}</div></div></div>
        } @empty { <p class="empty">Aucune consultation.</p> }
      </section>
    }
  }
</app-state>`,
  styles: `.h { font-size: 19px; font-weight: 800; } .sub { font-size: 15px; } .start { align-self: flex-start; }`,
})
export class StaffPatient {
  private api = inject(Api);
  private auth = inject(AuthService);
  readonly id = input.required<string>();
  readonly rdv = input<string>();
  readonly isSecretary = computed(() => this.auth.user()?.role === 'secretary');
  readonly canValidate = signal(false);
  readonly docStatus = { ...DOCUMENT_STATUS, pending_validation: { label: 'À valider', cls: 'badge-wait' } };
  readonly p = signal<Detail | null>(null);
  readonly loading = signal(true); readonly error = signal(''); readonly busy = signal(false);
  readonly flash = signal(''); readonly ok = signal(true); readonly code = signal('');
  enc = { bloodPressure: '', pulse: '', weightKg: '', temperature: '', notes: '', conclusion: '' };
  doc = { category: 'report', title: '' };
  lab = { testName: '', value: '', unit: '', referenceRange: '' };
  file: File | null = null;
  cat = (c: string) => CATEGORY[c] ?? c;

  ngOnInit() {
    void this.load();
    if (!this.isSecretary()) this.api.get<{ canValidate: boolean }>('/staff/dashboard').then((d) => this.canValidate.set(d.canValidate)).catch(() => {});
  }
  async load() {
    this.loading.set(true); this.error.set('');
    try { this.p.set(await this.api.get<Detail>(`/staff/patients/${this.id()}`)); } catch (e) { this.error.set(errorMessage(e)); } finally { this.loading.set(false); }
  }
  private say(ok: boolean, m: string) { this.ok.set(ok); this.flash.set(m); window.scrollTo({ top: 0, behavior: 'smooth' }); }

  async invite() {
    try { const r = await this.api.post<{ invitationCode: string }>(`/staff/patients/${this.id()}/invitations`); this.code.set(r.invitationCode); await this.load(); }
    catch (e) { this.say(false, errorMessage(e)); }
  }
  async saveEncounter() {
    this.busy.set(true);
    const { notes, conclusion, ...vitals } = this.enc;
    const v = Object.fromEntries(Object.entries(vitals).filter(([, x]) => x));
    try {
      await this.api.post(`/staff/patients/${this.id()}/encounters`, { appointmentId: this.rdv() || undefined, vitals: Object.keys(v).length ? v : undefined, notes: notes || undefined, conclusion: conclusion || undefined });
      this.enc = { bloodPressure: '', pulse: '', weightKg: '', temperature: '', notes: '', conclusion: '' };
      this.say(true, 'Consultation enregistrée.'); await this.load();
    } catch (e) { this.say(false, errorMessage(e)); } finally { this.busy.set(false); }
  }
  pickFile(ev: Event) { this.file = (ev.target as HTMLInputElement).files?.[0] ?? null; }
  async uploadDoc() {
    if (!this.file) return;
    this.busy.set(true);
    const fd = new FormData();
    fd.append('title', this.doc.title);
    fd.append('file', this.file);
    try {
      if (this.doc.category === 'prescription') await this.api.upload(`/staff/patients/${this.id()}/prescriptions`, fd);
      else { fd.append('category', this.doc.category); await this.api.upload(`/staff/patients/${this.id()}/documents`, fd); }
      this.doc = { category: 'report', title: '' }; this.file = null;
      this.say(true, 'Document enregistré en brouillon.'); await this.load();
    } catch (e) { this.say(false, errorMessage(e)); } finally { this.busy.set(false); }
  }
  async transition(id: string, action: 'submit' | 'validate' | 'publish') {
    try {
      await this.api.post(`/staff/documents/${id}/${action}`);
      this.say(true, { submit: 'Document soumis à validation.', validate: 'Document validé.', publish: 'Document publié. Le patient a reçu une notification générique.' }[action]);
      await this.load();
    } catch (e) { this.say(false, errorMessage(e)); }
  }
  async view(id: string) { try { await this.api.download(`/staff/documents/${id}/link`); } catch (e) { this.say(false, errorMessage(e)); } }
  async addLab() {
    try { await this.api.post(`/staff/patients/${this.id()}/lab-results`, { ...this.lab, unit: this.lab.unit || undefined, referenceRange: this.lab.referenceRange || undefined }); this.lab = { testName: '', value: '', unit: '', referenceRange: '' }; this.say(true, 'Résultat saisi, en attente de validation.'); await this.load(); }
    catch (e) { this.say(false, errorMessage(e)); }
  }
  async labAction(id: string, action: 'validate' | 'publish') {
    try { await this.api.post(`/staff/lab-results/${id}/${action}`); this.say(true, action === 'validate' ? 'Résultat validé.' : 'Résultat publié au patient.'); await this.load(); }
    catch (e) { this.say(false, errorMessage(e)); }
  }
}
