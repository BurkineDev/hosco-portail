import { Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthLayout } from './auth-layout';
import { AuthService } from '../core/auth';
import { errorMessage } from '../core/api';

@Component({
  selector: 'app-forgot',
  imports: [FormsModule, RouterLink, AuthLayout],
  template: `
<app-auth-layout>
  <div class="card stack">
    <h2>Mot de passe oublié</h2>
    <p>Indiquez l’adresse e-mail de votre compte. Si elle existe, vous recevrez un lien de réinitialisation valable 30 minutes.</p>
    <form class="stack" (ngSubmit)="submit()">
      <label class="field">Adresse e-mail<input type="email" name="email" [(ngModel)]="email" required autocomplete="email"></label>
      @if (sent()) { <p class="alert alert-ok" role="status">Si un compte correspond, un e-mail vient d’être envoyé.</p> }
      @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
      <button class="btn btn-primary" type="submit" [disabled]="busy() || !email">Envoyer le lien</button>
    </form>
  </div>
  <a routerLink="/connexion">← Retour à la connexion</a>
</app-auth-layout>`,
})
export class Forgot {
  private auth = inject(AuthService);
  email = '';
  readonly sent = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  async submit() {
    this.busy.set(true); this.error.set('');
    // Réponse identique que le compte existe ou non (pas d'énumération des comptes)
    try { await this.auth.requestReset(this.email.trim()); this.sent.set(true); }
    catch (e) { if ((e as { status?: number }).status === 429) this.error.set('Trop de demandes. Réessayez plus tard.'); else this.sent.set(true); }
    finally { this.busy.set(false); }
  }
}

@Component({
  selector: 'app-reset',
  imports: [FormsModule, RouterLink, AuthLayout],
  template: `
<app-auth-layout>
  <div class="card stack">
    <h2>Nouveau mot de passe</h2>
    @if (done()) {
      <p class="alert alert-ok" role="status">Mot de passe modifié. Toutes vos sessions ont été fermées.</p>
      <a class="btn btn-primary" routerLink="/connexion">Se connecter</a>
    } @else {
      <form class="stack" (ngSubmit)="submit()">
        <label class="field">Nouveau mot de passe<input type="password" name="p1" [(ngModel)]="p1" required minlength="10" autocomplete="new-password"><span class="hint">10 caractères minimum, lettres et chiffres.</span></label>
        <label class="field">Confirmation<input type="password" name="p2" [(ngModel)]="p2" required autocomplete="new-password"></label>
        @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
        <button class="btn btn-primary" type="submit" [disabled]="busy()">Enregistrer</button>
      </form>
    }
  </div>
</app-auth-layout>`,
})
export class Reset {
  private auth = inject(AuthService);
  readonly token = input<string>('');
  p1 = ''; p2 = '';
  readonly done = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  async submit() {
    this.error.set('');
    if (this.p1 !== this.p2) return this.error.set('Les deux mots de passe ne correspondent pas.');
    if (this.p1.length < 10 || !/\d/.test(this.p1) || !/[A-Za-z]/.test(this.p1)) return this.error.set('10 caractères minimum, avec des lettres et des chiffres.');
    if (!this.token()) return this.error.set('Lien invalide. Refaites une demande.');
    this.busy.set(true);
    try { await this.auth.resetPassword(this.token(), this.p1); this.done.set(true); }
    catch (e) { this.error.set(errorMessage(e)); }
    finally { this.busy.set(false); }
  }
}
