// Back-office : secrétariat et professionnels de santé. Cloisonnement par établissement,
// accès médical réservé aux professionnels disposant d'un droit d'accès au patient.
import { Router } from 'express';
import type { Request } from 'express';
import { z } from 'zod';
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import {
  actorOf, assertPractitionerAccess, getOrgPatient, requireAuth, requirePermission,
} from '../lib/access.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { decryptText, encryptText, generateInvitationCode, hashSecret } from '../lib/crypto.js';
import { sendMail, mailTemplates } from '../lib/mailer.js';
import { notifyPatient, notifyUser } from '../lib/notify.js';
import { requireFeature } from '../lib/features.js';
import { bookAppointment, ensureGrant, getPractitioner, rescheduleAppointment, setAppointmentStatus } from './booking.js';
import { createDocument, requestStaffLink, transitionDocument, upload } from './documents.js';

export const staffRouter = Router();
staffRouter.use(requireAuth, (req, _res, next) => {
  const r = actorOf(req).role;
  if (r !== 'secretary' && r !== 'practitioner') return next(forbidden());
  next();
});

const uuid = z.string().uuid();
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const org = (req: Request) => actorOf(req).organizationId!;

// ─────────────────────────────── Patients ─────────────────────────────────────
staffRouter.get('/patients', requirePermission('patient.search'), async (req, res) => {
  const q = z.string().trim().max(80).optional().parse(req.query.q);
  const a = actorOf(req);
  const like = q ? `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  const filter = like ? or(ilike(schema.patients.lastName, like), ilike(schema.patients.firstName, like), ilike(schema.patients.ipp, like)) : undefined;
  const cols = {
    id: schema.patients.id, ipp: schema.patients.ipp, lastName: schema.patients.lastName, firstName: schema.patients.firstName,
    birthDate: schema.patients.birthDate, phone: schema.patients.phone, hasAccount: sql<boolean>`${schema.patients.userId} IS NOT NULL`,
  };
  let rows;
  if (a.role === 'practitioner') {
    // Uniquement les patients autorisés (droit d'accès actif)
    rows = await db.selectDistinct(cols).from(schema.patients)
      .innerJoin(schema.patientAccessGrants, eq(schema.patientAccessGrants.patientId, schema.patients.id))
      .where(and(eq(schema.patients.organizationId, a.organizationId!), eq(schema.patients.provisional, false), eq(schema.patientAccessGrants.practitionerId, a.practitionerId!),
        isNull(schema.patientAccessGrants.revokedAt), or(isNull(schema.patientAccessGrants.expiresAt), gte(schema.patientAccessGrants.expiresAt, new Date())), filter))
      .orderBy(asc(schema.patients.lastName)).limit(50);
  } else {
    rows = await db.select(cols).from(schema.patients).where(and(eq(schema.patients.organizationId, a.organizationId!), eq(schema.patients.provisional, false), filter)).orderBy(asc(schema.patients.lastName)).limit(50);
  }
  res.json(rows);
});

const newPatient = z.object({
  lastName: z.string().trim().min(1).max(80), firstName: z.string().trim().min(1).max(120),
  birthDate: dateStr, sex: z.enum(['F', 'M']).optional(), phone: z.string().trim().max(30).optional(),
  email: z.string().trim().toLowerCase().email().optional(), identityDocument: z.enum(['CNIB', 'Passeport', 'Autre']),
  invite: z.boolean().default(true),
});

export async function nextIpp(orgId: string) {
  const [r] = await db.select({ n: sql<number>`coalesce(max(substring(${schema.patients.ipp} from 5)::int), 0)::int` }).from(schema.patients)
    .where(and(eq(schema.patients.organizationId, orgId), sql`${schema.patients.ipp} ~ '^IPP-[0-9]+$'`));
  return `IPP-${String(r.n + 1).padStart(6, '0')}`;
}

async function createInvitation(req: Request, patientId: string, email: string) {
  const a = actorOf(req);
  const code = generateInvitationCode();
  await db.transaction(async (tx) => {
    // Une seule invitation active à la fois
    await tx.update(schema.patientInvitations).set({ revokedAt: new Date() })
      .where(and(eq(schema.patientInvitations.patientId, patientId), isNull(schema.patientInvitations.usedAt), isNull(schema.patientInvitations.revokedAt)));
    await tx.insert(schema.patientInvitations).values({ patientId, codeHash: hashSecret(code), email, expiresAt: new Date(Date.now() + 72 * 3600 * 1000), createdBy: a.userId });
    await audit(req, { action: 'patient.invite', resourceType: 'patient', resourceId: patientId, patientId }, tx);
  });
  await sendMail({ to: email, ...mailTemplates.invitation(code) });
  return code;
}

staffRouter.post('/patients', requirePermission('patient.register'), async (req, res) => {
  const body = newPatient.parse(req.body);
  if (body.invite && !body.email) throw badRequest('Une adresse e-mail est nécessaire pour envoyer une invitation.');
  const orgId = org(req);
  const dup = await db.select({ id: schema.patients.id, ipp: schema.patients.ipp }).from(schema.patients).where(and(
    eq(schema.patients.organizationId, orgId), eq(schema.patients.provisional, false), sql`lower(${schema.patients.lastName}) = lower(${body.lastName})`,
    sql`lower(${schema.patients.firstName}) = lower(${body.firstName})`, eq(schema.patients.birthDate, body.birthDate)));
  if (dup.length) throw conflict(`Un dossier existe déjà pour ce patient (${dup[0].ipp}).`, 'duplicate_patient');
  const patient = await db.transaction(async (tx) => {
    const [p] = await tx.insert(schema.patients).values({
      organizationId: orgId, ipp: await nextIpp(orgId), lastName: body.lastName, firstName: body.firstName, birthDate: body.birthDate,
      sex: body.sex, phone: body.phone, email: body.email, identityDocument: body.identityDocument, identityVerifiedAt: new Date(), createdBy: actorOf(req).userId,
    }).returning();
    await audit(req, { action: 'patient.create', resourceType: 'patient', resourceId: p.id, patientId: p.id }, tx);
    return p;
  });
  // Le code est remis en main propre au guichet ET envoyé par e-mail
  const invitationCode = body.invite && body.email ? await createInvitation(req, patient.id, body.email) : null;
  res.status(201).json({ id: patient.id, ipp: patient.ipp, invitationCode });
});

staffRouter.post('/patients/:id/invitations', requirePermission('patient.register'), async (req, res) => {
  const p = await getOrgPatient(req, uuid.parse(req.params.id));
  if (p.userId) throw conflict('Ce patient a déjà activé son compte.');
  const email = z.object({ email: z.string().trim().toLowerCase().email().optional() }).parse(req.body ?? {}).email ?? p.email;
  if (!email) throw badRequest('Adresse e-mail manquante.');
  if (email !== p.email) await db.update(schema.patients).set({ email }).where(eq(schema.patients.id, p.id));
  res.status(201).json({ invitationCode: await createInvitation(req, p.id, email) });
});

staffRouter.get('/patients/:id', requirePermission('patient.search'), async (req, res) => {
  const a = actorOf(req);
  const p = await getOrgPatient(req, uuid.parse(req.params.id));
  const admin = { id: p.id, ipp: p.ipp, lastName: p.lastName, firstName: p.firstName, birthDate: p.birthDate, sex: p.sex, phone: p.phone, email: p.email, hasAccount: !!p.userId };
  if (a.role === 'secretary') {
    const invitations = await db.select({ id: schema.patientInvitations.id, expiresAt: schema.patientInvitations.expiresAt, usedAt: schema.patientInvitations.usedAt, revokedAt: schema.patientInvitations.revokedAt, createdAt: schema.patientInvitations.createdAt })
      .from(schema.patientInvitations).where(eq(schema.patientInvitations.patientId, p.id)).orderBy(desc(schema.patientInvitations.createdAt));
    await audit(req, { action: 'patient.read_admin', resourceType: 'patient', resourceId: p.id, patientId: p.id });
    return res.json({ ...admin, invitations });
  }
  await assertPractitionerAccess(req, p.id);
  const [encounters, documents, labs] = await Promise.all([
    db.select({ id: schema.medicalEncounters.id, encounterAt: schema.medicalEncounters.encounterAt, practitionerName: schema.users.name, conclusion: schema.medicalEncounters.conclusionEnc })
      .from(schema.medicalEncounters).innerJoin(schema.practitioners, eq(schema.practitioners.id, schema.medicalEncounters.practitionerId))
      .innerJoin(schema.users, eq(schema.users.id, schema.practitioners.userId))
      .where(eq(schema.medicalEncounters.patientId, p.id)).orderBy(desc(schema.medicalEncounters.encounterAt)).limit(20),
    db.select({ id: schema.medicalDocuments.id, title: schema.medicalDocuments.title, category: schema.medicalDocuments.category, status: schema.medicalDocuments.status, createdAt: schema.medicalDocuments.createdAt, validatedAt: schema.medicalDocuments.validatedAt, publishedAt: schema.medicalDocuments.publishedAt })
      .from(schema.medicalDocuments).where(and(eq(schema.medicalDocuments.patientId, p.id), ne(schema.medicalDocuments.status, 'archived'))).orderBy(desc(schema.medicalDocuments.createdAt)),
    db.select().from(schema.labResults).where(eq(schema.labResults.patientId, p.id)).orderBy(desc(schema.labResults.collectedAt)),
  ]);
  await audit(req, { action: 'patient.read_medical', resourceType: 'patient', resourceId: p.id, patientId: p.id });
  res.json({
    ...admin,
    encounters: encounters.map((e) => ({ ...e, conclusion: decryptText(e.conclusion) })),
    documents,
    labResults: labs.map((l) => ({ id: l.id, testName: l.testName, value: decryptText(l.valueEnc), unit: l.unit, referenceRange: l.referenceRange, status: l.status, collectedAt: l.collectedAt })),
  });
});

// ─────────────────────────────── Praticiens & disponibilités ─────────────────
staffRouter.get('/practitioners', async (req, res) => {
  res.json(await db.select({ id: schema.practitioners.id, name: schema.users.name, specialty: schema.practitioners.specialty, serviceId: schema.practitioners.serviceId, serviceName: schema.medicalServices.name, canValidate: schema.practitioners.canValidate })
    .from(schema.practitioners).innerJoin(schema.users, eq(schema.users.id, schema.practitioners.userId))
    .innerJoin(schema.medicalServices, eq(schema.medicalServices.id, schema.practitioners.serviceId))
    .where(and(eq(schema.practitioners.organizationId, org(req)), eq(schema.practitioners.active, true))).orderBy(asc(schema.users.name)));
});

async function assertCanManagePractitioner(req: Request, practitionerId: string) {
  const a = actorOf(req);
  await getPractitioner(practitionerId, a.organizationId);
  if (a.role === 'practitioner' && a.practitionerId !== practitionerId) throw forbidden('Vous ne pouvez gérer que vos propres disponibilités.');
}

staffRouter.get('/practitioners/:id/availabilities', requirePermission('availability.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  await assertCanManagePractitioner(req, id);
  res.json(await db.select().from(schema.practitionerAvailabilities).where(eq(schema.practitionerAvailabilities.practitionerId, id)).orderBy(asc(schema.practitionerAvailabilities.weekday), asc(schema.practitionerAvailabilities.startTime)));
});

staffRouter.put('/practitioners/:id/availabilities', requirePermission('availability.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  await assertCanManagePractitioner(req, id);
  const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
  const items = z.array(z.object({ weekday: z.number().int().min(1).max(7), startTime: time, endTime: time }).refine((v) => v.endTime > v.startTime, 'Fin avant début')).max(28).parse(req.body);
  await db.transaction(async (tx) => {
    await tx.delete(schema.practitionerAvailabilities).where(eq(schema.practitionerAvailabilities.practitionerId, id));
    if (items.length) await tx.insert(schema.practitionerAvailabilities).values(items.map((i) => ({ ...i, practitionerId: id })));
    await audit(req, { action: 'availability.update', resourceType: 'practitioner', resourceId: id, metadata: { windows: items.length } }, tx);
  });
  res.json({ ok: true });
});

// ─────────────────────────────── Rendez-vous ──────────────────────────────────
staffRouter.get('/appointments', requirePermission('appointment.manage'), async (req, res) => {
  const a = actorOf(req);
  const q = z.object({ from: dateStr.optional(), to: dateStr.optional(), status: z.string().optional(), practitionerId: uuid.optional() }).parse(req.query);
  const from = q.from ? new Date(`${q.from}T00:00:00Z`) : new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  const to = q.to ? new Date(`${q.to}T23:59:59Z`) : new Date(from.getTime() + 7 * 86400000);
  const statuses = q.status?.split(',').filter(Boolean);
  const practitionerFilter = a.role === 'practitioner' ? eq(schema.appointments.practitionerId, a.practitionerId!) : q.practitionerId ? eq(schema.appointments.practitionerId, q.practitionerId) : undefined;
  const rows = await db.select({
    id: schema.appointments.id, startsAt: schema.appointments.startsAt, endsAt: schema.appointments.endsAt, status: schema.appointments.status,
    reason: schema.appointments.reason, patientId: schema.patients.id, patientName: sql<string>`${schema.patients.firstName} || ' ' || ${schema.patients.lastName}`,
    ipp: schema.patients.ipp, practitionerId: schema.appointments.practitionerId, practitionerName: schema.users.name, serviceName: schema.medicalServices.name,
  }).from(schema.appointments)
    .innerJoin(schema.patients, eq(schema.patients.id, schema.appointments.patientId))
    .innerJoin(schema.practitioners, eq(schema.practitioners.id, schema.appointments.practitionerId))
    .innerJoin(schema.users, eq(schema.users.id, schema.practitioners.userId))
    .innerJoin(schema.medicalServices, eq(schema.medicalServices.id, schema.appointments.serviceId))
    .where(and(eq(schema.appointments.organizationId, a.organizationId!), gte(schema.appointments.startsAt, from), lt(schema.appointments.startsAt, to),
      practitionerFilter, statuses?.length ? inArray(schema.appointments.status, statuses) : undefined))
    .orderBy(asc(schema.appointments.startsAt));
  res.json(rows);
});

staffRouter.post('/appointments', requirePermission('appointment.manage'), async (req, res) => {
  const a = actorOf(req);
  const body = z.object({ patientId: uuid, practitionerId: uuid, startsAt: z.string().datetime(), reason: z.string().trim().max(200).optional() }).parse(req.body);
  await getOrgPatient(req, body.patientId);
  if (a.role === 'practitioner' && body.practitionerId !== a.practitionerId) throw forbidden();
  res.status(201).json(await bookAppointment(req, { ...body, startsAt: new Date(body.startsAt), status: 'confirmed' }));
});

staffRouter.post('/appointments/:id/status', requirePermission('appointment.manage'), async (req, res) => {
  const body = z.object({ status: z.enum(['confirmed', 'cancelled', 'completed', 'no_show']) }).parse(req.body);
  res.json(await setAppointmentStatus(req, uuid.parse(req.params.id), body.status));
});

staffRouter.post('/appointments/:id/reschedule', requirePermission('appointment.manage'), async (req, res) => {
  const body = z.object({ startsAt: z.string().datetime() }).parse(req.body);
  const row = await rescheduleAppointment(req, uuid.parse(req.params.id), new Date(body.startsAt));
  await notifyPatient(row.patientId, 'appointment_confirmed');
  res.status(201).json(row);
});

// ─────────────────────────────── Consultations ────────────────────────────────
staffRouter.post('/patients/:id/encounters', requirePermission('medical.write'), async (req, res) => {
  const a = actorOf(req);
  const patientId = uuid.parse(req.params.id);
  await getOrgPatient(req, patientId);
  await assertPractitionerAccess(req, patientId);
  const body = z.object({
    appointmentId: uuid.optional(),
    vitals: z.object({ bloodPressure: z.string().max(20).optional(), pulse: z.string().max(10).optional(), weightKg: z.string().max(10).optional(), temperature: z.string().max(10).optional() }).optional(),
    notes: z.string().trim().max(10000).optional(), conclusion: z.string().trim().max(5000).optional(),
  }).parse(req.body);
  const enc = await db.transaction(async (tx) => {
    if (body.appointmentId) {
      const [appt] = await tx.select().from(schema.appointments).where(eq(schema.appointments.id, body.appointmentId)).for('update');
      if (!appt || appt.patientId !== patientId || appt.practitionerId !== a.practitionerId) throw notFound('Rendez-vous introuvable');
      if (appt.status !== 'confirmed' && appt.status !== 'completed') throw conflict('Le rendez-vous doit être confirmé.', 'invalid_transition');
      if (appt.status === 'confirmed') await setAppointmentStatus(req, appt.id, 'completed', tx);
    }
    const [row] = await tx.insert(schema.medicalEncounters).values({
      organizationId: a.organizationId!, patientId, practitionerId: a.practitionerId!, appointmentId: body.appointmentId ?? null,
      vitalsEnc: body.vitals ? encryptText(JSON.stringify(body.vitals)) : null, notesEnc: encryptText(body.notes), conclusionEnc: encryptText(body.conclusion),
    }).returning({ id: schema.medicalEncounters.id, encounterAt: schema.medicalEncounters.encounterAt });
    await audit(req, { action: 'encounter.create', resourceType: 'medical_encounter', resourceId: row.id, patientId }, tx);
    return row;
  });
  res.status(201).json(enc);
});

staffRouter.get('/encounters/:id', requirePermission('medical.read'), async (req, res) => {
  const [e] = await db.select().from(schema.medicalEncounters).where(and(eq(schema.medicalEncounters.id, uuid.parse(req.params.id)), eq(schema.medicalEncounters.organizationId, org(req))));
  if (!e) throw notFound();
  await assertPractitionerAccess(req, e.patientId);
  await audit(req, { action: 'encounter.read', resourceType: 'medical_encounter', resourceId: e.id, patientId: e.patientId });
  res.json({ id: e.id, patientId: e.patientId, encounterAt: e.encounterAt, vitals: e.vitalsEnc ? JSON.parse(decryptText(e.vitalsEnc)!) : null, notes: decryptText(e.notesEnc), conclusion: decryptText(e.conclusionEnc) });
});

// ─────────────────────────────── Documents ────────────────────────────────────
const docMeta = z.object({
  category: z.enum(['report', 'lab_result', 'imaging', 'other']),
  title: z.string().trim().min(3).max(200),
  encounterId: uuid.optional(),
});

staffRouter.post('/patients/:id/documents', requirePermission('medical.write'), upload.single('file'), async (req, res) => {
  const patientId = uuid.parse(req.params.id);
  await getOrgPatient(req, patientId);
  const meta = docMeta.parse(req.body);
  const doc = await createDocument(req, { patientId, ...meta, file: req.file });
  res.status(201).json({ id: doc.id, status: doc.status, title: doc.title });
});

staffRouter.get('/documents/pending', requirePermission('document.validate'), async (req, res) => {
  const a = actorOf(req);
  if (!a.canValidate) return res.json([]);
  res.json(await db.select({ id: schema.medicalDocuments.id, title: schema.medicalDocuments.title, category: schema.medicalDocuments.category, createdAt: schema.medicalDocuments.createdAt, patientId: schema.patients.id, patientName: sql<string>`${schema.patients.firstName} || ' ' || ${schema.patients.lastName}` })
    .from(schema.medicalDocuments).innerJoin(schema.patients, eq(schema.patients.id, schema.medicalDocuments.patientId))
    .innerJoin(schema.patientAccessGrants, and(eq(schema.patientAccessGrants.patientId, schema.patients.id), eq(schema.patientAccessGrants.practitionerId, a.practitionerId!), isNull(schema.patientAccessGrants.revokedAt)))
    .where(and(eq(schema.medicalDocuments.organizationId, a.organizationId!), eq(schema.medicalDocuments.status, 'pending_validation'))));
});

for (const action of ['submit', 'validate', 'publish', 'archive'] as const) {
  staffRouter.post(`/documents/:id/${action}`, requirePermission(action === 'validate' ? 'document.validate' : 'medical.write'), async (req, res) => {
    const d = await transitionDocument(req, uuid.parse(req.params.id), action);
    res.json({ id: d.id, status: d.status });
  });
}

staffRouter.post('/documents/:id/link', requirePermission('medical.read'), async (req, res) => {
  res.json(await requestStaffLink(req, uuid.parse(req.params.id)));
});

// ─────────────────────────────── Résultats d'analyses ─────────────────────────
staffRouter.post('/patients/:id/lab-results', requirePermission('medical.write'), async (req, res) => {
  const a = actorOf(req);
  const patientId = uuid.parse(req.params.id);
  await getOrgPatient(req, patientId);
  await assertPractitionerAccess(req, patientId);
  const body = z.object({ testName: z.string().trim().min(2).max(120), value: z.string().trim().min(1).max(500), unit: z.string().trim().max(30).optional(), referenceRange: z.string().trim().max(60).optional() }).parse(req.body);
  const [r] = await db.insert(schema.labResults).values({ organizationId: a.organizationId!, patientId, testName: body.testName, valueEnc: encryptText(body.value)!, unit: body.unit, referenceRange: body.referenceRange, enteredBy: a.userId }).returning({ id: schema.labResults.id, status: schema.labResults.status });
  await audit(req, { action: 'lab_result.create', resourceType: 'lab_result', resourceId: r.id, patientId });
  res.status(201).json(r);
});

staffRouter.post('/lab-results/:id/:action', requirePermission('medical.write'), async (req, res) => {
  const a = actorOf(req);
  const action = z.enum(['validate', 'publish']).parse(req.params.action);
  const [r] = await db.select().from(schema.labResults).where(and(eq(schema.labResults.id, uuid.parse(req.params.id)), eq(schema.labResults.organizationId, a.organizationId!)));
  if (!r) throw notFound();
  await assertPractitionerAccess(req, r.patientId);
  if (action === 'validate') {
    if (!a.canValidate) throw forbidden('Vous n’êtes pas habilité à valider des résultats.');
    if (r.status !== 'pending_validation') throw conflict('Résultat déjà validé.', 'invalid_transition');
    await db.update(schema.labResults).set({ status: 'validated', validatedBy: a.userId, validatedAt: new Date() }).where(eq(schema.labResults.id, r.id));
  } else {
    if (r.status !== 'validated') throw conflict('Un résultat non validé ne peut pas être publié.', 'not_validated');
    await db.update(schema.labResults).set({ status: 'published', publishedAt: new Date() }).where(eq(schema.labResults.id, r.id));
    await notifyPatient(r.patientId, 'result_available');
  }
  await audit(req, { action: `lab_result.${action}`, resourceType: 'lab_result', resourceId: r.id, patientId: r.patientId });
  res.json({ id: r.id, status: action === 'validate' ? 'validated' : 'published' });
});

// ─────────────────────────────── Ordonnances ──────────────────────────────────
staffRouter.post('/patients/:id/prescriptions', requirePermission('medical.write'), upload.single('file'), async (req, res) => {
  const a = actorOf(req);
  const patientId = uuid.parse(req.params.id);
  await getOrgPatient(req, patientId);
  const body = z.object({ title: z.string().trim().min(3).max(200).default('Ordonnance'), validUntil: dateStr.optional(), encounterId: uuid.optional() }).parse(req.body);
  const doc = await createDocument(req, { patientId, category: 'prescription', title: body.title, encounterId: body.encounterId, file: req.file });
  const [p] = await db.insert(schema.prescriptions).values({ organizationId: a.organizationId!, patientId, practitionerId: a.practitionerId!, encounterId: body.encounterId ?? null, documentId: doc.id, validUntil: body.validUntil ?? null }).returning();
  await audit(req, { action: 'prescription.create', resourceType: 'prescription', resourceId: p.id, patientId });
  // L'ordonnance suit le circuit du document (validation puis publication = transmission au patient)
  res.status(201).json({ id: p.id, documentId: doc.id, status: doc.status });
});

// ─────────────────────────────── Messagerie ───────────────────────────────────
staffRouter.get('/conversations', requirePermission('message.staff'), requireFeature('messaging'), async (req, res) => {
  const a = actorOf(req);
  const scope = a.role === 'practitioner' ? eq(schema.conversations.practitionerId, a.practitionerId!) : isNull(schema.conversations.practitionerId);
  res.json(await db.select({ id: schema.conversations.id, subject: schema.conversations.subject, updatedAt: schema.conversations.updatedAt, patientName: sql<string>`${schema.patients.firstName} || ' ' || ${schema.patients.lastName}`, patientId: schema.patients.id })
    .from(schema.conversations).innerJoin(schema.patients, eq(schema.patients.id, schema.conversations.patientId))
    .where(and(eq(schema.conversations.organizationId, a.organizationId!), scope)).orderBy(desc(schema.conversations.updatedAt)).limit(100));
});

async function staffConversation(req: Request, id: string) {
  const a = actorOf(req);
  const [c] = await db.select().from(schema.conversations).where(and(eq(schema.conversations.id, id), eq(schema.conversations.organizationId, a.organizationId!)));
  if (!c) throw notFound();
  if (a.role === 'practitioner' && c.practitionerId !== a.practitionerId) throw notFound();
  if (a.role === 'secretary' && c.practitionerId !== null) throw notFound();
  return c;
}

staffRouter.get('/conversations/:id', requirePermission('message.staff'), requireFeature('messaging'), async (req, res) => {
  const c = await staffConversation(req, uuid.parse(req.params.id));
  const me = actorOf(req).userId;
  const msgs = await db.select({ id: schema.messages.id, body: schema.messages.bodyEnc, senderUserId: schema.messages.senderUserId, senderName: schema.users.name, createdAt: schema.messages.createdAt })
    .from(schema.messages).innerJoin(schema.users, eq(schema.users.id, schema.messages.senderUserId)).where(eq(schema.messages.conversationId, c.id)).orderBy(asc(schema.messages.createdAt));
  await db.update(schema.messages).set({ readAt: new Date() }).where(and(eq(schema.messages.conversationId, c.id), isNull(schema.messages.readAt), ne(schema.messages.senderUserId, me)));
  await audit(req, { action: 'conversation.read', resourceType: 'conversation', resourceId: c.id, patientId: c.patientId });
  res.json({ ...c, messages: msgs.map((m) => ({ ...m, body: decryptText(m.body), mine: m.senderUserId === me })) });
});

staffRouter.post('/conversations/:id/messages', requirePermission('message.staff'), requireFeature('messaging'), async (req, res) => {
  const c = await staffConversation(req, uuid.parse(req.params.id));
  const body = z.object({ body: z.string().trim().min(1).max(4000) }).parse(req.body);
  const [m] = await db.insert(schema.messages).values({ conversationId: c.id, senderUserId: actorOf(req).userId, bodyEnc: encryptText(body.body)! }).returning({ id: schema.messages.id, createdAt: schema.messages.createdAt });
  await db.update(schema.conversations).set({ updatedAt: new Date() }).where(eq(schema.conversations.id, c.id));
  await audit(req, { action: 'message.send', resourceType: 'conversation', resourceId: c.id, patientId: c.patientId });
  await notifyPatient(c.patientId, 'new_message');
  res.status(201).json(m);
});

// ─────────────────────────────── Pré-admissions ───────────────────────────────
staffRouter.get('/admissions', requirePermission('admission.review'), async (req, res) => {
  res.json(await db.select({ id: schema.admissionRequests.id, plannedDate: schema.admissionRequests.plannedDate, status: schema.admissionRequests.status, insurer: schema.admissionRequests.insurer, emergencyContactName: schema.admissionRequests.emergencyContactName, emergencyContactPhone: schema.admissionRequests.emergencyContactPhone, serviceName: schema.medicalServices.name, patientName: sql<string>`${schema.patients.firstName} || ' ' || ${schema.patients.lastName}`, ipp: schema.patients.ipp, createdAt: schema.admissionRequests.createdAt })
    .from(schema.admissionRequests).innerJoin(schema.patients, eq(schema.patients.id, schema.admissionRequests.patientId))
    .innerJoin(schema.medicalServices, eq(schema.medicalServices.id, schema.admissionRequests.serviceId))
    .where(eq(schema.admissionRequests.organizationId, org(req))).orderBy(desc(schema.admissionRequests.createdAt)).limit(100));
});

staffRouter.post('/admissions/:id/review', requirePermission('admission.review'), async (req, res) => {
  const body = z.object({ status: z.enum(['needs_info', 'accepted', 'rejected']), note: z.string().trim().max(500).optional() }).parse(req.body);
  const [r] = await db.update(schema.admissionRequests).set({ status: body.status, reviewNote: body.note ?? null, reviewedBy: actorOf(req).userId, reviewedAt: new Date() })
    .where(and(eq(schema.admissionRequests.id, uuid.parse(req.params.id)), eq(schema.admissionRequests.organizationId, org(req)))).returning();
  if (!r) throw notFound();
  await audit(req, { action: `admission.${body.status}`, resourceType: 'admission_request', resourceId: r.id, patientId: r.patientId });
  await notifyPatient(r.patientId, 'admission_updated');
  res.json(r);
});

// ─────────────────────────────── Factures ─────────────────────────────────────
staffRouter.get('/invoices', requirePermission('invoice.manage'), async (req, res) => {
  const patientId = uuid.optional().parse(req.query.patientId);
  res.json(await db.select({ id: schema.invoices.id, number: schema.invoices.number, label: schema.invoices.label, amountXof: schema.invoices.amountXof, status: schema.invoices.status, issuedAt: schema.invoices.issuedAt, patientName: sql<string>`${schema.patients.firstName} || ' ' || ${schema.patients.lastName}` })
    .from(schema.invoices).innerJoin(schema.patients, eq(schema.patients.id, schema.invoices.patientId))
    .where(and(eq(schema.invoices.organizationId, org(req)), patientId ? eq(schema.invoices.patientId, patientId) : undefined)).orderBy(desc(schema.invoices.issuedAt)).limit(100));
});

staffRouter.post('/invoices', requirePermission('invoice.manage'), async (req, res) => {
  const body = z.object({ patientId: uuid, label: z.string().trim().min(2).max(120), amountXof: z.number().int().positive().max(100_000_000) }).parse(req.body);
  await getOrgPatient(req, body.patientId);
  const orgId = org(req);
  const inv = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'invoice:' + orgId}))`);
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.invoices).where(eq(schema.invoices.organizationId, orgId));
    const number = `F-${new Date().getUTCFullYear()}-${String(n + 1).padStart(5, '0')}`;
    const [row] = await tx.insert(schema.invoices).values({ organizationId: orgId, patientId: body.patientId, number, label: body.label, amountXof: body.amountXof, createdBy: actorOf(req).userId }).returning();
    await audit(req, { action: 'invoice.create', resourceType: 'invoice', resourceId: row.id, patientId: body.patientId, metadata: { amount: body.amountXof } }, tx);
    return row;
  });
  await notifyPatient(body.patientId, 'invoice_issued');
  res.status(201).json(inv);
});

