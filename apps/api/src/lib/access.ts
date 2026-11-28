// Contrôle d'accès côté serveur : identité, rôles, permissions et cloisonnement.
import type { Request, RequestHandler } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import { auth } from '../auth.js';
import { db, schema } from '../db/client.js';
import { forbidden, notFound, unauthorized } from './errors.js';
import { audit } from './audit.js';

export type Role = 'patient' | 'practitioner' | 'secretary' | 'admin';

export interface Actor {
  userId: string;
  role: Role;
  organizationId: string | null;
  email: string;
  name: string;
  patientId: string | null;       // rôle patient
  practitionerId: string | null;  // rôle praticien
  canValidate: boolean;
}

declare module 'express-serve-static-core' {
  interface Request { actor?: Actor }
}

/** Matrice des permissions (moindre privilège). L'admin technique n'a aucune permission médicale. */
export const PERMISSIONS = {
  'self.read': ['patient'],
  'appointment.book_self': ['patient'],
  'appointment.manage': ['secretary', 'practitioner'],
  'availability.manage': ['secretary', 'practitioner'],
  'patient.register': ['secretary'],
  'patient.search': ['secretary', 'practitioner'],
  'patient.admin_read': ['secretary'],          // données administratives uniquement
  'medical.read': ['practitioner'],             // + droit d'accès au patient
  'medical.write': ['practitioner'],
  'document.validate': ['practitioner'],        // + can_validate
  'admission.review': ['secretary'],
  'invoice.manage': ['secretary'],
  'message.staff': ['practitioner', 'secretary'],
  'admin.users': ['admin'],
  'admin.config': ['admin'],
  'admin.audit': ['admin'],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export async function loadActor(req: Request): Promise<Actor | null> {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return null;
  const u = session.user as typeof session.user & { role: Role; organizationId: string | null; active: boolean };
  if (u.active === false) return null;
  let patientId: string | null = null, practitionerId: string | null = null, canValidate = false;
  if (u.role === 'patient') {
    const [p] = await db.select({ id: schema.patients.id }).from(schema.patients).where(eq(schema.patients.userId, u.id));
    patientId = p?.id ?? null;
  } else if (u.role === 'practitioner') {
    const [p] = await db.select({ id: schema.practitioners.id, canValidate: schema.practitioners.canValidate, active: schema.practitioners.active })
      .from(schema.practitioners).where(eq(schema.practitioners.userId, u.id));
    if (p?.active) { practitionerId = p.id; canValidate = p.canValidate; }
  }
  return { userId: u.id, role: u.role, organizationId: u.organizationId ?? null, email: u.email, name: u.name, patientId, practitionerId, canValidate };
}

export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const actor = await loadActor(req);
    if (!actor) return next(unauthorized());
    req.actor = actor;
    next();
  } catch (e) { next(e); }
};

export const requirePermission = (perm: Permission): RequestHandler => async (req, _res, next) => {
  const actor = req.actor;
  if (!actor) return next(unauthorized());
  if (!(PERMISSIONS[perm] as readonly Role[]).includes(actor.role)) {
    await audit(req, { action: `permission.${perm}`, resourceType: 'route', resourceId: req.path, outcome: 'denied' });
    return next(forbidden());
  }
  if (actor.role === 'patient' && !actor.patientId) return next(forbidden('Compte non rattaché à un dossier'));
  if (actor.role === 'practitioner' && !actor.practitionerId) return next(forbidden('Profil professionnel inactif'));
  next();
};

export const actorOf = (req: Request): Actor => {
  if (!req.actor) throw unauthorized();
  return req.actor;
};

/**
 * Vérifie qu'un professionnel a un droit d'accès actif à un patient de son établissement.
 * Sinon : 404 (on ne révèle pas l'existence du dossier) + journal d'audit « denied ».
 */
export async function assertPractitionerAccess(req: Request, patientId: string): Promise<void> {
  const a = actorOf(req);
  if (a.role !== 'practitioner' || !a.practitionerId) throw forbidden();
  const now = new Date();
  const rows = await db.select({ id: schema.patientAccessGrants.id }).from(schema.patientAccessGrants).where(and(
    eq(schema.patientAccessGrants.patientId, patientId),
    eq(schema.patientAccessGrants.practitionerId, a.practitionerId),
    eq(schema.patientAccessGrants.organizationId, a.organizationId!),
    isNull(schema.patientAccessGrants.revokedAt),
    or(isNull(schema.patientAccessGrants.expiresAt), gt(schema.patientAccessGrants.expiresAt, now)),
  )).limit(1);
  if (!rows.length) {
    await audit(req, { action: 'patient.access', resourceType: 'patient', resourceId: patientId, patientId, outcome: 'denied' });
    throw notFound();
  }
}

/** Patient de l'établissement de l'acteur (secrétariat / praticien), sinon 404. */
export async function getOrgPatient(req: Request, patientId: string) {
  const a = actorOf(req);
  const [p] = await db.select().from(schema.patients)
    .where(and(eq(schema.patients.id, patientId), eq(schema.patients.organizationId, a.organizationId!)));
  if (!p) throw notFound();
  return p;
}
