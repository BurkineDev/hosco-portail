// Prise de rendez-vous sans compte : parcours, vérification, anti-abus, confidentialité, traitement par le secrétariat.
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { ORIGIN, USERS, getApp, login, type Agent } from './helpers.ts';
import { pool } from '../src/db/client.ts';
import { devOutbox } from '../src/lib/mailer.ts';

const anon = () => request(getApp());
let secretary: Agent, kabore: Agent, somePractitionerId: string, cardioId: string;
const phone = () => `+22670${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`;

async function freePublicSlot(skip = 0, practitionerId = somePractitionerId, freeForIpp?: string): Promise<string> {
  const r = await anon().get('/api/public/slots').query({ practitionerId, days: 14 }).expect(200);
  let free = r.body.days.flatMap((d: { slots: { startsAt: string; available: boolean }[] }) => d.slots).filter((s: { available: boolean }) => s.available);
  if (freeForIpp) {
    // Le patient ne doit pas déjà avoir un rendez-vous à ce moment (autres fichiers de test), sinon le rattachement est refusé à juste titre.
    const busy = (await pool.query(`SELECT a.starts_at, a.ends_at FROM appointments a JOIN patients p ON p.id = a.patient_id
      WHERE p.ipp = $1 AND a.status IN ('pending','confirmed')`, [freeForIpp])).rows as { starts_at: Date; ends_at: Date }[];
    const ms = r.body.slotMinutes * 60000;
    free = free.filter((s: { startsAt: string }) => !busy.some((b) => new Date(s.startsAt) < b.ends_at && new Date(s.startsAt).getTime() + ms > b.starts_at.getTime()));
  }
  return free[skip].startsAt;
}
const lastCode = (email: string) => devOutbox().find((m) => m.to === email && /code de confirmation/.test(m.text))!.text.match(/est : (\d{6})/)![1];

beforeAll(async () => {
  secretary = await login(USERS.secretary);
  kabore = await login(USERS.kabore);
  const services = await anon().get('/api/public/services').expect(200);
  cardioId = services.body.find((s: { name: string }) => s.name === 'Médecine spécialisée I').id;
  const pr = await anon().get('/api/public/practitioners').query({ serviceId: cardioId }).expect(200);
  somePractitionerId = pr.body[0].id;
});

describe('Catalogue public', () => {
  it('services, praticiens et créneaux accessibles sans compte, sans aucune donnée patient', async () => {
    const services = await anon().get('/api/public/services').expect(200);
    expect(services.body.map((s: { name: string }) => s.name)).not.toContain('Laboratoire'); // non réservable
    const slots = await anon().get('/api/public/slots').query({ practitionerId: somePractitionerId }).expect(200);
    expect(JSON.stringify(slots.body)).not.toMatch(/patient|Ouédraogo|IPP/i);
  });
});