staffRouter.post('/invoices/:id/payments', requirePermission('invoice.manage'), async (req, res) => {
  const body = z.object({ amountXof: z.number().int().positive(), method: z.enum(['cash', 'mobile_money', 'card', 'other']), reference: z.string().trim().max(80).optional() }).parse(req.body);
  const result = await db.transaction(async (tx) => {
    const [inv] = await tx.select().from(schema.invoices).where(and(eq(schema.invoices.id, uuid.parse(req.params.id)), eq(schema.invoices.organizationId, org(req)))).for('update');
    if (!inv) throw notFound();
    if (inv.status !== 'issued') throw conflict('Cette facture n’est plus payable.', 'invalid_transition');
    const [{ paid }] = await tx.select({ paid: sql<number>`coalesce(sum(${schema.payments.amountXof}),0)::int` }).from(schema.payments).where(eq(schema.payments.invoiceId, inv.id));
    if (paid + body.amountXof > inv.amountXof) throw badRequest('Le montant dépasse le reste à payer.');
    await tx.insert(schema.payments).values({ invoiceId: inv.id, amountXof: body.amountXof, method: body.method, reference: body.reference, receivedBy: actorOf(req).userId });
    const fullyPaid = paid + body.amountXof === inv.amountXof;
    if (fullyPaid) await tx.update(schema.invoices).set({ status: 'paid' }).where(eq(schema.invoices.id, inv.id));
    await audit(req, { action: 'invoice.payment', resourceType: 'invoice', resourceId: inv.id, patientId: inv.patientId, metadata: { amount: body.amountXof, method: body.method } }, tx);
    return { status: fullyPaid ? 'paid' : 'issued', remainingXof: inv.amountXof - paid - body.amountXof };
  });
  res.status(201).json(result);
});

