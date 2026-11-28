// Administration technique. Aucun accès au contenu médical : seules des métadonnées sont exposées.
import { Router } from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db, pool, schema } from '../db/client.js';
import { actorOf, PERMISSIONS, requireAuth, requirePermission } from '../lib/access.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { FEATURES } from '../lib/features.js';
import { hashPassword } from '../auth.js';
import { sendMail } from '../lib/mailer.js';
import { config } from '../config.js';

export const adminRouter = Router();
adminRouter.use(requireAuth);

const uuid = z.string().uuid();
const org = (req: Parameters<typeof actorOf>[0]) => actorOf(req).organizationId!;

// ── Utilisateurs du personnel
adminRouter.get('/users', requirePermission('admin.users'), async (req, res) => {
  const rows = await db.select({
    id: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.users.role, active: schema.users.active,
    twoFactorEnabled: schema.users.twoFactorEnabled, createdAt: schema.users.createdAt,
    lastSessionAt: sql<Date | null>`(SELECT max(s.created_at) FROM sessions s WHERE s.user_id = ${schema.users.id})`,
    serviceName: schema.medicalServices.name, canValidate: schema.practitioners.canValidate, practitionerId: schema.practitioners.id,
  }).from(schema.users)
    .leftJoin(schema.practitioners, eq(schema.practitioners.userId, schema.users.id))
    .leftJoin(schema.medicalServices, eq(schema.medicalServices.id, schema.practitioners.serviceId))
    .where(and(eq(schema.users.organizationId, org(req)), sql`${schema.users.role} <> 'patient'`)).orderBy(asc(schema.users.name));
  res.json(rows);
});

const staffInput = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(['practitioner', 'secretary', 'admin']),
  practitioner: z.object({ serviceId: uuid, specialty: z.string().trim().min(2).max(80), canValidate: z.boolean().default(false), title: z.string().max(10).default('Dr') }).optional(),
});

adminRouter.post('/users', requirePermission('admin.users'), async (req, res) => {
  const body = staffInput.parse(req.body);
  if (body.role === 'practitioner' && !body.practitioner) throw badRequest('Profil professionnel requis.');
  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, body.email));
  if (exists) throw conflict('Adresse e-mail déjà utilisée.');
  // Mot de passe initial aléatoire jamais communiqué : l'utilisateur définit le sien via le lien de réinitialisation.
  const hash = await hashPassword(crypto.randomBytes(24).toString('base64url'));
  const user = await db.transaction(async (tx) => {
    const [u] = await tx.insert(schema.users).values({ name: body.name, email: body.email, emailVerified: true, role: body.role, organizationId: org(req), twoFactorEnabled: true }).returning();
    await tx.insert(schema.accounts).values({ userId: u.id, accountId: u.id, providerId: 'credential', password: hash });
    if (body.role === 'practitioner') {
      const [svc] = await tx.select().from(schema.medicalServices).where(and(eq(schema.medicalServices.id, body.practitioner!.serviceId), eq(schema.medicalServices.organizationId, org(req))));
      if (!svc) throw notFound('Service introuvable');
      await tx.insert(schema.practitioners).values({ organizationId: org(req), userId: u.id, serviceId: svc.id, specialty: body.practitioner!.specialty, canValidate: body.practitioner!.canValidate, title: body.practitioner!.title });
    }
    await audit(req, { action: 'user.create', resourceType: 'user', resourceId: u.id, metadata: { role: body.role } }, tx);
    return u;
  });
  await sendMail({ to: body.email, subject: 'Votre accès au portail HOSCO', text: `Un compte a été créé pour vous. Définissez votre mot de passe via « Mot de passe oublié » sur ${config.APP_URL}/connexion.` });
  res.status(201).json({ id: user.id });
});

adminRouter.patch('/users/:id', requirePermission('admin.users'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const body = z.object({ active: z.boolean().optional(), canValidate: z.boolean().optional() }).strict().parse(req.body);
  if (id === actorOf(req).userId && body.active === false) throw badRequest('Vous ne pouvez pas désactiver votre propre compte.');
  const [u] = await db.select().from(schema.users).where(and(eq(schema.users.id, id), eq(schema.users.organizationId, org(req))));
  if (!u || u.role === 'patient') throw notFound();
  await db.transaction(async (tx) => {
    if (body.active !== undefined) {
      await tx.update(schema.users).set({ active: body.active, updatedAt: new Date() }).where(eq(schema.users.id, id));
      if (!body.active) await tx.delete(schema.sessions).where(eq(schema.sessions.userId, id));
    }
    if (body.canValidate !== undefined) await tx.update(schema.practitioners).set({ canValidate: body.canValidate }).where(eq(schema.practitioners.userId, id));
    await audit(req, { action: 'user.update', resourceType: 'user', resourceId: id, metadata: Object.fromEntries(Object.entries(body).map(([k, v]) => [k, v as boolean])) }, tx);
  });
  res.json({ ok: true });
});

