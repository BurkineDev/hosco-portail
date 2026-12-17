// Cloisonnement des patients et des établissements, permissions par rôle, téléversement, intégrité de l'audit.
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { ORIGIN, USERS, demoPdf, getApp, login, type Agent } from './helpers.ts';
import { pool } from '../src/db/client.ts';
import { signDownloadToken } from '../src/lib/crypto.ts';

let awa: Agent, moussa: Agent, secretary: Agent, admin: Agent, kabore: Agent, zongo: Agent, otherOrg: Agent;
let awaId: string, moussaId: string, awaDocId: string, moussaDraftId: string, awaConvId: string;
const ids = async (sql: string, p: unknown[] = []) => (await pool.query(sql, p)).rows;

beforeAll(async () => {
  [awa, moussa, secretary, admin, kabore, zongo, otherOrg] = await Promise.all([
    login(USERS.awa), login(USERS.moussa), login(USERS.secretary), login(USERS.admin), login(USERS.kabore), login(USERS.zongo), login(USERS.otherOrg),
  ]);
  awaId = (await ids(`SELECT id FROM patients WHERE ipp = 'IPP-000001'`))[0].id;
  // Isolation : d'autres fichiers de test peuvent avoir donné un droit d'accès au Dr Zongo (réservation) ; on part d'un état sans droit.
  await ids(`DELETE FROM patient_access_grants WHERE practitioner_id IN (SELECT p.id FROM practitioners p JOIN users u ON u.id = p.user_id WHERE u.email = $1)`, [USERS.zongo]);
  moussaId = (await ids(`SELECT id FROM patients WHERE ipp = 'IPP-000002'`))[0].id;
  awaDocId = (await ids(`SELECT id FROM medical_documents WHERE patient_id = $1 AND status = 'published' LIMIT 1`, [awaId]))[0].id;
  moussaDraftId = (await ids(`SELECT id FROM medical_documents WHERE patient_id = $1 LIMIT 1`, [moussaId]))[0].id;
  awaConvId = (await ids(`SELECT id FROM conversations WHERE patient_id = $1 LIMIT 1`, [awaId]))[0].id;
});

describe('Authentification', () => {
  it('aucune inscription libre', async () => {
    const r = await request(getApp()).post('/api/auth/sign-up/email').set('Origin', ORIGIN).send({ email: 'x@y.bf', password: 'Azerty123456', name: 'X' });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });
  it('pas de session tant que le second facteur n’est pas validé', async () => {
    const agent = request.agent(getApp());
    const r = await agent.post('/api/auth/sign-in/email').set('Origin', ORIGIN).send({ email: USERS.awa, password: 'Demo-HOSCO-2026' }).expect(200);
    expect(r.body.twoFactorRedirect).toBe(true);
    await agent.get('/api/me').expect(401);
    await agent.post('/api/auth/two-factor/verify-otp').set('Origin', ORIGIN).send({ code: '000000' }).expect((res) => expect(res.status).toBeGreaterThanOrEqual(400));
    await agent.get('/api/me').expect(401);
  });
  it('mauvais mot de passe : 401 générique', async () => {
    const r = await request(getApp()).post('/api/auth/sign-in/email').set('Origin', ORIGIN).send({ email: USERS.awa, password: 'mauvais-mot-de-passe' });
    expect(r.status).toBe(401);
  });
  it('appels anonymes refusés', async () => {
    for (const url of ['/api/me', '/api/me/documents', '/api/staff/patients', '/api/admin/users', '/api/booking/services']) {
      await request(getApp()).get(url).expect(401);
    }
  });
  it('un compte désactivé perd ses sessions et ne peut plus se reconnecter', async () => {
    const victim = await login(USERS.zongo);
    const zongoUser = (await ids(`SELECT id FROM users WHERE email = $1`, [USERS.zongo]))[0].id;
    await admin.patch(`/api/admin/users/${zongoUser}`).send({ active: false }).expect(200);
    await victim.get('/api/staff/dashboard').expect(401);
    await expect(login(USERS.zongo)).rejects.toThrow();
    await admin.patch(`/api/admin/users/${zongoUser}`).send({ active: true }).expect(200);
    zongo = await login(USERS.zongo);
  });
});