describe('Demande avec e-mail (code de confirmation)', () => {
  let requestId = '', email = '';
  it('bloque le créneau immédiatement et envoie un code', async () => {
    email = `visiteur.${Date.now()}@demo.hosco.bf`;
    const startsAt = await freePublicSlot(2);
    const r = await anon().post('/api/public/appointment-requests').set('Origin', ORIGIN)
      .send({ practitionerId: somePractitionerId, startsAt, lastName: 'Visiteur', firstName: 'Alice', birthDate: '1990-01-02', phone: phone(), email, consent: true }).expect(201);
    requestId = r.body.requestId;
    expect(r.body.needsVerification).toBe(true);
    expect(r.body.email).toBe(email.replace(/^(.).*(@.*)$/, '$1***$2'));
    // Le créneau n'est plus disponible pour personne
    const slots = await anon().get('/api/public/slots').query({ practitionerId: somePractitionerId, days: 14 }).expect(200);
    const s = slots.body.days.flatMap((d: { slots: { startsAt: string; available: boolean }[] }) => d.slots).find((x: { startsAt: string }) => x.startsAt === startsAt);
    expect(s.available).toBe(false);
  });
  it('mauvais code refusé, bon code accepté', async () => {
    await anon().post(`/api/public/appointment-requests/${requestId}/verify`).set('Origin', ORIGIN).send({ code: '000000' }).expect(400);
    await anon().post(`/api/public/appointment-requests/${requestId}/verify`).set('Origin', ORIGIN).send({ code: lastCode(email) }).expect(200);
    await anon().post(`/api/public/appointment-requests/${requestId}/verify`).set('Origin', ORIGIN).send({ code: lastCode(email) }).expect(400); // usage unique
  });
  it('le secrétariat voit la demande et crée le dossier ; le rendez-vous est confirmé', async () => {
    const list = await secretary.get('/api/staff/appointment-requests').expect(200);
    const item = list.body.find((x: { id: string }) => x.id === requestId);
    expect(item.lastName).toBe('Visiteur');
    const r = await secretary.post(`/api/staff/appointment-requests/${requestId}/create-patient`).send({ confirm: true, invite: true }).expect(200);
    expect(r.body.ipp).toMatch(/^IPP-\d{6}$/);
    expect(r.body.invitationCode).toMatch(/^HOSCO-/);
    const appt = await pool.query(`SELECT a.status, p.provisional FROM appointments a JOIN patients p ON p.id = a.patient_id JOIN appointment_requests r ON r.appointment_id = a.id WHERE r.id = $1`, [requestId]);
    expect(appt.rows[0]).toEqual({ status: 'confirmed', provisional: false });
    expect(devOutbox().some((m) => m.to === email && /est confirmé/.test(m.text))).toBe(true);
    // Le praticien obtient l'accès au nouveau dossier
    await kabore.get(`/api/staff/patients/${r.body.patientId}`).expect(200);
  });
});

describe('Demande sans e-mail (rappel par le secrétariat)', () => {
  it('est transmise directement ; rattachement à un dossier existant sans le révéler au visiteur', async () => {
    // Le visiteur se présente avec l'identité d'Awa (patiente existante) : la réponse ne révèle rien
    const startsAt = await freePublicSlot(4, somePractitionerId, 'IPP-000001');
    const r = await anon().post('/api/public/appointment-requests').set('Origin', ORIGIN)
      .send({ practitionerId: somePractitionerId, startsAt, lastName: 'Ouédraogo', firstName: 'Awa', birthDate: '1988-03-12', phone: '+226 70 00 00 01', consent: true }).expect(201);
    expect(r.body).toEqual({ requestId: r.body.requestId, status: 'submitted', needsVerification: false, email: null });
    // Aucun accès automatique au dossier existant : rendez-vous porté par un dossier provisoire
    const row = await pool.query(`SELECT p.provisional FROM appointment_requests r JOIN appointments a ON a.id = r.appointment_id JOIN patients p ON p.id = a.patient_id WHERE r.id = $1`, [r.body.requestId]);
    expect(row.rows[0].provisional).toBe(true);
    // Un praticien ne peut pas confirmer tant que le secrétariat n'a pas rattaché
    const apptId = (await pool.query(`SELECT appointment_id FROM appointment_requests WHERE id = $1`, [r.body.requestId])).rows[0].appointment_id;
    await kabore.post(`/api/staff/appointments/${apptId}/status`).send({ status: 'confirmed' }).expect(409);
    // Le secrétariat voit le dossier existant proposé, puis rattache
    const list = await secretary.get('/api/staff/appointment-requests').expect(200);
    const item = list.body.find((x: { id: string }) => x.id === r.body.requestId);
    expect(item.candidates.map((c: { ipp: string }) => c.ipp)).toContain('IPP-000001');
    const awaId = item.candidates.find((c: { ipp: string }) => c.ipp === 'IPP-000001').id;
    await secretary.post(`/api/staff/appointment-requests/${r.body.requestId}/link`).send({ patientId: awaId, confirm: true }).expect(200);
    const awa = await login(USERS.awa);
    const appts = await awa.get('/api/me/appointments').expect(200);
    expect(appts.body.some((a: { id: string; status: string }) => a.id === apptId && a.status === 'confirmed')).toBe(true);
    // Le dossier provisoire a disparu
    const prov = await pool.query(`SELECT provisional_patient_id FROM appointment_requests WHERE id = $1`, [r.body.requestId]);
    expect(prov.rows[0].provisional_patient_id).toBeNull();
  });
  it('refus : créneau libéré', async () => {
    const startsAt = await freePublicSlot(6);
    const r = await anon().post('/api/public/appointment-requests').set('Origin', ORIGIN)
      .send({ practitionerId: somePractitionerId, startsAt, lastName: 'Test', firstName: 'Refus', birthDate: '1975-06-06', phone: phone(), consent: true }).expect(201);
    await secretary.post(`/api/staff/appointment-requests/${r.body.requestId}/reject`).send({}).expect(200);
    const slots = await anon().get('/api/public/slots').query({ practitionerId: somePractitionerId, days: 14 }).expect(200);
    const s = slots.body.days.flatMap((d: { slots: { startsAt: string; available: boolean }[] }) => d.slots).find((x: { startsAt: string }) => x.startsAt === startsAt);
    expect(s.available).toBe(true);
  });
});

