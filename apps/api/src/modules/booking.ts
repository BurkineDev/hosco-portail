// Rendez-vous : calcul des créneaux, réservation transactionnelle (contrainte d'exclusion PostgreSQL),
// confirmation, report, annulation. Fuseau de référence : Africa/Ouagadougou = UTC+0.
import { Router } from 'express';
import type { Request } from 'express';
import { z } from 'zod';
import { and, asc, eq, gte, inArray, isNull, lt } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import type { Tx } from '../db/client.js';
import { actorOf, requireAuth } from '../lib/access.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { notifyPatient, notifyUser } from '../lib/notify.js';

export const ACTIVE = ['pending', 'confirmed'] as const;
const MAX_DAYS_AHEAD = 90;

const toMinutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const isoWeekday = (d: Date) => ((d.getUTCDay() + 6) % 7) + 1;

export async function getPractitioner(practitionerId: string, organizationId?: string | null) {
  const [p] = await db.select().from(schema.practitioners).where(eq(schema.practitioners.id, practitionerId));
  if (!p || !p.active || (organizationId && p.organizationId !== organizationId)) throw notFound('Professionnel introuvable');
  return p;
}

/** Créneaux libres d'un praticien sur une période (jours entiers, UTC). */
export async function computeSlots(practitionerId: string, from: Date, days: number) {
  const p = await getPractitioner(practitionerId);
  const avail = await db.select().from(schema.practitionerAvailabilities).where(eq(schema.practitionerAvailabilities.practitionerId, p.id));
  const start = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const end = new Date(start.getTime() + days * 86400000);
  const taken = await db.select({ s: schema.appointments.startsAt, e: schema.appointments.endsAt }).from(schema.appointments).where(and(
    eq(schema.appointments.practitionerId, p.id), inArray(schema.appointments.status, [...ACTIVE]),
    gte(schema.appointments.endsAt, start), lt(schema.appointments.startsAt, end),
  ));
  const now = Date.now();
  const result: { date: string; slots: { startsAt: string; available: boolean }[] }[] = [];
  for (let d = 0; d < days; d++) {
    const day = new Date(start.getTime() + d * 86400000);
    const windows = avail.filter((a) => a.weekday === isoWeekday(day));
    const slots: { startsAt: string; available: boolean }[] = [];
    for (const w of windows) {
      for (let m = toMinutes(w.startTime); m + p.slotMinutes <= toMinutes(w.endTime); m += p.slotMinutes) {
        const s = new Date(day.getTime() + m * 60000);
        const e = new Date(s.getTime() + p.slotMinutes * 60000);
        if (s.getTime() <= now) continue;
        const busy = taken.some((t) => t.s < e && t.e > s);
        slots.push({ startsAt: s.toISOString(), available: !busy });
      }
    }
    slots.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    if (slots.length) result.push({ date: day.toISOString().slice(0, 10), slots });
  }
  return { practitionerId: p.id, slotMinutes: p.slotMinutes, days: result };
}

/** Le créneau demandé doit tomber exactement sur la grille de disponibilités du praticien. */
export async function assertOnGrid(p: typeof schema.practitioners.$inferSelect, startsAt: Date) {
  if (startsAt.getTime() <= Date.now()) throw badRequest('Ce créneau est passé.');
  if (startsAt.getTime() > Date.now() + MAX_DAYS_AHEAD * 86400000) throw badRequest('Réservation possible jusqu’à 90 jours à l’avance.');
  const avail = await db.select().from(schema.practitionerAvailabilities).where(and(
    eq(schema.practitionerAvailabilities.practitionerId, p.id), eq(schema.practitionerAvailabilities.weekday, isoWeekday(startsAt)),
  ));
  const minute = startsAt.getUTCHours() * 60 + startsAt.getUTCMinutes();
  const ok = startsAt.getUTCSeconds() === 0 && startsAt.getUTCMilliseconds() === 0 && avail.some((w) => {
    const s = toMinutes(w.startTime), e = toMinutes(w.endTime);
    return minute >= s && minute + p.slotMinutes <= e && (minute - s) % p.slotMinutes === 0;
  });
  if (!ok) throw badRequest('Ce créneau ne correspond pas aux disponibilités du professionnel.', 'invalid_slot');
}