// ─────────────────────────────── Demandes de rendez-vous en ligne (sans compte) ─
const fmtWhen = (d: Date) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Africa/Ouagadougou' }).format(d);

staffRouter.get('/appointment-requests', requirePermission('patient.register'), async (req, res) => {
  const status = z.enum(['submitted', 'awaiting_verification', 'linked', 'rejected', 'expired']).default('submitted').parse(req.query.status);
  const orgId = org(req);
  const rows = await db.select({
    id: schema.appointmentRequests.id, status: schema.appointmentRequests.status, createdAt: schema.appointmentRequests.createdAt,
    lastName: schema.appointmentRequests.lastName, firstName: schema.appointmentRequests.firstName, birthDate: schema.appointmentRequests.birthDate,
    phone: schema.appointmentRequests.phone, email: schema.appointmentRequests.email, verifiedByEmail: sql<boolean>`${schema.appointmentRequests.email} IS NOT NULL`,
    appointmentId: schema.appointments.id, startsAt: schema.appointments.startsAt, appointmentStatus: schema.appointments.status,
    practitionerName: schema.users.name, serviceName: schema.medicalServices.name,
  }).from(schema.appointmentRequests)
    .innerJoin(schema.appointments, eq(schema.appointments.id, schema.appointmentRequests.appointmentId))
    .innerJoin(schema.practitioners, eq(schema.practitioners.id, schema.appointments.practitionerId))
    .innerJoin(schema.users, eq(schema.users.id, schema.practitioners.userId))
    .innerJoin(schema.medicalServices, eq(schema.medicalServices.id, schema.appointments.serviceId))
    .where(and(eq(schema.appointmentRequests.organizationId, orgId), eq(schema.appointmentRequests.status, status)))
    .orderBy(asc(schema.appointments.startsAt)).limit(100);
  // Dossiers existants plausibles : même date de naissance ET (même nom OU même téléphone)
  const out = [];
  for (const r of rows) {
    const candidates = await db.select({ id: schema.patients.id, ipp: schema.patients.ipp, lastName: schema.patients.lastName, firstName: schema.patients.firstName, birthDate: schema.patients.birthDate, phone: schema.patients.phone })
      .from(schema.patients).where(and(eq(schema.patients.organizationId, orgId), eq(schema.patients.provisional, false), eq(schema.patients.birthDate, r.birthDate),
        or(sql`lower(${schema.patients.lastName}) = lower(${r.lastName})`, eq(schema.patients.phone, r.phone)))).limit(5);
    out.push({ ...r, candidates });
  }
  res.json(out);
});

