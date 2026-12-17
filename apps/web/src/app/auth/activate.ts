import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthLayout } from './auth-layout';
import { Api, errorMessage } from '../core/api';

@Component({
  selector: 'app-activate',
  imports: [FormsModule, RouterLink, AuthLayout],
  template: `
<app-auth-layout [flow]="true">
  <div class="card stack">
    <h2>Activer mon compte</h2>
    <ol class="steps three" aria-label="Étapes">
      <li [class.done]="step() >= 1">1. Invitation</li><li [class.done]="step() >= 2">2. Identité</li><li [class.done]="step() >= 3">3. Mot de passe</li>
    </ol>
    @switch (step()) {
      @case (1) {
        <p>Saisissez le code d’invitation remis par le secrétariat, puis confirmez votre identité. Le rattachement à votre dossier n’a lieu que si les informations correspondent.</p>
        <form class="stack" (ngSubmit)="check()">
          <label class="field">Code d’invitation<input name="code" [(ngModel)]="code" required placeholder="HOSCO-XXXX-XXXX" autocomplete="off" class="code"></label>
          <label class="field">Date de naissance<input type="date" name="birthDate" [(ngModel)]="birthDate" required></label>
          <label class="field">N° de dossier (IPP)<input name="ipp" [(ngModel)]="ipp" required placeholder="IPP-000000" autocomplete="off"><span class="hint">Indiqué sur votre fiche d’admission.</span></label>
          @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
          <button class="btn btn-primary" type="submit" [disabled]="busy() || !code || !birthDate || !ipp">Vérifier mon identité</button>
        </form>
      }
      @case (2) {
        <p class="alert alert-ok" role="status">Bonjour {{ firstName() }}, votre identité est confirmée. Votre compte utilisera l’adresse {{ maskedEmail() }}.</p>
        <form class="stack" (ngSubmit)="complete()">
          <label class="field">Choisissez un mot de passe<input type="password" name="p1" [(ngModel)]="p1" required minlength="10" autocomplete="new-password"><span class="hint">10 caractères minimum, lettres et chiffres.</span></label>
          <label class="field">Confirmez le mot de passe<input type="password" name="p2" [(ngModel)]="p2" required autocomplete="new-password"></label>
          <label class="check"><input type="checkbox" name="terms" [(ngModel)]="terms">J’accepte les conditions d’utilisation de l’espace patient et le traitement de mes données pour la gestion de mon parcours de soins.</label>
          @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
          <button class="btn btn-primary" type="submit" [disabled]="busy() || !terms">Activer mon compte</button>
        </form>
      }
      @case (3) {
        <p class="alert alert-ok" role="status">Votre compte est activé. À chaque connexion, un code de vérification vous sera envoyé par e-mail.</p>
        <a class="btn btn-primary" routerLink="/connexion">Me connecter</a>
      }
    }
    <p class="muted">Le code d’invitation est à usage unique et expire après 72 heures.</p>
  </div>
  <a routerLink="/connexion">← J’ai déjà un compte</a>
</app-auth-layout>`,
  styles: `.three { grid-template-columns: repeat(3, minmax(0,1fr)); } .code { letter-spacing: .08em; text-transform: uppercase; }`,
})
export class Activate {
  private api = inject(Api);
  code = ''; birthDate = ''; ipp = ''; p1 = ''; p2 = ''; terms = false;
  readonly step = signal(1);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly firstName = signal('');
  readonly maskedEmail = signal('');

  private identity() { return { code: this.code.trim().toUpperCase(), birthDate: this.birthDate, ipp: this.ipp.trim().toUpperCase() }; }

  async check() {
    this.busy.set(true); this.error.set('');
    try {
      const r = await this.api.post<{ email: string; firstName: string }>('/activation/check', this.identity());
      this.firstName.set(r.firstName); this.maskedEmail.set(r.email); this.step.set(2);
    } catch (e) { this.error.set(errorMessage(e)); } finally { this.busy.set(false); }
  }

  async complete() {
    this.error.set('');
    if (this.p1 !== this.p2) return this.error.set('Les deux mots de passe ne correspondent pas.');
    if (this.p1.length < 10 || !/\d/.test(this.p1) || !/[A-Za-z]/.test(this.p1)) return this.error.set('10 caractères minimum, avec des lettres et des chiffres.');
    this.busy.set(true);
    try {
      await this.api.post('/activation/complete', { ...this.identity(), password: this.p1, acceptTerms: true });
      this.p1 = this.p2 = '';
      this.step.set(3);
    } catch (e) { this.error.set(errorMessage(e)); } finally { this.busy.set(false); }
  }
}
