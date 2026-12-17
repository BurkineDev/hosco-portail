// Prise de rendez-vous publique, sans compte.
// Règles : aucune information sur l'existence d'un dossier n'est révélée ; le créneau est bloqué immédiatement
// (contrainte d'exclusion) ; la demande est vérifiée par code e-mail OU rappelée par le secrétariat ;
// le secrétariat rattache ensuite la demande à un dossier avant toute confirmation.
import { Router } from 'express';
import type { Request } from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import { z } from 'zod';
import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { hashSecret } from '../lib/crypto.js';
import { requireFeature } from '../lib/features.js';
import { sendMail } from '../lib/mailer.js';
import { notifyUser } from '../lib/notify.js';
import { assertOnGrid, computeSlots, getPractitioner } from './booking.js';

export const publicBookingRouter = Router();
publicBookingRouter.use(requireFeature('public_booking'));

const readLimiter = rateLimit({ windowMs: 60_000, limit: Number(process.env.PUBLIC_READ_MAX ?? 120), standardHeaders: 'draft-8', legacyHeaders: false });
const writeLimiter = rateLimit({ windowMs: 60 * 60_000, limit: Number(process.env.PUBLIC_BOOKING_MAX ?? 5), standardHeaders: 'draft-8', legacyHeaders: false });
const verifyLimiter = rateLimit({ windowMs: 15 * 60_000, limit: Number(process.env.PUBLIC_VERIFY_MAX ?? 20), standardHeaders: 'draft-8', legacyHeaders: false });

const MAX_DAYS_AHEAD = 60;
const CODE_TTL_MIN = 15;
const MAX_ACTIVE_PER_PHONE = 2;
const uuid = z.string().uuid();

let orgCache: { id: string; name: string } | null = null;
async function publicOrg() {
  if (orgCache) return orgCache;
  const [o] = await db.select({ id: schema.organizations.id, name: schema.organizations.name }).from(schema.organizations).where(eq(schema.organizations.slug, config.PUBLIC_ORG_SLUG));
  if (!o) throw notFound('Établissement introuvable');
  return (orgCache = o);
}

publicBookingRouter.get('/services', readLimiter, async (_req, res) => {
  const org = await publicOrg();
  res.json(await db.select({ id: schema.medicalServices.id, name: schema.medicalServices.name, slug: schema.medicalServices.slug })
    .from(schema.medicalServices).where(and(eq(schema.medicalServices.organizationId, org.id), eq(schema.medicalServices.active, true), eq(schema.medicalServices.bookable, true)))
    .orderBy(asc(schema.medicalServices.name)));
});

publicBookingRouter.get('/practitioners', readLimiter, async (req, res) => {
  const org = await publicOrg();
  const serviceId = uuid.parse(req.query.serviceId);
  res.json(await db.select({ id: schema.practitioners.id, name: schema.users.name, specialty: schema.practitioners.specialty })
    .from(schema.practitioners).innerJoin(schema.users, eq(schema.users.id, schema.practitioners.userId))
    .where(and(eq(schema.practitioners.organizationId, org.id), eq(schema.practitioners.serviceId, serviceId), eq(schema.practitioners.active, true)))
    .orderBy(asc(schema.users.name)));
});

publicBookingRouter.get('/slots', readLimiter, async (req, res) => {
  const org = await publicOrg();
  const q = z.object({ practitionerId: uuid, from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), days: z.coerce.number().int().min(1).max(14).default(7) }).parse(req.query);
  await getPractitioner(q.practitionerId, org.id);
  await expireUnverifiedRequests();
  const from = q.from ? new Date(`${q.from}T00:00:00Z`) : new Date();
  if (from.getTime() > Date.now() + MAX_DAYS_AHEAD * 86400000) return res.json({ practitionerId: q.practitionerId, days: [] });
  // Uniquement des créneaux libres/occupés : aucune donnée patient
  res.json(await computeSlots(q.practitionerId, from, q.days));
});

const phoneSchema = z.string().trim().transform((v) => v.replace(/[\s.-]/g, '')).pipe(z.string().regex(/^\+?\d{8,15}$/, 'Numéro de téléphone invalide'));
const requestSchema = z.object({
  practitionerId: uuid,
  startsAt: z.string().datetime(),
  lastName: z.string().trim().min(1).max(80),
  firstName: z.string().trim().min(1).max(120),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => { const t = Date.parse(`${d}T00:00:00Z`); return t < Date.now() && t > Date.UTC(1900, 0, 1); }, 'Date de naissance invalide'),
  phone: phoneSchema,
  email: z.string().trim().toLowerCase().email().optional().or(z.literal('').transform(() => undefined)),
  consent: z.literal(true),
  website: z.string().max(0).optional(), // piège à robots (champ invisible)
});

const maskEmail = (e: string) => e.replace(/^(.).*(@.*)$/, (_m, a, d) => `${a}***${d}`);
const newCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

