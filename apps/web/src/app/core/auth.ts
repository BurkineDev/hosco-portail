import { Injectable, computed, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Api } from './api';

export type Role = 'patient' | 'practitioner' | 'secretary' | 'admin';
export interface SessionUser { id: string; name: string; email: string; role: Role; twoFactorEnabled: boolean }

export const HOME_BY_ROLE: Record<Role, string> = {
  patient: '/espace-patient',
  practitioner: '/espace-pro',
  secretary: '/espace-pro',
  admin: '/admin',
};

@Injectable({ providedIn: 'root' })
export class AuthService {
  private api = inject(Api);
  private router = inject(Router);
  readonly user = signal<SessionUser | null>(null);
  readonly loaded = signal(false);
  readonly initials = computed(() => (this.user()?.name ?? '').split(' ').filter((w) => !/^dr$/i.test(w)).map((w) => w[0]).slice(0, 2).join('').toUpperCase());

  async refresh(): Promise<SessionUser | null> {
    try {
      const s = await this.api.get<{ user: SessionUser } | null>('/auth/get-session');
      this.user.set(s?.user ?? null);
    } catch {
      this.user.set(null);
    }
    this.loaded.set(true);
    return this.user();
  }

  /** Étape 1 : e-mail + mot de passe. Renvoie true si un code de vérification est exigé. */
  async signIn(email: string, password: string): Promise<boolean> {
    const r = await this.api.post<{ twoFactorRedirect?: boolean }>('/auth/sign-in/email', { email, password });
    if (r?.twoFactorRedirect) {
      await this.api.post('/auth/two-factor/send-otp', {});
      return true;
    }
    await this.refresh();
    return false;
  }

  async resendOtp() { await this.api.post('/auth/two-factor/send-otp', {}); }

  /** Étape 2 : code à usage unique reçu par e-mail. */
  async verifyOtp(code: string) {
    await this.api.post('/auth/two-factor/verify-otp', { code });
    await this.refresh();
  }

  async requestReset(email: string) {
    await this.api.post('/auth/request-password-reset', { email, redirectTo: `${location.origin}/reinitialiser` });
  }
  async resetPassword(token: string, newPassword: string) {
    await this.api.post('/auth/reset-password', { token, newPassword });
  }

  async signOut() {
    try { await this.api.post('/auth/sign-out', {}); } finally {
      this.user.set(null);
      await this.router.navigateByUrl('/connexion');
    }
  }

  async listSessions() { return this.api.get<{ id: string; token: string; userAgent: string | null; createdAt: string; ipAddress: string | null }[]>('/auth/list-sessions'); }
  async revokeSession(token: string) { return this.api.post('/auth/revoke-session', { token }); }
  async revokeOtherSessions() { return this.api.post('/auth/revoke-other-sessions', {}); }
  async changePassword(currentPassword: string, newPassword: string) {
    return this.api.post('/auth/change-password', { currentPassword, newPassword, revokeOtherSessions: true });
  }
}

/** Garde de route : session valide ET rôle autorisé (le contrôle réel reste côté serveur). */
export const roleGuard = (...roles: Role[]): CanActivateFn => async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = auth.loaded() && auth.user() ? auth.user() : await auth.refresh();
  if (!user) return router.createUrlTree(['/connexion']);
  if (!roles.includes(user.role)) return router.createUrlTree([HOME_BY_ROLE[user.role]]);
  return true;
};