describe('Protections', () => {
  it('le créneau déjà pris est refusé (même contrainte que l’espace patient)', async () => {
    const startsAt = await freePublicSlot(8);
    const body = { practitionerId: somePractitionerId, startsAt, lastName: 'A', firstName: 'B', birthDate: '1980-01-01', consent: true };
    const [a, b] = await Promise.all([
      anon().post('/api/public/appointment-requests').set('Origin', ORIGIN).send({ ...body, phone: phone() }),
      anon().post('/api/public/appointment-requests').set('Origin', ORIGIN).send({ ...body, phone: phone() }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
  });
  it('champ piège rempli (robot) : refusé', async () => {
    const startsAt = await freePublicSlot(9);
    await anon().post('/api/public/appointment-requests').set('Origin', ORIGIN)
      .send({ practitionerId: somePractitionerId, startsAt, lastName: 'Bot', firstName: 'Bot', birthDate: '1980-01-01', phone: phone(), consent: true, website: 'http://spam' }).expect(400);
  });
  it('consentement, téléphone et date de naissance obligatoires et valides', async () => {
    const startsAt = await freePublicSlot(9);
    const base = { practitionerId: somePractitionerId, startsAt, lastName: 'X', firstName: 'Y', birthDate: '1980-01-01', phone: phone(), consent: true };
    await anon().post('/api/public/appointment-requests').set('Origin', ORIGIN).send({ ...base, consent: false }).expect(400);
    await anon().post('/api/public/appointment-requests').set('Origin', ORIGIN).send({ ...base, phone: 'abc' }).expect(400);
    await anon().post('/api/public/appointment-requests').set('Origin', ORIGIN).send({ ...base, birthDate: '2999-01-01' }).expect(400);
  });
  it('au plus 2 demandes en cours par numéro', async () => {
    const tel = phone();
    for (const i of [10, 11]) {
      await anon().post('/api/public/appointment-requests').set('Origin', ORIGIN).send({ practitionerId: somePractitionerId, startsAt: await freePublicSlot(i), lastName: 'Spam', firstName: 'S', birthDate: '1980-01-01', phone: tel, consent: true }).expect(201);
    }
    await anon().post('/api/public/appointment-requests').set('Origin', ORIGIN).send({ practitionerId: somePractitionerId, startsAt: await freePublicSlot(12), lastName: 'Spam', firstName: 'S', birthDate: '1980-01-01', phone: tel, consent: true }).expect(409);
  });
  it('un dossier provisoire n’apparaît pas dans les recherches de patients', async () => {
    const r = await secretary.get('/api/staff/patients').query({ q: 'Spam' }).expect(200);
    expect(r.body.length).toBe(0);
  });
  it('un visiteur ne peut pas traiter une demande', async () => {
    const id = (await pool.query(`SELECT id FROM appointment_requests LIMIT 1`)).rows[0].id;
    await anon().post(`/api/staff/appointment-requests/${id}/reject`).set('Origin', ORIGIN).send({}).expect(401);
    await kabore.post(`/api/staff/appointment-requests/${id}/reject`).send({}).expect(403);
  });
  it('fonctionnalité désactivable par l’administration', async () => {
    await pool.query(`UPDATE feature_flags SET enabled = false WHERE key = 'public_booking'`);
    await anon().get('/api/public/services').expect(503);
    await pool.query(`UPDATE feature_flags SET enabled = true WHERE key = 'public_booking'`);
  });
});