adminRouter.post('/users/:id/revoke-sessions', requirePermission('admin.users'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const [u] = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.id, id), eq(schema.users.organizationId, org(req))));
  if (!u) throw notFound();
  const r = await db.delete(schema.sessions).where(eq(schema.sessions.userId, id)).returning({ id: schema.sessions.id });
  await audit(req, { action: 'user.revoke_sessions', resourceType: 'user', resourceId: id, metadata: { revoked: r.length } });
  res.json({ revoked: r.length });
});

// ── Services médicaux
adminRouter.get('/services', requirePermission('admin.config'), async (req, res) => {
  res.json(await db.select().from(schema.medicalServices).where(eq(schema.medicalServices.organizationId, org(req))).orderBy(asc(schema.medicalServices.name)));
});
adminRouter.post('/services', requirePermission('admin.config'), async (req, res) => {
  const body = z.object({ name: z.string().trim().min(2).max(80), bookable: z.boolean().default(true) }).parse(req.body);
  const slug = body.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const [s] = await db.insert(schema.medicalServices).values({ organizationId: org(req), name: body.name, slug, bookable: body.bookable }).returning();
  await audit(req, { action: 'service.create', resourceType: 'medical_service', resourceId: s.id });
  res.status(201).json(s);
});
adminRouter.patch('/services/:id', requirePermission('admin.config'), async (req, res) => {
  const body = z.object({ active: z.boolean().optional(), bookable: z.boolean().optional(), name: z.string().trim().min(2).max(80).optional() }).strict().parse(req.body);
  const [s] = await db.update(schema.medicalServices).set(body).where(and(eq(schema.medicalServices.id, uuid.parse(req.params.id)), eq(schema.medicalServices.organizationId, org(req)))).returning();
  if (!s) throw notFound();
  await audit(req, { action: 'service.update', resourceType: 'medical_service', resourceId: s.id });
  res.json(s);
});

// ── Rôles et permissions (lecture de la matrice appliquée côté serveur)
adminRouter.get('/permissions', requirePermission('admin.config'), (_req, res) => res.json(PERMISSIONS));

// ── Journal d'audit (métadonnées ; identifiants patients pseudonymisés pour ce rôle)
adminRouter.get('/audit', requirePermission('admin.audit'), async (req, res) => {
  const q = z.object({ action: z.string().max(60).optional(), outcome: z.enum(['success', 'denied', 'error']).optional(), limit: z.coerce.number().int().min(1).max(500).default(100), before: z.coerce.number().int().optional() }).parse(req.query);
  const rows = await db.select({
    id: schema.auditLogs.id, createdAt: schema.auditLogs.createdAt, action: schema.auditLogs.action, resourceType: schema.auditLogs.resourceType,
    resourceId: schema.auditLogs.resourceId, outcome: schema.auditLogs.outcome, actorRole: schema.auditLogs.actorRole, actorName: schema.users.name,
    patientId: schema.auditLogs.patientId, ipAddress: schema.auditLogs.ipAddress,
  }).from(schema.auditLogs).leftJoin(schema.users, eq(schema.users.id, schema.auditLogs.actorUserId))
    .where(and(
      sql`(${schema.auditLogs.organizationId} = ${org(req)} OR ${schema.auditLogs.organizationId} IS NULL)`,
      q.action ? sql`${schema.auditLogs.action} LIKE ${q.action.replace(/[%_]/g, '') + '%'}` : undefined,
      q.outcome ? eq(schema.auditLogs.outcome, q.outcome) : undefined,
      q.before ? sql`${schema.auditLogs.id} < ${q.before}` : undefined,
    )).orderBy(desc(schema.auditLogs.id)).limit(q.limit);
  const pseudo = (id: string | null) => (id ? 'patient#' + crypto.createHmac('sha256', config.AUTH_SECRET).update(id).digest('hex').slice(0, 8) : null);
  res.json(rows.map((r) => ({ ...r, patientRef: pseudo(r.patientId), patientId: undefined })));
});