async function loadRequest(req: Request, id: string) {
  const [r] = await db.select().from(schema.appointmentRequests).where(and(eq(schema.appointmentRequests.id, id), eq(schema.appointmentRequests.organizationId, org(req))));
  if (!r) throw notFound();
  if (r.status !== 'submitted') throw conflict('Cette demande a déjà été traitée.', 'invalid_transition');
  return r;
}

async function confirmAfterLink(req: Request, r: typeof schema.appointmentRequests.$inferSelect, patientId: string, confirm: boolean) {
  if (!confirm) return;
  await setAppointmentStatus(req, r.appointmentId, 'confirmed');
  const [p] = await db.select({ userId: schema.patients.userId }).from(schema.patients).where(eq(schema.patients.id, patientId));
  if (!p?.userId && r.email) {
    const [a] = await db.select({ startsAt: schema.appointments.startsAt }).from(schema.appointments).where(eq(schema.appointments.id, r.appointmentId));
    await sendMail({ to: r.email, subject: 'Rendez-vous confirmé — Hôpital Saint Camille', text: `Votre rendez-vous du ${fmtWhen(a.startsAt)} est confirmé.\nMerci de vous présenter 15 minutes à l’avance à l’accueil avec une pièce d’identité.\nPour annuler : 25 36 15 64.` });
  }
}

