// Réservation : concurrence, grille de disponibilités, machine à états.
import { describe, it, expect, beforeAll } from 'vitest';
import { USERS, freeSlot, login, type Agent } from './helpers.ts';
import { pool } from '../src/db/client.ts';

let awa: Agent, moussa: Agent, secretary: Agent, kabore: Agent, traore: Agent;
let zongoId: string;

beforeAll(async () => {
  [awa, moussa, secretary, kabore, traore] = await Promise.all([login(USERS.awa), login(USERS.moussa), login(USERS.secretary), login(USERS.kabore), login(USERS.traore)]);
  zongoId = (await pool.query(`SELECT p.id FROM practitioners p JOIN users u ON u.id = p.user_id WHERE u.email = $1`, [USERS.zongo])).rows[0].id;
});

describe('Réservation concurrente', () => {
  it('deux patients sur le même créneau en même temps : un seul réussit', async () => {
    const startsAt = await freeSlot(awa, zongoId, 5);
    const results = await Promise.all([
      awa.post('/api/me/appointments').send({ practitionerId: zongoId, startsAt }),
      moussa.post('/api/me/appointments').send({ practitionerId: zongoId, startsAt }),
    ]);
    const codes = results.map((r) => r.status).sort();
    expect(codes).toEqual([201, 409]);
    const loser = results.find((r) => r.status === 409)!;
    expect(loser.body.error.code).toBe('slot_unavailable');
    const n = await pool.query(`SELECT count(*)::int AS n FROM appointments WHERE practitioner_id = $1 AND starts_at = $2 AND status IN ('pending','confirmed')`, [zongoId, startsAt]);
    expect(n.rows[0].n).toBe(1);
  });

  it('rafale de 10 réservations simultanées sur un créneau : exactement une', async () => {
    const startsAt = await freeSlot(secretary, zongoId, 7);
    const patients = (await pool.query(`SELECT id FROM patients ORDER BY ipp LIMIT 3`)).rows.map((r) => r.id);
    const burst = await Promise.all(Array.from({ length: 10 }, (_, i) =>
      secretary.post('/api/staff/appointments').send({ patientId: patients[i % patients.length], practitionerId: zongoId, startsAt })));
    expect(burst.filter((r) => r.status === 201).length).toBe(1);
    expect(burst.filter((r) => r.status === 409).length).toBe(9);
  });

  it('le créneau pris n’est plus proposé', async () => {
    const r = await awa.get('/api/booking/slots').query({ practitionerId: zongoId, days: 14 }).expect(200);
    const taken = (await pool.query(`SELECT starts_at FROM appointments WHERE practitioner_id = $1 AND status IN ('pending','confirmed')`, [zongoId])).rows.map((x) => new Date(x.starts_at).toISOString());
    const offered = r.body.days.flatMap((d: { slots: { startsAt: string; available: boolean }[] }) => d.slots).filter((s: { available: boolean }) => s.available).map((s: { startsAt: string }) => s.startsAt);
    for (const t of taken) expect(offered).not.toContain(t);
  });
});

describe('Validation des créneaux', () => {
  it('refuse un horaire hors grille, passé ou trop lointain', async () => {
    const slot = new Date(await freeSlot(awa, zongoId));
    const offGrid = new Date(slot.getTime() + 7 * 60000).toISOString();
    await awa.post('/api/me/appointments').send({ practitionerId: zongoId, startsAt: offGrid }).expect(400);
    const night = new Date(slot); night.setUTCHours(2, 0, 0, 0);
    await awa.post('/api/me/appointments').send({ practitionerId: zongoId, startsAt: night.toISOString() }).expect(400);
    await awa.post('/api/me/appointments').send({ practitionerId: zongoId, startsAt: new Date(Date.now() - 86400000).toISOString() }).expect(400);
    await awa.post('/api/me/appointments').send({ practitionerId: zongoId, startsAt: new Date(Date.now() + 200 * 86400000).toISOString() }).expect(400);
  });
});

describe('Cycle de vie', () => {
  it('en attente → confirmé → terminé ; transitions invalides refusées', async () => {
    const traoreId = (await pool.query(`SELECT p.id FROM practitioners p JOIN users u ON u.id = p.user_id WHERE u.email = $1`, [USERS.traore])).rows[0].id;
    const startsAt = await freeSlot(awa, traoreId, 2);
    const a = await awa.post('/api/me/appointments').send({ practitionerId: traoreId, startsAt }).expect(201);
    await awa.post(`/api/me/appointments/${a.body.id}/cancel`).expect(200);
    await awa.post(`/api/me/appointments/${a.body.id}/cancel`).expect(409);
    const b = await awa.post('/api/me/appointments').send({ practitionerId: traoreId, startsAt }).expect(201); // créneau libéré
    await kabore.post(`/api/staff/appointments/${b.body.id}/status`).send({ status: 'confirmed' }).expect(404); // pas son rendez-vous
    await traore.post(`/api/staff/appointments/${b.body.id}/status`).send({ status: 'completed' }).expect(409); // doit d'abord être confirmé
    await secretary.post(`/api/staff/appointments/${b.body.id}/status`).send({ status: 'confirmed' }).expect(200);
    await traore.post(`/api/staff/appointments/${b.body.id}/status`).send({ status: 'no_show' }).expect(200);
    const notif = await awa.get('/api/me/notifications').expect(200);
    expect(notif.body.some((n: { type: string }) => n.type === 'appointment_confirmed')).toBe(true);
  });

  it('report : l’ancien rendez-vous passe « reporté », le nouveau est lié', async () => {
    const traoreId = (await pool.query(`SELECT p.id FROM practitioners p JOIN users u ON u.id = p.user_id WHERE u.email = $1`, [USERS.traore])).rows[0].id;
    const s1 = await freeSlot(moussa, traoreId, 4);
    const a = await moussa.post('/api/me/appointments').send({ practitionerId: traoreId, startsAt: s1 }).expect(201);
    const s2 = await freeSlot(moussa, traoreId, 6);
    const b = await moussa.post(`/api/me/appointments/${a.body.id}/reschedule`).send({ startsAt: s2 }).expect(201);
    expect(b.body.rescheduledFromId).toBe(a.body.id);
    const old = await pool.query(`SELECT status FROM appointments WHERE id = $1`, [a.body.id]);
    expect(old.rows[0].status).toBe('rescheduled');
  });

  it('le secrétariat gère les disponibilités ; un praticien seulement les siennes', async () => {
    const traoreId = (await pool.query(`SELECT p.id FROM practitioners p JOIN users u ON u.id = p.user_id WHERE u.email = $1`, [USERS.traore])).rows[0].id;
    const current = await secretary.get(`/api/staff/practitioners/${traoreId}/availabilities`).expect(200);
    expect(current.body.length).toBeGreaterThan(0);
    await kabore.put(`/api/staff/practitioners/${traoreId}/availabilities`).send([]).expect(403);
    await secretary.put(`/api/staff/practitioners/${traoreId}/availabilities`).send([{ weekday: 1, startTime: '09:00', endTime: '08:00' }]).expect(400);
    await secretary.put(`/api/staff/practitioners/${traoreId}/availabilities`).send(current.body.map((w: { weekday: number; startTime: string; endTime: string }) => ({ weekday: w.weekday, startTime: w.startTime.slice(0, 5), endTime: w.endTime.slice(0, 5) }))).expect(200);
  });
});
