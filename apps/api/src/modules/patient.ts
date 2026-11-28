// Espace patient — toutes les requêtes sont filtrées par l'identifiant du patient de la session,
// jamais par un identifiant fourni par le client.
import { Router } from 'express';
import { z } from 'zod';
import { and, asc, desc, eq, gte, inArray, isNull, ne, or } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { actorOf, requireAuth, requirePermission } from '../lib/access.js';
import { notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { decryptText, encryptText } from '../lib/crypto.js';
import { requireFeature } from '../lib/features.js';
import { notifyUser } from '../lib/notify.js';
import { ACTIVE, bookAppointment, rescheduleAppointment, setAppointmentStatus } from './booking.js';
import { requestPatientLink } from './documents.js';

export const patientRouter = Router();
patientRouter.use(requireAuth, requirePermission('self.read'));

const pid = (req: Parameters<typeof actorOf>[0]) => actorOf(req).patientId!;
const uuid = z.string().uuid();

const appointmentView = {
  id: schema.appointments.id, startsAt: schema.appointments.startsAt, endsAt: schema.appointments.endsAt,
  status: schema.appointments.status, reason: schema.appointments.reason,
  serviceName: schema.medicalServices.name, practitionerName: schema.users.name, practitionerId: schema.appointments.practitionerId,
};

async function listAppointments(patientId: string, upcomingOnly = false) {
  return db.select(appointmentView).from(schema.appointments)
    .innerJoin(schema.medicalServices, eq(schema.medicalServices.id, schema.appointments.serviceId))
    .innerJoin(schema.practitioners, eq(schema.practitioners.id, schema.appointments.practitionerId))
    .innerJoin(schema.users, eq(schema.users.id, schema.practitioners.userId))
    .where(and(eq(schema.appointments.patientId, patientId),
      upcomingOnly ? and(gte(schema.appointments.startsAt, new Date()), inArray(schema.appointments.status, [...ACTIVE])) : undefined))
    .orderBy(upcomingOnly ? asc(schema.appointments.startsAt) : desc(schema.appointments.startsAt));
}

const docView = {
  id: schema.medicalDocuments.id, title: schema.medicalDocuments.title, category: schema.medicalDocuments.category,
  mimeType: schema.medicalDocuments.mimeType, sizeBytes: schema.medicalDocuments.sizeBytes, publishedAt: schema.medicalDocuments.publishedAt,
};
const publishedDocs = (patientId: string, category?: string) =>
  db.select(docView).from(schema.medicalDocuments).where(and(
    eq(schema.medicalDocuments.patientId, patientId), eq(schema.medicalDocuments.status, 'published'),
    category ? eq(schema.medicalDocuments.category, category) : undefined,
  )).orderBy(desc(schema.medicalDocuments.publishedAt));

patientRouter.get('/', async (req, res) => {
  const a = actorOf(req);
  const [p] = await db.select().from(schema.patients).where(eq(schema.patients.id, a.patientId!));
  res.json({ role: a.role, name: a.name, email: a.email, patient: { id: p.id, ipp: p.ipp, firstName: p.firstName, lastName: p.lastName, birthDate: p.birthDate, phone: p.phone } });
});

patientRouter.get('/dashboard', async (req, res) => {
  const id = pid(req);
  const [upcoming, docs, results, prescriptions, invoices, notifs, unread] = await Promise.all([
    listAppointments(id, true),
    publishedDocs(id).limit(5),
    db.select({ id: schema.labResults.id }).from(schema.labResults).where(and(eq(schema.labResults.patientId, id), eq(schema.labResults.status, 'published'))),
    db.select({ id: schema.prescriptions.id }).from(schema.prescriptions)
      .innerJoin(schema.medicalDocuments, eq(schema.medicalDocuments.id, schema.prescriptions.documentId))
      .where(and(eq(schema.prescriptions.patientId, id), eq(schema.prescriptions.status, 'active'), eq(schema.medicalDocuments.status, 'published'))),
    db.select({ amount: schema.invoices.amountXof, status: schema.invoices.status }).from(schema.invoices).where(eq(schema.invoices.patientId, id)),
    db.select().from(schema.notifications).where(eq(schema.notifications.userId, actorOf(req).userId)).orderBy(desc(schema.notifications.createdAt)).limit(5),
    db.select({ id: schema.messages.id }).from(schema.messages)
      .innerJoin(schema.conversations, eq(schema.conversations.id, schema.messages.conversationId))
      .where(and(eq(schema.conversations.patientId, id), isNull(schema.messages.readAt), ne(schema.messages.senderUserId, actorOf(req).userId))),
  ]);
  res.json({
    nextAppointment: upcoming[0] ?? null,
    recentDocuments: docs,
    counts: {
      results: results.length,
      activePrescriptions: prescriptions.length,
      amountDueXof: invoices.filter((i) => i.status === 'issued').reduce((s, i) => s + i.amount, 0),
      unreadMessages: unread.length,
      unreadNotifications: notifs.filter((n) => !n.readAt).length,
    },
    notifications: notifs,
  });
});

// ── Rendez-vous
patientRouter.get('/appointments', async (req, res) => res.json(await listAppointments(pid(req))));

patientRouter.post('/appointments', requireFeature('online_booking'), async (req, res) => {
  const body = z.object({ practitionerId: uuid, startsAt: z.string().datetime(), reason: z.string().trim().max(200).optional() }).parse(req.body);
  const appt = await bookAppointment(req, { patientId: pid(req), practitionerId: body.practitionerId, startsAt: new Date(body.startsAt), reason: body.reason, status: 'pending' });
  res.status(201).json(appt);
});

patientRouter.post('/appointments/:id/cancel', async (req, res) => {
  res.json(await setAppointmentStatus(req, uuid.parse(req.params.id), 'cancelled'));
});

patientRouter.post('/appointments/:id/reschedule', requireFeature('online_booking'), async (req, res) => {
  const body = z.object({ startsAt: z.string().datetime() }).parse(req.body);
  res.status(201).json(await rescheduleAppointment(req, uuid.parse(req.params.id), new Date(body.startsAt)));
});

// ── Documents, résultats, ordonnances (publiés uniquement)
patientRouter.get('/documents', async (req, res) => {
  const category = z.enum(['report', 'lab_result', 'imaging', 'prescription', 'other']).optional().parse(req.query.category);
  res.json(await publishedDocs(pid(req), category));
});

patientRouter.post('/documents/:id/link', async (req, res) => {
  res.json(await requestPatientLink(req, uuid.parse(req.params.id)));
});

patientRouter.get('/results', async (req, res) => {
  const rows = await db.select().from(schema.labResults)
    .where(and(eq(schema.labResults.patientId, pid(req)), eq(schema.labResults.status, 'published')))
    .orderBy(desc(schema.labResults.publishedAt));
  await audit(req, { action: 'lab_result.list', resourceType: 'lab_result', patientId: pid(req), metadata: { count: rows.length } });
  res.json(rows.map((r) => ({
    id: r.id, testName: r.testName, value: decryptText(r.valueEnc), unit: r.unit, referenceRange: r.referenceRange,
    collectedAt: r.collectedAt, publishedAt: r.publishedAt, documentId: r.documentId,
  })));
});

patientRouter.get('/prescriptions', async (req, res) => {
  const rows = await db.select({
    id: schema.prescriptions.id, issuedAt: schema.prescriptions.issuedAt, validUntil: schema.prescriptions.validUntil,
    status: schema.prescriptions.status, documentId: schema.prescriptions.documentId, practitionerName: schema.users.name,
  }).from(schema.prescriptions)
    .innerJoin(schema.medicalDocuments, eq(schema.medicalDocuments.id, schema.prescriptions.documentId))
    .innerJoin(schema.practitioners, eq(schema.practitioners.id, schema.prescriptions.practitionerId))
    .innerJoin(schema.users, eq(schema.users.id, schema.practitioners.userId))
    .where(and(eq(schema.prescriptions.patientId, pid(req)), eq(schema.medicalDocuments.status, 'published')))
    .orderBy(desc(schema.prescriptions.issuedAt));
  res.json(rows);
});

// ── Factures
patientRouter.get('/invoices', async (req, res) => {
  const rows = await db.select().from(schema.invoices).where(eq(schema.invoices.patientId, pid(req))).orderBy(desc(schema.invoices.issuedAt));
  res.json(rows.map(({ createdBy: _c, organizationId: _o, ...r }) => r));
});

// ── Notifications
patientRouter.get('/notifications', async (req, res) => {
  res.json(await db.select().from(schema.notifications).where(eq(schema.notifications.userId, actorOf(req).userId)).orderBy(desc(schema.notifications.createdAt)).limit(100));
});
patientRouter.post('/notifications/read-all', async (req, res) => {
  await db.update(schema.notifications).set({ readAt: new Date() }).where(and(eq(schema.notifications.userId, actorOf(req).userId), isNull(schema.notifications.readAt)));
  res.json({ ok: true });
});
patientRouter.post('/notifications/:id/read', async (req, res) => {
  const r = await db.update(schema.notifications).set({ readAt: new Date() })
    .where(and(eq(schema.notifications.id, uuid.parse(req.params.id)), eq(schema.notifications.userId, actorOf(req).userId))).returning({ id: schema.notifications.id });
  if (!r.length) throw notFound();
  res.json({ ok: true });
});

// ── Messagerie sécurisée (non destinée aux urgences)
patientRouter.get('/conversations', requireFeature('messaging'), async (req, res) => {
  const rows = await db.select({
    id: schema.conversations.id, subject: schema.conversations.subject, updatedAt: schema.conversations.updatedAt,
    practitionerId: schema.conversations.practitionerId, closedAt: schema.conversations.closedAt,
  }).from(schema.conversations).where(eq(schema.conversations.patientId, pid(req))).orderBy(desc(schema.conversations.updatedAt));
  res.json(rows);
});

async function patientConversation(req: Parameters<typeof actorOf>[0], id: string) {
  const [c] = await db.select().from(schema.conversations).where(and(eq(schema.conversations.id, id), eq(schema.conversations.patientId, pid(req))));
  if (!c) throw notFound();
  return c;
}

patientRouter.get('/conversations/:id', requireFeature('messaging'), async (req, res) => {
  const c = await patientConversation(req, uuid.parse(req.params.id));
  const msgs = await db.select({ id: schema.messages.id, body: schema.messages.bodyEnc, senderUserId: schema.messages.senderUserId, senderName: schema.users.name, createdAt: schema.messages.createdAt })
    .from(schema.messages).innerJoin(schema.users, eq(schema.users.id, schema.messages.senderUserId))
    .where(eq(schema.messages.conversationId, c.id)).orderBy(asc(schema.messages.createdAt));
  const me = actorOf(req).userId;
  await db.update(schema.messages).set({ readAt: new Date() }).where(and(eq(schema.messages.conversationId, c.id), isNull(schema.messages.readAt), ne(schema.messages.senderUserId, me)));
  res.json({ ...c, messages: msgs.map((m) => ({ ...m, body: decryptText(m.body), mine: m.senderUserId === me })) });
});

const messageBody = z.string().trim().min(1).max(4000);

patientRouter.post('/conversations', requireFeature('messaging'), async (req, res) => {
  const body = z.object({ subject: z.string().trim().min(3).max(120), practitionerId: uuid.nullable().optional(), body: messageBody }).parse(req.body);
  const a = actorOf(req);
  if (body.practitionerId) {
    // On ne peut écrire qu'à un professionnel avec qui l'on a un lien de soin
    const g = await db.select({ id: schema.patientAccessGrants.id }).from(schema.patientAccessGrants).where(and(
      eq(schema.patientAccessGrants.patientId, a.patientId!), eq(schema.patientAccessGrants.practitionerId, body.practitionerId), isNull(schema.patientAccessGrants.revokedAt)));
    if (!g.length) throw notFound('Professionnel introuvable');
  }
  const conv = await db.transaction(async (tx) => {
    const [c] = await tx.insert(schema.conversations).values({ organizationId: a.organizationId!, patientId: a.patientId!, practitionerId: body.practitionerId ?? null, subject: body.subject }).returning();
    await tx.insert(schema.messages).values({ conversationId: c.id, senderUserId: a.userId, bodyEnc: encryptText(body.body)! });
    await audit(req, { action: 'message.send', resourceType: 'conversation', resourceId: c.id, patientId: a.patientId }, tx);
    return c;
  });
  if (body.practitionerId) {
    const [p] = await db.select({ userId: schema.practitioners.userId }).from(schema.practitioners).where(eq(schema.practitioners.id, body.practitionerId));
    await notifyUser(p?.userId, 'new_message', { email: false, link: '/espace-pro/messages' });
  }
  res.status(201).json(conv);
});

patientRouter.post('/conversations/:id/messages', requireFeature('messaging'), async (req, res) => {
  const c = await patientConversation(req, uuid.parse(req.params.id));
  const body = z.object({ body: messageBody }).parse(req.body);
  const a = actorOf(req);
  const [m] = await db.insert(schema.messages).values({ conversationId: c.id, senderUserId: a.userId, bodyEnc: encryptText(body.body)! }).returning({ id: schema.messages.id, createdAt: schema.messages.createdAt });
  await db.update(schema.conversations).set({ updatedAt: new Date() }).where(eq(schema.conversations.id, c.id));
  await audit(req, { action: 'message.send', resourceType: 'conversation', resourceId: c.id, patientId: a.patientId });
  res.status(201).json(m);
});

// ── Pré-admission
patientRouter.get('/admissions', requireFeature('pre_admission'), async (req, res) => {
  res.json(await db.select({
    id: schema.admissionRequests.id, plannedDate: schema.admissionRequests.plannedDate, status: schema.admissionRequests.status,
    reviewNote: schema.admissionRequests.reviewNote, serviceName: schema.medicalServices.name, createdAt: schema.admissionRequests.createdAt,
  }).from(schema.admissionRequests).innerJoin(schema.medicalServices, eq(schema.medicalServices.id, schema.admissionRequests.serviceId))
    .where(eq(schema.admissionRequests.patientId, pid(req))).orderBy(desc(schema.admissionRequests.createdAt)));
});

patientRouter.post('/admissions', requireFeature('pre_admission'), async (req, res) => {
  const a = actorOf(req);
  const body = z.object({
    serviceId: uuid, plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    emergencyContactName: z.string().trim().max(120).optional(), emergencyContactPhone: z.string().trim().max(30).optional(),
    insurer: z.string().trim().max(120).optional(), consent: z.literal(true),
  }).parse(req.body);
  const [svc] = await db.select().from(schema.medicalServices).where(and(eq(schema.medicalServices.id, body.serviceId), eq(schema.medicalServices.organizationId, a.organizationId!)));
  if (!svc) throw notFound('Service introuvable');
  const row = await db.transaction(async (tx) => {
    const [r] = await tx.insert(schema.admissionRequests).values({
      organizationId: a.organizationId!, patientId: a.patientId!, serviceId: svc.id, plannedDate: body.plannedDate,
      emergencyContactName: body.emergencyContactName, emergencyContactPhone: body.emergencyContactPhone, insurer: body.insurer,
    }).returning();
    await tx.insert(schema.consents).values({ patientId: a.patientId!, type: 'admission', version: '2026-11', ipAddress: req.ip });
    await audit(req, { action: 'admission.submit', resourceType: 'admission_request', resourceId: r.id, patientId: a.patientId }, tx);
    return r;
  });
  res.status(201).json(row);
});

// ── Profil (coordonnées uniquement ; l'identité est gérée par le secrétariat)
patientRouter.get('/profile', async (req, res) => {
  const id = pid(req);
  const [p] = await db.select().from(schema.patients).where(eq(schema.patients.id, id));
  const [prof] = await db.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.patientId, id));
  res.json({ firstName: p.firstName, lastName: p.lastName, birthDate: p.birthDate, ipp: p.ipp, phone: p.phone, email: actorOf(req).email, address: prof?.address ?? null, emergencyContactName: prof?.emergencyContactName ?? null, emergencyContactPhone: prof?.emergencyContactPhone ?? null, insurer: prof?.insurer ?? null });
});