staffRouter.post('/appointment-requests/:id/link', requirePermission('patient.register'), async (req, res) => {
  const body = z.object({ patientId: uuid, confirm: z.boolean().default(true) }).parse(req.body);
  const r = await loadRequest(req, uuid.parse(req.params.id));
  const target = await getOrgPatient(req, body.patientId);
  if (target.provisional) throw badRequest('Choisissez un dossier validé.');
  await db.transaction(async (tx) => {
    const [appt] = await tx.update(schema.appointments).set({ patientId: target.id, updatedBy: actorOf(req).userId, updatedAt: new Date() })
      .where(eq(schema.appointments.id, r.appointmentId)).returning();
    await ensureGrant(tx, target.organizationId, target.id, appt.practitionerId, actorOf(req).userId);
    await tx.update(schema.appointmentRequests).set({ status: 'linked', linkedPatientId: target.id, provisionalPatientId: null, handledBy: actorOf(req).userId, handledAt: new Date() })
      .where(eq(schema.appointmentRequests.id, r.id));
    if (r.provisionalPatientId) await tx.delete(schema.patients).where(and(eq(schema.patients.id, r.provisionalPatientId), eq(schema.patients.provisional, true)));
    await audit(req, { action: 'public_booking.link', resourceType: 'appointment_request', resourceId: r.id, patientId: target.id }, tx);
  });
  await confirmAfterLink(req, r, target.id, body.confirm);
  res.json({ status: 'linked', patientId: target.id, ipp: target.ipp });
});