describe('Cloisonnement des patients (IDOR)', () => {
  it('un patient ne voit que SES documents publiés', async () => {
    const r = await moussa.get('/api/me/documents').expect(200);
    expect(r.body.every((d: { id: string }) => d.id !== awaDocId)).toBe(true);
    await moussa.post(`/api/me/documents/${awaDocId}/link`).expect(404);
  });
  it('jeton de téléchargement forgé ou détourné refusé', async () => {
    const moussaUser = (await ids(`SELECT user_id FROM patients WHERE id = $1`, [moussaId]))[0].user_id;
    // Même signé correctement pour Moussa, le document d'Awa reste inaccessible (contrôle au moment du téléchargement)
    const forged = signDownloadToken({ d: awaDocId, u: moussaUser, exp: Date.now() + 60000 });
    await moussa.get(`/api/files/${forged}`).expect(404);
    await moussa.get(`/api/files/abc.def`).expect(404);
    const expired = signDownloadToken({ d: awaDocId, u: moussaUser, exp: Date.now() - 1 });
    await moussa.get(`/api/files/${expired}`).expect(404);
  });
  it('un patient ne voit pas un brouillon le concernant', async () => {
    const r = await moussa.get('/api/me/documents').expect(200);
    expect(r.body.some((d: { id: string }) => d.id === moussaDraftId)).toBe(false);
  });
  it('conversations, rendez-vous et notifications d’autrui inaccessibles', async () => {
    await moussa.get(`/api/me/conversations/${awaConvId}`).expect(404);
    await moussa.post(`/api/me/conversations/${awaConvId}/messages`).send({ body: 'intrusion' }).expect(404);
    const appt = (await ids(`SELECT id FROM appointments WHERE patient_id = $1 LIMIT 1`, [awaId]))[0].id;
    await moussa.post(`/api/me/appointments/${appt}/cancel`).expect(404);
    await moussa.post(`/api/me/appointments/${appt}/reschedule`).send({ startsAt: new Date(Date.now() + 86400000).toISOString() }).expect((r) => expect([400, 404]).toContain(r.status));
    const notif = (await ids(`SELECT n.id FROM notifications n JOIN patients p ON p.user_id = n.user_id WHERE p.id = $1 LIMIT 1`, [awaId]))[0].id;
    await moussa.post(`/api/me/notifications/${notif}/read`).expect(404);
  });
  it('un patient n’accède à aucune route du personnel ou de l’administration', async () => {
    await awa.get('/api/staff/patients').expect(403);
    await awa.get(`/api/staff/patients/${moussaId}`).expect(403);
    await awa.post(`/api/staff/documents/${awaDocId}/publish`).expect(403);
    await awa.get('/api/admin/audit').expect(403);
  });
  it('les identifiants non UUID sont rejetés proprement (pas d’injection)', async () => {
    await awa.post(`/api/me/documents/1'%20OR%20'1'='1/link`).expect(400);
    const r = await secretary.get('/api/staff/patients').query({ q: "'; DROP TABLE patients; --" }).expect(200);
    expect(Array.isArray(r.body)).toBe(true);
    expect((await ids(`SELECT count(*)::int AS n FROM patients`))[0].n).toBeGreaterThan(0);
  });
});

describe('Accès des professionnels et du personnel', () => {
  it('un praticien sans droit d’accès ne voit pas le dossier (404) et la tentative est journalisée', async () => {
    await zongo.get(`/api/staff/patients/${awaId}`).expect(404);
    const list = await zongo.get('/api/staff/patients').expect(200);
    expect(list.body.length).toBe(0);
    const log = await ids(`SELECT 1 FROM audit_logs WHERE action = 'patient.access' AND outcome = 'denied' AND patient_id = $1`, [awaId]);
    expect(log.length).toBeGreaterThan(0);
  });
  it('un praticien autorisé voit le dossier médical', async () => {
    const r = await kabore.get(`/api/staff/patients/${awaId}`).expect(200);
    expect(r.body.encounters).toBeDefined();
  });
  it('le secrétariat voit l’administratif mais jamais le médical', async () => {
    const r = await secretary.get(`/api/staff/patients/${awaId}`).expect(200);
    expect(r.body.encounters).toBeUndefined();
    expect(r.body.documents).toBeUndefined();
    await secretary.post(`/api/staff/patients/${awaId}/encounters`).send({ notes: 'x' }).expect(403);
    await secretary.post(`/api/staff/documents/${awaDocId}/link`).expect(403);
  });
  it('un praticien non valideur ne peut pas valider', async () => {
    await kabore.post(`/api/staff/documents/${moussaDraftId}/validate`).expect(200); // Kaboré est valideur
    const zongoUser = (await ids(`SELECT id FROM users WHERE email = $1`, [USERS.zongo]))[0].id;
    // Zongo obtient un accès mais n'est pas habilité à valider
    const zp = (await ids(`SELECT id FROM practitioners WHERE user_id = $1`, [zongoUser]))[0].id;
    const org = (await ids(`SELECT organization_id FROM patients WHERE id = $1`, [moussaId]))[0].organization_id;
    await pool.query(`INSERT INTO patient_access_grants(organization_id, patient_id, practitioner_id, reason) VALUES ($1,$2,$3,'care_team')`, [org, moussaId, zp]);
    const up = await zongo.post(`/api/staff/patients/${moussaId}/documents`).field('category', 'report').field('title', 'Brouillon Zongo')
      .attach('file', demoPdf('Zongo'), { filename: 'z.pdf', contentType: 'application/pdf' }).expect(201);
    await zongo.post(`/api/staff/documents/${up.body.id}/submit`).expect(200);
    await zongo.post(`/api/staff/documents/${up.body.id}/validate`).expect(403);
  });
  it('l’administrateur technique n’a aucun accès au contenu médical', async () => {
    await admin.get(`/api/staff/patients/${awaId}`).expect(403);
    await admin.get('/api/staff/patients').expect(403);
    await admin.post(`/api/me/documents/${awaDocId}/link`).expect(403);
    const audit = await admin.get('/api/admin/audit').expect(200);
    expect(audit.body[0].patientId).toBeUndefined(); // pseudonymisé
  });
});

