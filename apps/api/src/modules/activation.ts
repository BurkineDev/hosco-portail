// Activation du compte patient : code d'invitation + vérification d'identité (date de naissance + IPP)
// → création du compte et rattachement au dossier. Aucune inscription libre.
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { hashSecret } from '../lib/crypto.js';
import { badRequest, conflict } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { hashPassword } from '../auth.js';

export const activationRouter = Router();

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: Number(process.env.ACTIVATION_MAX ?? 10), standardHeaders: 'draft-8', legacyHeaders: false });
const MAX_ATTEMPTS = 5;

const identitySchema = z.object({
  code: z.string().trim().min(6).max(40),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ipp: z.string().trim().min(3).max(40),
});
const GENERIC = 'Les informations ne correspondent pas à une invitation valide.';

async function checkIdentity(input: z.infer<typeof identitySchema>) {
  const [inv] = await db.select().from(schema.patientInvitations).where(and(
    eq(schema.patientInvitations.codeHash, hashSecret(input.code)),
    isNull(schema.patientInvitations.usedAt),
    isNull(schema.patientInvitations.revokedAt),
  ));
  if (!inv || inv.expiresAt < new Date()) return { ok: false as const };
  const [p] = await db.select().from(schema.patients).where(eq(schema.patients.id, inv.patientId));
  const match = p && p.birthDate === input.birthDate && p.ipp.toUpperCase() === input.ipp.toUpperCase() && !p.userId;
  if (!match) {
    // Comptage des échecs sur ce code ; au-delà du seuil, l'invitation est révoquée.
    await db.update(schema.patientInvitations).set({
      attempts: sql`${schema.patientInvitations.attempts} + 1`,
      revokedAt: inv.attempts + 1 >= MAX_ATTEMPTS ? new Date() : null,
    }).where(eq(schema.patientInvitations.id, inv.id));
    return { ok: false as const, patientId: inv.patientId };
  }
  return { ok: true as const, inv, patient: p };
}

const maskEmail = (e: string) => e.replace(/^(.).*(@.*)$/, (_m, a, d) => `${a}***${d}`);

activationRouter.post('/check', limiter, async (req, res) => {
  const input = identitySchema.parse(req.body);
  const r = await checkIdentity(input);
  await audit(req, { action: 'account.activation_check', resourceType: 'patient_invitation', patientId: r.patientId ?? (r.ok ? r.patient.id : null), outcome: r.ok ? 'success' : 'denied' });
  if (!r.ok) throw badRequest(GENERIC, 'invalid_invitation');
  res.json({ ok: true, email: maskEmail(r.inv.email), firstName: r.patient.firstName });
});

const completeSchema = identitySchema.extend({
  password: z.string().min(10, 'Au moins 10 caractères').max(128)
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Le mot de passe doit contenir des lettres et des chiffres'),
  acceptTerms: z.literal(true),
});

activationRouter.post('/complete', limiter, async (req, res) => {
  const input = completeSchema.parse(req.body);
  const r = await checkIdentity(input);
  if (!r.ok) {
    await audit(req, { action: 'account.activate', resourceType: 'patient_invitation', patientId: r.patientId ?? null, outcome: 'denied' });
    throw badRequest(GENERIC, 'invalid_invitation');
  }
  const { inv, patient } = r;
  const email = inv.email.toLowerCase();
  const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
  if (existing) throw conflict('Un compte existe déjà avec cette adresse. Contactez le secrétariat.', 'email_taken');

  const passwordHash = await hashPassword(input.password);
  await db.transaction(async (tx) => {
    // Verrou : un code ne peut être consommé qu'une fois, même en cas de requêtes simultanées.
    const consumed = await tx.update(schema.patientInvitations).set({ usedAt: new Date() })
      .where(and(eq(schema.patientInvitations.id, inv.id), isNull(schema.patientInvitations.usedAt))).returning({ id: schema.patientInvitations.id });
    if (!consumed.length) throw badRequest(GENERIC, 'invalid_invitation');
    const [u] = await tx.insert(schema.users).values({
      name: `${patient.firstName} ${patient.lastName}`, email, emailVerified: true, role: 'patient',
      organizationId: patient.organizationId, twoFactorEnabled: true,
    }).returning({ id: schema.users.id });
    await tx.insert(schema.accounts).values({ userId: u.id, accountId: u.id, providerId: 'credential', password: passwordHash });
    const linked = await tx.update(schema.patients).set({ userId: u.id, identityVerifiedAt: patient.identityVerifiedAt ?? new Date() })
      .where(and(eq(schema.patients.id, patient.id), isNull(schema.patients.userId))).returning({ id: schema.patients.id });
    if (!linked.length) throw conflict('Ce dossier est déjà rattaché à un compte.');
    await tx.insert(schema.consents).values([
      { patientId: patient.id, type: 'portal_terms', version: '2026-11', ipAddress: req.ip },
      { patientId: patient.id, type: 'data_processing', version: '2026-11', ipAddress: req.ip },
    ]);
    await audit(req, { action: 'account.activate', resourceType: 'user', resourceId: u.id, patientId: patient.id }, tx);
  });
  res.status(201).json({ ok: true });
});