/** Ouvre (si besoin) le droit d'accès du praticien au dossier du patient, motivé par le rendez-vous. */
export async function ensureGrant(tx: Tx, organizationId: string, patientId: string, practitionerId: string, grantedBy: string | null) {
  const existing = await tx.select({ id: schema.patientAccessGrants.id }).from(schema.patientAccessGrants).where(and(
    eq(schema.patientAccessGrants.patientId, patientId), eq(schema.patientAccessGrants.practitionerId, practitionerId),
    isNull(schema.patientAccessGrants.revokedAt),
  )).limit(1);
  if (!existing.length) {
    await tx.insert(schema.patientAccessGrants).values({ organizationId, patientId, practitionerId, reason: 'appointment', grantedBy });
  }
}

export async function bookAppointment(req: Request, input: { patientId: string; practitionerId: string; startsAt: Date; reason?: string | null; status: 'pending' | 'confirmed'; rescheduledFromId?: string }) {
  const a = actorOf(req);
  const [patient] = await db.select().from(schema.patients).where(eq(schema.patients.id, input.patientId));
  if (!patient) throw notFound();
  const p = await getPractitioner(input.practitionerId, patient.organizationId);
  await assertOnGrid(p, input.startsAt);
  const endsAt = new Date(input.startsAt.getTime() + p.slotMinutes * 60000);
  // La contrainte d'exclusion garantit l'absence de double réservation, même en concurrence (erreur 23P01 → 409).
  const appt = await db.transaction(async (tx) => {
    const [row] = await tx.insert(schema.appointments).values({
      organizationId: patient.organizationId, patientId: patient.id, practitionerId: p.id, serviceId: p.serviceId,
      startsAt: input.startsAt, endsAt, status: input.status, reason: input.reason ?? null,
      rescheduledFromId: input.rescheduledFromId ?? null, createdBy: a.userId,
    }).returning();
    await ensureGrant(tx, patient.organizationId, patient.id, p.id, a.userId);
    await audit(req, { action: 'appointment.create', resourceType: 'appointment', resourceId: row.id, patientId: patient.id, metadata: { status: input.status } }, tx);
    return row;
  });
  if (input.status === 'pending') await notifyUser(p.userId, 'appointment_requested', { email: false });
  else await notifyPatient(patient.id, 'appointment_confirmed');
  return appt;
}

type Transition = 'confirmed' | 'cancelled' | 'completed' | 'no_show';
const ALLOWED: Record<string, Transition[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['cancelled', 'completed', 'no_show'],
};

/** Changement de statut contrôlé (machine à états). */
export async function setAppointmentStatus(req: Request, appointmentId: string, next: Transition, tx?: Tx) {
  const a = actorOf(req);
  const run = async (t: Tx) => {
    const [appt] = await t.select().from(schema.appointments).where(eq(schema.appointments.id, appointmentId)).for('update');
    if (!appt) throw notFound();
    if (a.role === 'patient' && appt.patientId !== a.patientId) throw notFound();
    if (a.role !== 'patient' && appt.organizationId !== a.organizationId) throw notFound();
    if (a.role === 'practitioner' && appt.practitionerId !== a.practitionerId) throw notFound();
    if (a.role === 'patient' && next !== 'cancelled') throw forbidden();
    if (!(ALLOWED[appt.status] ?? []).includes(next)) throw conflict(`Transition impossible : ${appt.status} → ${next}`, 'invalid_transition');
    if (next === 'confirmed') {
      const [p] = await t.select({ provisional: schema.patients.provisional }).from(schema.patients).where(eq(schema.patients.id, appt.patientId));
      if (p?.provisional) throw conflict('Demande en ligne à rattacher à un dossier par le secrétariat avant confirmation.', 'needs_linking');
    }
    const [row] = await t.update(schema.appointments).set({ status: next, updatedBy: a.userId, updatedAt: new Date() })
      .where(eq(schema.appointments.id, appt.id)).returning();
    await audit(req, { action: `appointment.${next}`, resourceType: 'appointment', resourceId: appt.id, patientId: appt.patientId }, t);
    return row;
  };
  const row = tx ? await run(tx) : await db.transaction(run);
  if (next === 'confirmed') await notifyPatient(row.patientId, 'appointment_confirmed');
  if (next === 'cancelled' && a.role !== 'patient') await notifyPatient(row.patientId, 'appointment_cancelled');
  return row;
}