staffRouter.post('/appointment-requests/:id/create-patient', requirePermission('patient.register'), async (req, res) => {
  const body = z.object({ confirm: z.boolean().default(true), invite: z.boolean().default(false) }).parse(req.body ?? {});
  const r = await loadRequest(req, uuid.parse(req.params.id));
  if (!r.provisionalPatientId) throw conflict('Dossier provisoire introuvable.');
  const orgId = org(req);
  const ipp = await nextIpp(orgId);
  const patientId = r.provisionalPatientId;
  await db.transaction(async (tx) => {
    // Identité à vérifier à l'accueil (pièce d'identité) : identity_verified_at reste vide
    await tx.update(schema.patients).set({ provisional: false, ipp, createdBy: actorOf(req).userId }).where(eq(schema.patients.id, patientId));
    const [appt] = await tx.select().from(schema.appointments).where(eq(schema.appointments.id, r.appointmentId));
    await ensureGrant(tx, orgId, patientId, appt.practitionerId, actorOf(req).userId);
    await tx.update(schema.appointmentRequests).set({ status: 'linked', linkedPatientId: patientId, handledBy: actorOf(req).userId, handledAt: new Date() }).where(eq(schema.appointmentRequests.id, r.id));
    await audit(req, { action: 'public_booking.create_patient', resourceType: 'appointment_request', resourceId: r.id, patientId }, tx);
  });
  await confirmAfterLink(req, r, patientId, body.confirm);
  const invitationCode = body.invite && r.email ? await createInvitation(req, patientId, r.email) : null;
  res.json({ status: 'linked', patientId, ipp, invitationCode });
});

