import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';
import { AuthService, roleGuard } from './auth';

class FakeAuth {
  user = (() => this.u) as unknown as AuthService['user'];
  loaded = (() => true) as unknown as AuthService['loaded'];
  u: { role: string } | null = null;
  async refresh() { return this.u; }
}

describe('roleGuard', () => {
  let fake: FakeAuth;
  beforeEach(() => {
    fake = new FakeAuth();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthService, useValue: fake }] });
  });
  const run = (...roles: Parameters<typeof roleGuard>) =>
    TestBed.runInInjectionContext(() => roleGuard(...roles)({} as never, {} as never)) as Promise<boolean | UrlTree>;

  it('redirige vers la connexion sans session', async () => {
    const r = await run('patient');
    expect(TestBed.inject(Router).serializeUrl(r as UrlTree)).toBe('/connexion');
  });
  it('redirige un patient hors de l’espace pro', async () => {
    fake.u = { role: 'patient' };
    const r = await run('practitioner', 'secretary');
    expect(TestBed.inject(Router).serializeUrl(r as UrlTree)).toBe('/espace-patient');
  });
  it('autorise le bon rôle', async () => {
    fake.u = { role: 'admin' };
    expect(await run('admin')).toBe(true);
  });
});