/** Report : nouveau rendez-vous lié + ancien marqué « reporté », dans une seule transaction. */
export async function rescheduleAppointment(req: Request, appointmentId: string, startsAt: Date) {
  const a = actorOf(req);
  const [old] = await db.select().from(schema.appointments).where(eq(schema.appointments.id, appointmentId));
  if (!old) throw notFound();
  if (a.role === 'patient' && old.patientId !== a.patientId) throw notFound();
  if (a.role !== 'patient' && old.organizationId !== a.organizationId) throw notFound();
  if (!ACTIVE.includes(old.status as (typeof ACTIVE)[number])) throw conflict('Ce rendez-vous ne peut plus être reporté.', 'invalid_transition');
  const p = await getPractitioner(old.practitionerId);
  await assertOnGrid(p, startsAt);
  const endsAt = new Date(startsAt.getTime() + p.slotMinutes * 60000);
  return db.transaction(async (tx) => {
    await tx.update(schema.appointments).set({ status: 'rescheduled', updatedBy: a.userId, updatedAt: new Date() }).where(eq(schema.appointments.id, old.id));
    const [row] = await tx.insert(schema.appointments).values({
      organizationId: old.organizationId, patientId: old.patientId, practitionerId: old.practitionerId, serviceId: old.serviceId,
      startsAt, endsAt, status: a.role === 'patient' ? 'pending' : 'confirmed', reason: old.reason, rescheduledFromId: old.id, createdBy: a.userId,
    }).returning();
    await audit(req, { action: 'appointment.reschedule', resourceType: 'appointment', resourceId: row.id, patientId: old.patientId, metadata: { from: old.id } }, tx);
    return row;
  });
}

// ── Routes de consultation du catalogue (utilisateur connecté)
export const bookingRouter = Router();
bookingRouter.use(requireAuth);

bookingRouter.get('/services', async (req, res) => {
  const orgId = actorOf(req).organizationId;
  if (!orgId) throw forbidden();
  const rows = await db.select({ id: schema.medicalServices.id, name: schema.medicalServices.name, slug: schema.medicalServices.slug })
    .from(schema.medicalServices).where(and(eq(schema.medicalServices.organizationId, orgId), eq(schema.medicalServices.active, true), eq(schema.medicalServices.bookable, true)))
    .orderBy(asc(schema.medicalServices.name));
  res.json(rows);
});

bookingRouter.get('/practitioners', async (req, res) => {
  const orgId = actorOf(req).organizationId;
  const serviceId = z.string().uuid().optional().parse(req.query.serviceId);
  const rows = await db.select({
    id: schema.practitioners.id, title: schema.practitioners.title, specialty: schema.practitioners.specialty,
    serviceId: schema.practitioners.serviceId, name: schema.users.name, slotMinutes: schema.practitioners.slotMinutes,
  }).from(schema.practitioners).innerJoin(schema.users, eq(schema.users.id, schema.practitioners.userId))
    .where(and(eq(schema.practitioners.organizationId, orgId!), eq(schema.practitioners.active, true), serviceId ? eq(schema.practitioners.serviceId, serviceId) : undefined))
    .orderBy(asc(schema.users.name));
  res.json(rows);
});

bookingRouter.get('/slots', async (req, res) => {
  const q = z.object({
    practitionerId: z.string().uuid(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    days: z.coerce.number().int().min(1).max(31).default(7),
  }).parse(req.query);
  const a = actorOf(req);
  await getPractitioner(q.practitionerId, a.organizationId);
  res.json(await computeSlots(q.practitionerId, q.from ? new Date(`${q.from}T00:00:00Z`) : new Date(), q.days));
});
