import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.ts';
import { devOutbox } from '../src/lib/mailer.ts';
import { DEMO_PASSWORD, demoPdf } from '../src/db/seed.ts';

export const ORIGIN = 'http://localhost:4200';
let app: Express | null = null;
export const getApp = () => (app ??= createApp());

export type Agent = ReturnType<typeof request.agent>;

export function lastOtp(email: string): string {
  const m = devOutbox().find((x) => x.to === email && /code de vérification/.test(x.text));
  const code = m?.text.match(/est : (\d{6})/)?.[1];
  if (!code) throw new Error(`Aucun code OTP pour ${email}`);
  return code;
}

export function lastInvitationCode(email: string): string {
  const m = devOutbox().find((x) => x.to === email && /Code d'invitation/.test(x.text));
  const code = m?.text.match(/HOSCO-[A-Z0-9]{4}-[A-Z0-9]{4}/)?.[0];
  if (!code) throw new Error(`Aucune invitation pour ${email}`);
  return code;
}

/** Connexion complète : mot de passe puis code à usage unique reçu par e-mail. */
export async function login(email: string, password = DEMO_PASSWORD): Promise<Agent> {
  const agent = request.agent(getApp());
  const r1 = await agent.post('/api/auth/sign-in/email').set('Origin', ORIGIN).send({ email, password });
  if (r1.status !== 200) throw new Error(`sign-in ${email}: ${r1.status} ${JSON.stringify(r1.body)}`);
  if (r1.body.twoFactorRedirect) {
    await agent.post('/api/auth/two-factor/send-otp').set('Origin', ORIGIN).send({}).expect(200);
    const r2 = await agent.post('/api/auth/two-factor/verify-otp').set('Origin', ORIGIN).send({ code: lastOtp(email) });
    if (r2.status !== 200) throw new Error(`otp ${email}: ${r2.status} ${JSON.stringify(r2.body)}`);
  }
  return agent;
}

export const USERS = {
  awa: 'awa.ouedraogo@demo.hosco.bf',
  moussa: 'moussa.ilboudo@demo.hosco.bf',
  secretary: 'secretariat@demo.hosco.bf',
  admin: 'admin@demo.hosco.bf',
  kabore: 'dr.kabore@demo.hosco.bf',   // cardiologue, valideur, accès à Awa et Moussa
  traore: 'dr.traore@demo.hosco.bf',   // généraliste, valideur, accès à Awa
  zongo: 'dr.zongo@demo.hosco.bf',     // généraliste, non valideur, aucun accès initial
  otherOrg: 'dr.autre@demo.etab-b.bf', // autre établissement
};

/** Prochain créneau libre (jour ouvré) sur la grille d'un praticien. */
export async function freeSlot(agent: Agent, practitionerId: string, skip = 0): Promise<string> {
  const r = await agent.get('/api/booking/slots').query({ practitionerId, days: 14 }).expect(200);
  const free = (r.body.days as { slots: { startsAt: string; available: boolean }[] }[]).flatMap((d) => d.slots).filter((s) => s.available);
  if (!free[skip]) throw new Error('Aucun créneau libre');
  return free[skip].startsAt;
}

export { demoPdf };
