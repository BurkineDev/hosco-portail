import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthLayout } from './auth-layout';
import { AuthService, HOME_BY_ROLE } from '../core/auth';
import { Api, errorMessage } from '../core/api';

@Component({
  selector: 'app-login',
  imports: [FormsModule, RouterLink, AuthLayout],
  template: `
<app-auth-layout>
  <div class="card stack">
    @if (!otpStep()) {
      <h2>Connexion</h2>
      <form class="stack" (ngSubmit)="submit()" #f="ngForm">
        <label class="field">Adresse e-mail
          <input type="email" name="email" [(ngModel)]="email" required autocomplete="username" inputmode="email"></label>
        <label class="field">Mot de passe
          <input type="password" name="password" [(ngModel)]="password" required autocomplete="current-password"></label>
        <a routerLink="/mot-de-passe-oublie" class="forgot">Mot de passe oublié ?</a>
        @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
        <button class="btn btn-primary" type="submit" [disabled]="busy() || f.invalid">{{ busy() ? 'Connexion…' : 'Se connecter' }}</button>
      </form>
      <p class="muted">Après plusieurs tentatives échouées, l’accès est temporairement suspendu.</p>
    } @else {
      <h2>Vérification en deux étapes</h2>
      <p>Saisissez le code à 6 chiffres envoyé à votre adresse e-mail. Il expire dans 5 minutes.</p>
      <form class="stack" (ngSubmit)="verify()">
        <label class="field">Code de vérification
          <input name="code" [(ngModel)]="code" required inputmode="numeric" autocomplete="one-time-code" maxlength="6" class="otp"></label>
        @if (error()) { <p class="alert alert-err" role="alert">{{ error() }}</p> }
        @if (info()) { <p class="alert alert-ok" role="status">{{ info() }}</p> }
        <button class="btn btn-primary" type="submit" [disabled]="busy() || code.length < 6">Valider</button>
        <button class="btn-link" type="button" (click)="resend()" [disabled]="busy()">Renvoyer un code</button>
      </form>
    }
  </div>
  <div class="row center">
    <span class="muted">Première visite ?</span><a routerLink="/espace-patient/activer">Activer mon compte</a>
  </div>
  @if (demo()) {
    <p class="alert alert-warn">Démonstration : comptes fictifs, mot de passe <strong>Demo-HOSCO-2026</strong>. Les codes sont visibles dans la <a href="/api/dev/mailbox" target="_blank" rel="noopener">boîte d’envoi de démo</a>.</p>
  }
</app-auth-layout>`,
  styles: `.forgot { align-self: flex-end; font-weight: 600; font-size: 14px; padding: 10px 0; } .otp { font-size: 20px !important; letter-spacing: .3em; } .center { justify-content: center; }`,
})
export class Login {
  private auth = inject(AuthService);
  private router = inject(Router);
  private api = inject(Api);
  readonly demo = signal(false);
  constructor() { this.api.get<{ demoMode: boolean }>('/public-config').then((c) => this.demo.set(c.demoMode)).catch(() => {}); }
  email = '';
  password = '';
  code = '';
  readonly otpStep = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly info = signal('');

  async submit() {
    this.busy.set(true); this.error.set('');
    try {
      const needsOtp = await this.auth.signIn(this.email.trim(), this.password);
      this.password = '';
      if (needsOtp) this.otpStep.set(true); else await this.goHome();
    } catch (e) {
      this.error.set((e as { status?: number }).status === 401 ? 'Adresse e-mail ou mot de passe incorrect.' : errorMessage(e));
    } finally { this.busy.set(false); }
  }

  async verify() {
    this.busy.set(true); this.error.set('');
    try { await this.auth.verifyOtp(this.code.trim()); await this.goHome(); }
    catch (e) { this.error.set((e as { status?: number }).status === 401 ? 'Code invalide ou expiré.' : errorMessage(e)); }
    finally { this.busy.set(false); }
  }

  async resend() {
    this.error.set(''); this.info.set('');
    try { await this.auth.resendOtp(); this.info.set('Un nouveau code a été envoyé.'); } catch (e) { this.error.set(errorMessage(e)); }
  }

  private async goHome() {
    const u = this.auth.user();
    await this.router.navigateByUrl(u ? HOME_BY_ROLE[u.role] : '/');
  }
}
