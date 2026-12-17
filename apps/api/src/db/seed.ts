// Données de DÉMONSTRATION — entièrement fictives. Interdit en production.
import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { config } from '../config.js';
import { db, pool, schema } from './client.js';
import { migrate } from './migrate.js';
import { hashPassword } from '../auth.js';
import { encryptText, hashSecret, sha256 } from '../lib/crypto.js';
import { storage } from '../lib/storage.js';
import { FEATURES } from '../lib/features.js';
import { DEMO_PRACTITIONERS, servicesWithoutPractitioner, syncServiceCatalog } from './services-catalog.js';

export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'Demo-HOSCO-2026';

/** PDF minimal valide (une page de texte) pour les documents de démonstration. */
export function demoPdf(title: string): Buffer {
  const text = `${title} - DOCUMENT DE DEMONSTRATION - DONNEES FICTIVES`.replace(/[()\\]/g, '');
  const stream = `BT /F1 14 Tf 50 780 Td (${text}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

export async function seedDemo(opts: { log?: (m: string) => void } = {}) {
  const log = opts.log ?? console.log;
  if (config.NODE_ENV === 'production' && !config.DEMO_MODE) throw new Error('Seed de démonstration interdit en production.');

  const [existing] = await db.select().from(schema.organizations).where(eq(schema.organizations.slug, 'hosco'));
  if (existing) {
    await syncDemoCatalog(existing.id, log);
    log('Données de démonstration déjà présentes (catalogue des services synchronisé).');
    return;
  }

  const pwd = await hashPassword(DEMO_PASSWORD);
  const [orgRow] = await db.insert(schema.organizations).values({ name: 'Hôpital Saint Camille de Ouagadougou', slug: 'hosco' }).returning();
  const orgId = orgRow.id;
  // Second établissement pour démontrer le cloisonnement
  const [org2] = await db.insert(schema.organizations).values({ name: 'Établissement de test B', slug: 'etab-b' }).returning();

  for (const [key, description] of Object.entries(FEATURES)) {
    const locked = ['online_payment', 'sms', 'e_signature'].includes(key);
    await db.insert(schema.featureFlags).values({ key, description, enabled: !locked, locked }).onConflictDoNothing();
  }
  await db.insert(schema.settings).values([
    { key: 'retention.audit_logs_days', value: 3650 },
    { key: 'retention.notifications_days', value: 365 },
    { key: 'retention.expired_sessions_days', value: 7 },
  ]);

  const svc = await syncServiceCatalog(orgId);
  const [svcB] = await db.insert(schema.medicalServices).values({ organizationId: org2.id, name: 'Médecine générale', slug: 'medecine-generale' }).returning();

  async function user(name: string, email: string, role: string, organizationId: string | null) {
    const [u] = await db.insert(schema.users).values({ name, email, emailVerified: true, role, organizationId, twoFactorEnabled: true }).returning();
    await db.insert(schema.accounts).values({ userId: u.id, accountId: u.id, providerId: 'credential', password: pwd });
    return u;
  }

  const admin = await user('Admin technique', 'admin@demo.hosco.bf', 'admin', orgId);
  const secretary = await user('Clarisse Nikiéma', 'secretariat@demo.hosco.bf', 'secretary', orgId);
  const pract: Record<string, typeof schema.practitioners.$inferSelect> = {};
  const practDefs = [
    ['Dr Issa Kaboré', 'dr.kabore@demo.hosco.bf', 'medecine-specialisee-1', 'Cardiologue', true],
    ['Dr Mariam Traoré', 'dr.traore@demo.hosco.bf', 'medecine-generale', 'Médecin généraliste', true],
    ['Dr Paul Zongo', 'dr.zongo@demo.hosco.bf', 'medecine-generale', 'Médecin généraliste', false],
    ['Dr Hélène Somé', 'dr.some@demo.hosco.bf', 'pediatrie', 'Pédiatre', false],
  ] as const;
  for (const [name, email, service, specialty, canValidate] of practDefs) {
    const u = await user(name, email, 'practitioner', orgId);
    const [p] = await db.insert(schema.practitioners).values({ organizationId: orgId, userId: u.id, serviceId: svc[service], specialty, canValidate }).returning();
    pract[email] = p;
    for (let wd = 1; wd <= 5; wd++) {
      await db.insert(schema.practitionerAvailabilities).values([
        { practitionerId: p.id, weekday: wd, startTime: '08:00', endTime: '12:00' },
        { practitionerId: p.id, weekday: wd, startTime: '14:00', endTime: '17:00' },
      ]);
    }
  }
  const uB = await user('Dr Autre Établissement', 'dr.autre@demo.etab-b.bf', 'practitioner', org2.id);
  await db.insert(schema.practitioners).values({ organizationId: org2.id, userId: uB.id, serviceId: svcB.id, specialty: 'Médecin généraliste', canValidate: true });

  // Patients fictifs
  const awaUser = await user('Awa Ouédraogo', 'awa.ouedraogo@demo.hosco.bf', 'patient', orgId);
  const [awa] = await db.insert(schema.patients).values({ organizationId: orgId, ipp: 'IPP-000001', lastName: 'Ouédraogo', firstName: 'Awa', birthDate: '1988-03-12', sex: 'F', phone: '+226 70 00 00 01', email: 'awa.ouedraogo@demo.hosco.bf', userId: awaUser.id, identityDocument: 'CNIB', identityVerifiedAt: new Date(), createdBy: secretary.id }).returning();
  const moussaUser = await user('Moussa Ilboudo', 'moussa.ilboudo@demo.hosco.bf', 'patient', orgId);
  const [moussa] = await db.insert(schema.patients).values({ organizationId: orgId, ipp: 'IPP-000002', lastName: 'Ilboudo', firstName: 'Moussa', birthDate: '1965-07-04', sex: 'M', email: 'moussa.ilboudo@demo.hosco.bf', userId: moussaUser.id, identityDocument: 'CNIB', identityVerifiedAt: new Date(), createdBy: secretary.id }).returning();
  const [fatimata] = await db.insert(schema.patients).values({ organizationId: orgId, ipp: 'IPP-000003', lastName: 'Sanou', firstName: 'Fatimata', birthDate: '1981-11-20', sex: 'F', email: 'fatimata.sanou@demo.hosco.bf', identityDocument: 'Passeport', identityVerifiedAt: new Date(), createdBy: secretary.id }).returning();
  await db.insert(schema.patientInvitations).values({ patientId: fatimata.id, codeHash: hashSecret('HOSCO-DEMO-2026'), email: fatimata.email!, expiresAt: new Date(Date.now() + 30 * 86400000), createdBy: secretary.id });
  for (const p of [awa, moussa]) {
    await db.insert(schema.consents).values([{ patientId: p.id, type: 'portal_terms', version: '2026-11' }, { patientId: p.id, type: 'data_processing', version: '2026-11' }]);
  }

  const kabore = pract['dr.kabore@demo.hosco.bf'], traore = pract['dr.traore@demo.hosco.bf'];
  for (const [patientId, p] of [[awa.id, kabore], [awa.id, traore], [moussa.id, kabore]] as const) {
    await db.insert(schema.patientAccessGrants).values({ organizationId: orgId, patientId, practitionerId: p.id, reason: 'care_team', grantedBy: secretary.id });
  }

  // Historique de rendez-vous et un rendez-vous à venir (jour ouvré suivant, 09:30 UTC)
  const next = new Date(); next.setUTCDate(next.getUTCDate() + 1);
  while ([0, 6].includes(next.getUTCDay())) next.setUTCDate(next.getUTCDate() + 1);
  next.setUTCHours(9, 30, 0, 0);
  const past = new Date(Date.now() - 4 * 86400000); past.setUTCHours(10, 0, 0, 0);
  await db.insert(schema.appointments).values([
    { organizationId: orgId, patientId: awa.id, practitionerId: kabore.id, serviceId: kabore.serviceId, startsAt: next, endsAt: new Date(next.getTime() + 30 * 60000), status: 'confirmed', reason: 'Consultation de suivi', createdBy: secretary.id },
    { organizationId: orgId, patientId: awa.id, practitionerId: traore.id, serviceId: traore.serviceId, startsAt: past, endsAt: new Date(past.getTime() + 30 * 60000), status: 'completed', createdBy: secretary.id },
  ]);
  const [enc] = await db.insert(schema.medicalEncounters).values({ organizationId: orgId, patientId: awa.id, practitionerId: traore.id, encounterAt: past, vitalsEnc: encryptText(JSON.stringify({ bloodPressure: '12/8', pulse: '72' })), notesEnc: encryptText('Données fictives de démonstration.'), conclusionEnc: encryptText('Examen sans particularité (démo).') }).returning();

  async function doc(patientId: string, title: string, category: string, status: 'published' | 'pending_validation', creator: string, validator?: string) {
    const buf = demoPdf(title);
    const key = `${orgId}/${patientId}/${crypto.randomUUID()}`;
    await storage.put(key, buf);
    const now = new Date();
    const [d] = await db.insert(schema.medicalDocuments).values({ organizationId: orgId, patientId, encounterId: enc.id, category, title, status, storageKey: key, mimeType: 'application/pdf', sizeBytes: buf.length, sha256: sha256(buf), createdBy: creator, validatedBy: status === 'published' ? validator : null, validatedAt: status === 'published' ? now : null, publishedAt: status === 'published' ? now : null }).returning();
    return d;
  }
  await doc(awa.id, 'Compte rendu de consultation - Médecine générale', 'report', 'published', traore.userId, traore.userId);
  const rx = await doc(awa.id, 'Ordonnance - Dr Mariam Traoré', 'prescription', 'published', traore.userId, traore.userId);
  await db.insert(schema.prescriptions).values({ organizationId: orgId, patientId: awa.id, practitionerId: traore.id, encounterId: enc.id, documentId: rx.id, validUntil: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10) });
  await doc(moussa.id, 'Compte rendu - Cardiologie', 'report', 'pending_validation', kabore.userId);

  await db.insert(schema.labResults).values([
    { organizationId: orgId, patientId: awa.id, testName: 'Glycémie à jeun', valueEnc: encryptText('0,92')!, unit: 'g/L', referenceRange: '0,70 – 1,10', status: 'published', enteredBy: traore.userId, validatedBy: traore.userId, validatedAt: new Date(), publishedAt: new Date() },
    { organizationId: orgId, patientId: awa.id, testName: 'Bilan lipidique', valueEnc: encryptText('En cours')!, status: 'pending_validation', enteredBy: traore.userId },
  ]);
  await db.insert(schema.invoices).values([
    { organizationId: orgId, patientId: awa.id, number: 'F-2026-00001', label: 'Consultation de médecine générale', amountXof: 10000, status: 'paid', createdBy: secretary.id },
    { organizationId: orgId, patientId: awa.id, number: 'F-2026-00002', label: 'Analyses de laboratoire', amountXof: 15000, status: 'issued', createdBy: secretary.id },
  ]);
  await db.insert(schema.notifications).values([
    { userId: awaUser.id, type: 'document_available', title: 'Un nouveau document est disponible', link: '/espace-patient/documents' },
    { userId: awaUser.id, type: 'result_available', title: 'Un résultat est disponible', link: '/espace-patient/resultats' },
  ]);
  const [conv] = await db.insert(schema.conversations).values({ organizationId: orgId, patientId: awa.id, practitionerId: kabore.id, subject: 'Préparation de la consultation' }).returning();
  await db.insert(schema.messages).values({ conversationId: conv.id, senderUserId: kabore.userId, bodyEnc: encryptText('Bonjour, pensez à apporter vos derniers résultats (message de démonstration).')! });

  await syncDemoCatalog(orgId, log, pwd);
  void admin;
  log('Données de démonstration créées (fictives).');
  log(`Mot de passe des comptes de démo : ${DEMO_PASSWORD} — codes de vérification visibles dans /api/dev/mailbox`);
  log('Code d’invitation de démo (Fatimata Sanou, née le 1981-11-20, IPP-000003) : HOSCO-DEMO-2026');
}

/** Services réels + un professionnel fictif par service réservable qui n'en a pas (idempotent). */
async function syncDemoCatalog(orgId: string, log: (m: string) => void, pwd?: string) {
  const ids = await syncServiceCatalog(orgId);
  const missing = await servicesWithoutPractitioner(orgId, ids);
  for (const d of DEMO_PRACTITIONERS.filter((p) => missing.has(p.slug))) {
    const email = `demo.${d.slug}@demo.hosco.bf`;
    const [already] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
    if (already) continue;
    pwd ??= await hashPassword(DEMO_PASSWORD);
    const [u] = await db.insert(schema.users).values({ name: d.name, email, emailVerified: true, role: 'practitioner', organizationId: orgId, twoFactorEnabled: true }).returning();
    await db.insert(schema.accounts).values({ userId: u.id, accountId: u.id, providerId: 'credential', password: pwd });
    const [p] = await db.insert(schema.practitioners).values({ organizationId: orgId, userId: u.id, serviceId: ids[d.slug], specialty: d.specialty, title: d.name.startsWith('Dr') ? 'Dr' : '' }).returning();
    for (let wd = 1; wd <= 5; wd++) await db.insert(schema.practitionerAvailabilities).values({ practitionerId: p.id, weekday: wd, startTime: '08:00', endTime: '12:00' });
    log(`Professionnel fictif ajouté : ${d.name} (${d.slug})`);
  }
}

if (/seed\.(ts|js)$/.test(process.argv[1] ?? '')) {
  await migrate(config.DATABASE_URL);
  await seedDemo();
  await pool.end();
}