staffRouter.post('/appointment-requests/:id/reject', requirePermission('patient.register'), async (req, res) => {
  const r = await loadRequest(req, uuid.parse(req.params.id));
  await db.transaction(async (tx) => {
    await tx.update(schema.appointments).set({ status: 'cancelled', updatedBy: actorOf(req).userId, updatedAt: new Date() }).where(eq(schema.appointments.id, r.appointmentId));
    await tx.update(schema.appointmentRequests).set({ status: 'rejected', handledBy: actorOf(req).userId, handledAt: new Date() }).where(eq(schema.appointmentRequests.id, r.id));
    await audit(req, { action: 'public_booking.reject', resourceType: 'appointment_request', resourceId: r.id }, tx);
  });
  if (r.email) await sendMail({ to: r.email, subject: 'Votre demande de rendez-vous — Hôpital Saint Camille', text: 'Votre demande de rendez-vous n’a pas pu être retenue sur ce créneau. Merci de contacter le secrétariat au (+226) 25 36 15 64 pour convenir d’un autre horaire.' });
  res.json({ status: 'rejected' });
});

// ─────────────────────────────── Historique & tableau de bord ─────────────────
staffRouter.get('/history', async (req, res) => {
  res.json(await db.select({ id: schema.auditLogs.id, action: schema.auditLogs.action, resourceType: schema.auditLogs.resourceType, patientId: schema.auditLogs.patientId, createdAt: schema.auditLogs.createdAt, outcome: schema.auditLogs.outcome })
    .from(schema.auditLogs).where(eq(schema.auditLogs.actorUserId, actorOf(req).userId)).orderBy(desc(schema.auditLogs.createdAt)).limit(100));
});