patientRouter.patch('/profile', async (req, res) => {
  const body = z.object({
    phone: z.string().trim().max(30).optional(), address: z.string().trim().max(200).optional(),
    emergencyContactName: z.string().trim().max(120).optional(), emergencyContactPhone: z.string().trim().max(30).optional(),
    insurer: z.string().trim().max(120).optional(),
  }).strict().parse(req.body);
  const id = pid(req);
  await db.transaction(async (tx) => {
    if (body.phone !== undefined) await tx.update(schema.patients).set({ phone: body.phone }).where(eq(schema.patients.id, id));
    const { phone: _p, ...profile } = body;
    await tx.insert(schema.patientProfiles).values({ patientId: id, ...profile, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schema.patientProfiles.patientId, set: { ...profile, updatedAt: new Date() } });
    await audit(req, { action: 'profile.update', resourceType: 'patient', resourceId: id, patientId: id, metadata: { fields: Object.keys(body).join(',') } }, tx);
  });
  res.json({ ok: true });
});

// Professionnels avec qui le patient a un lien de soin (pour la messagerie)
patientRouter.get('/care-team', async (req, res) => {
  const rows = await db.selectDistinct({ id: schema.practitioners.id, name: schema.users.name, specialty: schema.practitioners.specialty })
    .from(schema.patientAccessGrants)
    .innerJoin(schema.practitioners, eq(schema.practitioners.id, schema.patientAccessGrants.practitionerId))
    .innerJoin(schema.users, eq(schema.users.id, schema.practitioners.userId))
    .where(and(eq(schema.patientAccessGrants.patientId, pid(req)), isNull(schema.patientAccessGrants.revokedAt), or(isNull(schema.patientAccessGrants.expiresAt), gte(schema.patientAccessGrants.expiresAt, new Date()))));
  res.json(rows);
});