publicBookingRouter.post('/appointment-requests', writeLimiter, async (req, res) => {
  const body = requestSchema.parse(req.body);
  const org = await publicOrg();
  const p = await getPractitioner(body.practitionerId, org.id);
  const startsAt = new Date(body.startsAt);
  if (startsAt.getTime() > Date.now() + MAX_DAYS_AHEAD * 86400000) throw badRequest(`Réservation en ligne possible jusqu’à ${MAX_DAYS_AHEAD} jours à l’avance.`);
  await assertOnGrid(p, startsAt);
  await expireUnverifiedRequests();

  // Limite anti-abus par numéro de téléphone
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.appointmentRequests)
    .where(and(eq(schema.appointmentRequests.phone, body.phone), inArray(schema.appointmentRequests.status, ['awaiting_verification', 'submitted'])));
  if (n >= MAX_ACTIVE_PER_PHONE) throw conflict('Vous avez déjà des demandes en cours. Le secrétariat vous recontactera.', 'too_many_requests');

  const code = body.email ? newCode() : null;
  const endsAt = new Date(startsAt.getTime() + p.slotMinutes * 60000);
  const result = await db.transaction(async (tx) => {
    // Dossier provisoire : jamais fusionné automatiquement avec un dossier existant (pas d'usurpation d'identité possible)
    const [prov] = await tx.insert(schema.patients).values({
      organizationId: org.id, ipp: `PROV-${crypto.randomBytes(5).toString('hex').toUpperCase()}`, provisional: true,
      lastName: body.lastName, firstName: body.firstName, birthDate: body.birthDate, phone: body.phone, email: body.email ?? null,
    }).returning({ id: schema.patients.id });
    const [appt] = await tx.insert(schema.appointments).values({
      organizationId: org.id, patientId: prov.id, practitionerId: p.id, serviceId: p.serviceId, startsAt, endsAt, status: 'pending', reason: 'Demande en ligne',
    }).returning({ id: schema.appointments.id });
    const [r] = await tx.insert(schema.appointmentRequests).values({
      organizationId: org.id, appointmentId: appt.id, provisionalPatientId: prov.id,
      lastName: body.lastName, firstName: body.firstName, birthDate: body.birthDate, phone: body.phone, email: body.email ?? null,
      status: code ? 'awaiting_verification' : 'submitted',
      codeHash: code ? hashSecret(code) : null, codeExpiresAt: code ? new Date(Date.now() + CODE_TTL_MIN * 60000) : null,
      ipAddress: req.ip,
    }).returning({ id: schema.appointmentRequests.id, status: schema.appointmentRequests.status });
    await audit(req, { action: 'public_booking.request', resourceType: 'appointment_request', resourceId: r.id, metadata: { verification: code ? 'email' : 'callback' } }, tx);
    return r;
  });

  if (code && body.email) {
    await sendMail({ to: body.email, subject: 'Confirmez votre demande de rendez-vous — HOSCO', text: `Votre code de confirmation est : ${code}\nIl expire dans ${CODE_TTL_MIN} minutes. Sans confirmation, le créneau sera libéré.` });
  } else {
    await notifySecretariat(org.id);
  }
  res.status(201).json({ requestId: result.id, status: result.status, needsVerification: !!code, email: body.email ? maskEmail(body.email) : null });
});

publicBookingRouter.post('/appointment-requests/:id/verify', verifyLimiter, async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { code } = z.object({ code: z.string().trim().regex(/^\d{6}$/) }).parse(req.body);
  const [r] = await db.select().from(schema.appointmentRequests).where(eq(schema.appointmentRequests.id, id));
  const invalid = () => badRequest('Code invalide ou expiré.', 'invalid_code');
  if (!r || r.status !== 'awaiting_verification' || !r.codeHash || !r.codeExpiresAt || r.codeExpiresAt < new Date()) throw invalid();
  if (r.codeAttempts >= 5) throw invalid();
  const ok = crypto.timingSafeEqual(Buffer.from(hashSecret(code)), Buffer.from(r.codeHash));
  if (!ok) {
    await db.update(schema.appointmentRequests).set({ codeAttempts: sql`${schema.appointmentRequests.codeAttempts} + 1` }).where(eq(schema.appointmentRequests.id, id));
    await audit(req, { action: 'public_booking.verify', resourceType: 'appointment_request', resourceId: id, outcome: 'denied' });
    throw invalid();
  }
  await db.update(schema.appointmentRequests).set({ status: 'submitted', codeHash: null }).where(eq(schema.appointmentRequests.id, id));
  await audit(req, { action: 'public_booking.verify', resourceType: 'appointment_request', resourceId: id });
  await notifySecretariat(r.organizationId);
  if (r.email) await sendMail({ to: r.email, subject: 'Demande de rendez-vous enregistrée — HOSCO', text: 'Votre demande de rendez-vous est enregistrée. Le secrétariat de l’Hôpital Saint Camille vous confirmera le rendez-vous rapidement.\nEn cas d’urgence, appelez le 25 36 12 32.' });
  res.json({ status: 'submitted' });
});

async function notifySecretariat(orgId: string) {
  const sec = await db.select({ id: schema.users.id }).from(schema.users)
    .where(and(eq(schema.users.organizationId, orgId), eq(schema.users.role, 'secretary'), eq(schema.users.active, true)));
  for (const s of sec) await notifyUser(s.id, 'appointment_requested', { email: false, link: '/espace-pro/demandes' });
}

/** Libère les créneaux des demandes jamais confirmées par code (appelé par la maintenance). */
export async function expireUnverifiedRequests(req: Request | null = null) {
  const expired = await db.select({ id: schema.appointmentRequests.id, appointmentId: schema.appointmentRequests.appointmentId })
    .from(schema.appointmentRequests)
    .where(and(eq(schema.appointmentRequests.status, 'awaiting_verification'), lt(schema.appointmentRequests.codeExpiresAt, new Date())));
  for (const e of expired) {
    await db.transaction(async (tx) => {
      await tx.update(schema.appointmentRequests).set({ status: 'expired' }).where(eq(schema.appointmentRequests.id, e.id));
      await tx.update(schema.appointments).set({ status: 'cancelled', updatedAt: new Date() }).where(eq(schema.appointments.id, e.appointmentId));
      await audit(req, { action: 'public_booking.expire', resourceType: 'appointment_request', resourceId: e.id }, tx);
    });
  }
  return expired.length;
}