staffRouter.get('/dashboard', async (req, res) => {
  const a = actorOf(req);
  const dayStart = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  const dayEnd = new Date(dayStart.getTime() + 86400000);
  const apptScope = a.role === 'practitioner' ? eq(schema.appointments.practitionerId, a.practitionerId!) : eq(schema.appointments.organizationId, a.organizationId!);
  const [[today], [pending], [toValidate], [admissions]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(schema.appointments).where(and(apptScope, gte(schema.appointments.startsAt, dayStart), lt(schema.appointments.startsAt, dayEnd), inArray(schema.appointments.status, ['pending', 'confirmed']))),
    db.select({ n: sql<number>`count(*)::int` }).from(schema.appointments).where(and(apptScope, eq(schema.appointments.status, 'pending'), gte(schema.appointments.startsAt, new Date()))),
    a.role === 'practitioner' && a.canValidate
      ? db.select({ n: sql<number>`count(*)::int` }).from(schema.medicalDocuments).where(and(eq(schema.medicalDocuments.organizationId, a.organizationId!), eq(schema.medicalDocuments.status, 'pending_validation')))
      : Promise.resolve([{ n: 0 }]),
    a.role === 'secretary'
      ? db.select({ n: sql<number>`count(*)::int` }).from(schema.admissionRequests).where(and(eq(schema.admissionRequests.organizationId, a.organizationId!), eq(schema.admissionRequests.status, 'submitted')))
      : Promise.resolve([{ n: 0 }]),
  ]);
  const [onlineRequests] = a.role === 'secretary'
    ? await db.select({ n: sql<number>`count(*)::int` }).from(schema.appointmentRequests).where(and(eq(schema.appointmentRequests.organizationId, a.organizationId!), eq(schema.appointmentRequests.status, 'submitted')))
    : [{ n: 0 }];
  res.json({ role: a.role, name: a.name, canValidate: a.canValidate, practitionerId: a.practitionerId, todayAppointments: today.n, pendingAppointments: pending.n, documentsToValidate: toValidate.n, admissionsToReview: admissions.n, onlineRequests: onlineRequests.n });
});

// Notifications du personnel
staffRouter.get('/notifications', async (req, res) => {
  res.json(await db.select().from(schema.notifications).where(eq(schema.notifications.userId, actorOf(req).userId)).orderBy(desc(schema.notifications.createdAt)).limit(50));
});

export { notifyUser };