// ── Feature flags
adminRouter.get('/feature-flags', requirePermission('admin.config'), async (_req, res) => {
  res.json(await db.select().from(schema.featureFlags).orderBy(asc(schema.featureFlags.key)));
});
adminRouter.patch('/feature-flags/:key', requirePermission('admin.config'), async (req, res) => {
  const key = z.enum(Object.keys(FEATURES) as [keyof typeof FEATURES]).parse(req.params.key);
  const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
  const [f] = await db.select().from(schema.featureFlags).where(eq(schema.featureFlags.key, key));
  if (!f) throw notFound();
  if (f.locked && enabled) throw conflict('Fonctionnalité verrouillée : prérequis techniques, contractuels ou réglementaires non satisfaits.', 'feature_locked');
  await db.update(schema.featureFlags).set({ enabled, updatedAt: new Date() }).where(eq(schema.featureFlags.key, key));
  await audit(req, { action: 'feature_flag.update', resourceType: 'feature_flag', resourceId: key, metadata: { enabled } });
  res.json({ key, enabled });
});

// ── Paramètres (dont politique de conservation des données)
const SETTINGS = z.object({
  'retention.audit_logs_days': z.number().int().min(365).max(3650),
  'retention.notifications_days': z.number().int().min(30).max(3650),
  'retention.expired_sessions_days': z.number().int().min(1).max(90),
}).partial();
adminRouter.get('/settings', requirePermission('admin.config'), async (_req, res) => {
  const rows = await db.select().from(schema.settings);
  res.json(Object.fromEntries(rows.map((r) => [r.key, r.value])));
});
adminRouter.put('/settings', requirePermission('admin.config'), async (req, res) => {
  const body = SETTINGS.strict().parse(req.body);
  for (const [key, value] of Object.entries(body)) {
    await db.insert(schema.settings).values({ key, value, updatedBy: actorOf(req).userId }).onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedBy: actorOf(req).userId, updatedAt: new Date() } });
  }
  await audit(req, { action: 'settings.update', resourceType: 'settings', metadata: { keys: Object.keys(body).join(',') } });
  res.json({ ok: true });
});

// ── Incidents & supervision
adminRouter.get('/incidents', requirePermission('admin.config'), async (req, res) => {
  res.json(await db.select().from(schema.incidents).where(eq(schema.incidents.organizationId, org(req))).orderBy(desc(schema.incidents.createdAt)).limit(100));
});
adminRouter.post('/incidents', requirePermission('admin.config'), async (req, res) => {
  const body = z.object({ title: z.string().trim().min(3).max(200), severity: z.enum(['low', 'medium', 'high', 'critical']) }).parse(req.body);
  const [i] = await db.insert(schema.incidents).values({ ...body, organizationId: org(req), createdBy: actorOf(req).userId }).returning();
  await audit(req, { action: 'incident.create', resourceType: 'incident', resourceId: i.id, metadata: { severity: body.severity } });
  res.status(201).json(i);
});
adminRouter.patch('/incidents/:id', requirePermission('admin.config'), async (req, res) => {
  const { status } = z.object({ status: z.enum(['open', 'investigating', 'resolved']) }).parse(req.body);
  const [i] = await db.update(schema.incidents).set({ status, resolvedAt: status === 'resolved' ? new Date() : null })
    .where(and(eq(schema.incidents.id, uuid.parse(req.params.id)), eq(schema.incidents.organizationId, org(req)))).returning();
  if (!i) throw notFound();
  await audit(req, { action: 'incident.update', resourceType: 'incident', resourceId: i.id, metadata: { status } });
  res.json(i);
});

adminRouter.get('/health', requirePermission('admin.config'), async (_req, res) => {
  const t0 = Date.now();
  await pool.query('SELECT 1');
  const [{ migrations }] = (await pool.query('SELECT count(*)::int AS migrations FROM schema_migrations')).rows;
  const [{ denied }] = (await pool.query(`SELECT count(*)::int AS denied FROM audit_logs WHERE outcome = 'denied' AND created_at > now() - interval '24 hours'`)).rows;
  res.json({ database: { ok: true, latencyMs: Date.now() - t0, migrations }, storage: config.STORAGE_DRIVER, mail: config.MAIL_DRIVER, deniedAccessLast24h: denied, uptimeSeconds: Math.round(process.uptime()) });
});