describe('Cloisonnement des établissements', () => {
  it('un praticien d’un autre établissement ne voit rien', async () => {
    await otherOrg.get(`/api/staff/patients/${awaId}`).expect(404);
    const r = await otherOrg.get('/api/staff/patients').expect(200);
    expect(r.body.length).toBe(0);
    const ap = await otherOrg.get('/api/staff/appointments').expect(200);
    expect(ap.body.length).toBe(0);
    await otherOrg.post(`/api/staff/documents/${awaDocId}/link`).expect(404);
  });
});

describe('Téléversement sécurisé', () => {
  const up = (agent: Agent, buf: Buffer, name: string, type: string) =>
    agent.post(`/api/staff/patients/${awaId}/documents`).field('category', 'report').field('title', 'Test fichier').attach('file', buf, { filename: name, contentType: type });

  it('refuse un exécutable déguisé en PDF', async () => {
    await up(kabore, Buffer.from('MZ\x90\x00\x03\x00\x00\x00binaire'), 'cr.pdf', 'application/pdf').expect(400);
  });
  it('refuse du HTML (XSS) déguisé en PDF', async () => {
    await up(kabore, Buffer.from('<html><script>alert(1)</script></html>'), 'cr.pdf', 'application/pdf').expect(400);
  });
  it('refuse un PDF contenant du JavaScript', async () => {
    const pdf = Buffer.from(demoPdf('x').toString('latin1').replace('/Type /Catalog', '/Type /Catalog /OpenAction << /S /JavaScript /JS (app.alert(1)) >>'), 'latin1');
    await up(kabore, pdf, 'cr.pdf', 'application/pdf').expect(400);
  });
  it('refuse un fichier trop volumineux', async () => {
    const big = Buffer.concat([demoPdf('gros'), Buffer.alloc(21 * 1024 * 1024)]);
    await up(kabore, big, 'gros.pdf', 'application/pdf').expect(413);
  });
  it('accepte un PDF valide, stocké chiffré', async () => {
    const r = await up(kabore, demoPdf('Valide'), 'ok.pdf', 'application/pdf').expect(201);
    const key = (await ids(`SELECT storage_key FROM medical_documents WHERE id = $1`, [r.body.id]))[0].storage_key;
    const fs = await import('node:fs');
    const raw = fs.readFileSync(`/tmp/hosco-test-storage/${key}`);
    expect(raw.toString('latin1')).not.toContain('%PDF');
  });
});

describe('Intégrité', () => {
  it('le journal d’audit est en ajout seul', async () => {
    await expect(pool.query(`UPDATE audit_logs SET action = 'x'`)).rejects.toThrow(/ajout seul/);
    await expect(pool.query(`DELETE FROM audit_logs`)).rejects.toThrow(/ajout seul/);
  });
  it('la base refuse une publication sans validation', async () => {
    await expect(pool.query(`UPDATE medical_documents SET status = 'published', published_at = now() WHERE id = $1 AND validated_by IS NULL`, [moussaDraftId === awaDocId ? '' : (await ids(`SELECT id FROM medical_documents WHERE validated_by IS NULL LIMIT 1`))[0].id]))
      .rejects.toThrow(/documents_published_requires_validation/);
  });
  it('les fonctionnalités verrouillées ne peuvent pas être activées', async () => {
    await admin.patch('/api/admin/feature-flags/online_payment').send({ enabled: true }).expect(409);
  });
  it('les en-têtes de sécurité sont présents', async () => {
    const r = await request(getApp()).get('/api/health').expect(200);
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['content-security-policy']).toContain("default-src 'none'");
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['x-powered-by']).toBeUndefined();
  });
});
