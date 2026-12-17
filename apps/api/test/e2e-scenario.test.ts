// Scénario de bout en bout OBLIGATOIRE (ordre de mission, LOT 08) — exécuté contre l'API réelle et PostgreSQL.
// Un secrétaire crée un patient. Le patient active son compte, se connecte et prend rendez-vous. Le professionnel
// confirme le rendez-vous, enregistre la consultation et publie un document validé. Le patient reçoit une
// notification et consulte son document. Un autre patient ne peut jamais y accéder, même en manipulant les URL ou l'API.
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { ORIGIN, USERS, demoPdf, freeSlot, getApp, lastInvitationCode, login, type Agent } from './helpers.ts';
import { pool } from '../src/db/client.ts';

describe('Scénario E2E obligatoire', () => {
  const email = `e2e.${Date.now()}@demo.hosco.bf`;
  const password = 'MotDePasse-E2E-2026';
  let secretary: Agent, patient: Agent, doctor: Agent, other: Agent;
  let patientId = '', ipp = '', practitionerId = '', appointmentId = '', documentId = '', downloadUrl = '';

  beforeAll(async () => {
    secretary = await login(USERS.secretary);
    doctor = await login(USERS.kabore);
    other = await login(USERS.moussa);
  });

  it('1. le secrétariat crée le patient et envoie une invitation', async () => {
    const r = await secretary.post('/api/staff/patients').send({ lastName: 'Test', firstName: 'Bintou', birthDate: '1990-05-17', sex: 'F', email, identityDocument: 'CNIB', invite: true }).expect(201);
    patientId = r.body.id; ipp = r.body.ipp;
    expect(r.body.invitationCode).toMatch(/^HOSCO-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(lastInvitationCode(email)).toBe(r.body.invitationCode);
  });

  it('2. le patient active son compte (vérification d’identité) puis se connecte avec double facteur', async () => {
    const code = lastInvitationCode(email);
    const anon = request.agent(getApp());
    // Mauvaise date de naissance : refus générique
    await anon.post('/api/activation/check').send({ code, birthDate: '1990-01-01', ipp }).expect(400);
    await anon.post('/api/activation/check').send({ code, birthDate: '1990-05-17', ipp }).expect(200);
    await anon.post('/api/activation/complete').send({ code, birthDate: '1990-05-17', ipp, password, acceptTerms: true }).expect(201);
    // Code à usage unique
    await anon.post('/api/activation/complete').send({ code, birthDate: '1990-05-17', ipp, password, acceptTerms: true }).expect(400);
    patient = await login(email, password);
    const me = await patient.get('/api/me').expect(200);
    expect(me.body.patient.id).toBe(patientId);
  });

  it('3. le patient prend rendez-vous (statut « en attente »)', async () => {
    const services = await patient.get('/api/booking/services').expect(200);
    const cardio = services.body.find((s: { name: string }) => s.name === 'Médecine spécialisée I');
    const pr = await patient.get('/api/booking/practitioners').query({ serviceId: cardio.id }).expect(200);
    practitionerId = pr.body[0].id;
    const startsAt = await freeSlot(patient, practitionerId, 3);
    const r = await patient.post('/api/me/appointments').send({ practitionerId, startsAt, reason: 'Première consultation' }).expect(201);
    appointmentId = r.body.id;
    expect(r.body.status).toBe('pending');
  });

  it('4. le professionnel confirme le rendez-vous et enregistre la consultation', async () => {
    await doctor.post(`/api/staff/appointments/${appointmentId}/status`).send({ status: 'confirmed' }).expect(200);
    const r = await doctor.post(`/api/staff/patients/${patientId}/encounters`).send({ appointmentId, vitals: { bloodPressure: '12/8', pulse: '70' }, notes: 'Notes fictives', conclusion: 'Conclusion fictive' }).expect(201);
    expect(r.body.id).toBeTruthy();
    const appts = await patient.get('/api/me/appointments').expect(200);
    expect(appts.body.find((a: { id: string }) => a.id === appointmentId).status).toBe('completed');
    // Les notes sont chiffrées au repos
    const raw = await pool.query('SELECT notes_enc FROM medical_encounters WHERE id = $1', [r.body.id]);
    expect(raw.rows[0].notes_enc).not.toContain('Notes fictives');
  });

  it('5. le document suit le circuit brouillon → validation → publication', async () => {
    const up = await doctor.post(`/api/staff/patients/${patientId}/documents`).field('category', 'report').field('title', 'Compte rendu E2E')
      .attach('file', demoPdf('Compte rendu E2E'), { filename: 'cr.pdf', contentType: 'application/pdf' }).expect(201);
    documentId = up.body.id;
    expect(up.body.status).toBe('draft');
    // Invisible tant que non publié, même pour le patient concerné
    expect((await patient.get('/api/me/documents').expect(200)).body.some((d: { id: string }) => d.id === documentId)).toBe(false);
    await patient.post(`/api/me/documents/${documentId}/link`).expect(404);
    await doctor.post(`/api/staff/documents/${documentId}/publish`).expect(409); // jamais de publication sans validation
    await doctor.post(`/api/staff/documents/${documentId}/submit`).expect(200);
    await doctor.post(`/api/staff/documents/${documentId}/validate`).expect(200);
    const pub = await doctor.post(`/api/staff/documents/${documentId}/publish`).expect(200);
    expect(pub.body.status).toBe('published');
  });

  it('6. le patient reçoit une notification générique et télécharge son document', async () => {
    const n = await patient.get('/api/me/notifications').expect(200);
    const notif = n.body.find((x: { type: string }) => x.type === 'document_available');
    expect(notif.title).toBe('Un nouveau document est disponible');
    expect(notif.title).not.toMatch(/E2E|compte rendu/i); // aucune information médicale
    const link = await patient.post(`/api/me/documents/${documentId}/link`).expect(200);
    downloadUrl = link.body.url;
    const file = await patient.get(downloadUrl).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect((file.body as Buffer).toString('latin1')).toContain('Compte rendu E2E');
  });

  it('7. un autre patient ne peut JAMAIS accéder au document (URL, API, jeton volé)', async () => {
    await other.post(`/api/me/documents/${documentId}/link`).expect(404);
    await other.get(downloadUrl).expect(404);                         // jeton émis pour un autre utilisateur
    await request(getApp()).get(downloadUrl).expect(404);             // sans session
    const docs = await other.get('/api/me/documents').expect(200);
    expect(docs.body.some((d: { id: string }) => d.id === documentId)).toBe(false);
    await other.get(`/api/staff/patients/${patientId}`).expect(403);
    await other.post(`/api/me/appointments/${appointmentId}/cancel`).expect(404);
    // Paramètres pollués : l'identifiant patient vient toujours de la session
    const polluted = await other.get('/api/me/documents').query({ patientId }).expect(200);
    expect(polluted.body.some((d: { id: string }) => d.id === documentId)).toBe(false);
  });

  it('8. les accès sensibles sont journalisés', async () => {
    const r = await pool.query(`SELECT action, outcome FROM audit_logs WHERE resource_id = $1 ORDER BY id`, [documentId]);
    const actions = r.rows.map((x) => `${x.action}:${x.outcome}`);
    expect(actions).toEqual(expect.arrayContaining([
      'document.upload:success', 'document.submit:success', 'document.validate:success', 'document.publish:success',
      'document.link:success', 'document.download:success', 'document.link:denied', 'document.download:denied',
    ]));
  });

  it('une écriture depuis un site tiers est refusée (CSRF), même avec une session valide', async () => {
    await patient.post(`/api/me/notifications/read-all`).set('Origin', 'https://pirate.example').expect(403);
    await patient.post(`/api/me/notifications/read-all`).set('Origin', ORIGIN).expect(200);
  });
});
