// Documents médicaux : téléversement contrôlé, workflow brouillon → validation → publication,
// liens de téléchargement temporaires et signés, journalisation de chaque accès.
import { Router } from 'express';
import type { Request } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { and, eq } from 'drizzle-orm';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import type { Tx } from '../db/client.js';
import { actorOf, assertPractitionerAccess } from '../lib/access.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { storage } from '../lib/storage.js';
import { sha256, signDownloadToken, verifyDownloadToken } from '../lib/crypto.js';
import { notifyPatient } from '../lib/notify.js';
import type { NotificationType } from '../lib/notify.js';

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 10 },
});

const ALLOWED = new Map([['pdf', 'application/pdf'], ['jpg', 'image/jpeg'], ['png', 'image/png']]);

/** Vérifie le contenu réel du fichier (signature binaire), pas seulement l'extension ou l'en-tête HTTP. */
export async function inspectFile(file: Express.Multer.File | undefined) {
  if (!file || !file.buffer?.length) throw badRequest('Fichier manquant');
  const detected = await fileTypeFromBuffer(file.buffer);
  const mime = detected && ALLOWED.get(detected.ext);
  if (!mime) throw badRequest('Type de fichier non autorisé (PDF, JPG ou PNG uniquement).', 'invalid_file_type');
  if (mime === 'application/pdf') {
    const head = file.buffer.subarray(0, 2048).toString('latin1');
    // Refus des PDF actifs (JavaScript embarqué / actions automatiques)
    const full = file.buffer.toString('latin1');
    if (/\/JavaScript|\/JS\s|\/Launch|\/EmbeddedFile/.test(full) || !head.startsWith('%PDF-')) {
      throw badRequest('Ce PDF contient des éléments actifs non autorisés.', 'unsafe_file');
    }
  }
  return { mime, size: file.buffer.length, hash: sha256(file.buffer) };
}

export async function createDocument(req: Request, input: {
  patientId: string; category: string; title: string; encounterId?: string | null; file: Express.Multer.File | undefined;
}, tx?: Tx) {
  const a = actorOf(req);
  await assertPractitionerAccess(req, input.patientId);
  const info = await inspectFile(input.file);
  const storageKey = `${a.organizationId}/${input.patientId}/${crypto.randomUUID()}`;
  await storage.put(storageKey, input.file!.buffer);
  try {
    const [doc] = await (tx ?? db).insert(schema.medicalDocuments).values({
      organizationId: a.organizationId!, patientId: input.patientId, encounterId: input.encounterId ?? null,
      category: input.category, title: input.title, status: 'draft', storageKey,
      mimeType: info.mime, sizeBytes: info.size, sha256: info.hash, createdBy: a.userId,
    }).returning();
    await audit(req, { action: 'document.upload', resourceType: 'medical_document', resourceId: doc.id, patientId: input.patientId, metadata: { category: input.category, size: info.size } }, tx);
    return doc;
  } catch (e) {
    await storage.remove(storageKey).catch(() => {});
    throw e;
  }
}

async function loadStaffDoc(req: Request, id: string) {
  const a = actorOf(req);
  const [doc] = await db.select().from(schema.medicalDocuments)
    .where(and(eq(schema.medicalDocuments.id, id), eq(schema.medicalDocuments.organizationId, a.organizationId!)));
  if (!doc) throw notFound();
  await assertPractitionerAccess(req, doc.patientId);
  return doc;
}

const NOTIF: Record<string, NotificationType> = { lab_result: 'result_available', prescription: 'prescription_available' };

/** Transitions : draft → pending_validation → validated → published. Aucun raccourci possible. */
export async function transitionDocument(req: Request, id: string, action: 'submit' | 'validate' | 'publish' | 'archive') {
  const a = actorOf(req);
  const doc = await loadStaffDoc(req, id);
  const now = new Date();
  let patch: Partial<typeof schema.medicalDocuments.$inferInsert>;
  if (action === 'submit') {
    if (doc.status !== 'draft') throw conflict('Seul un brouillon peut être soumis.', 'invalid_transition');
    patch = { status: 'pending_validation' };
  } else if (action === 'validate') {
    if (!a.canValidate) {
      await audit(req, { action: 'document.validate', resourceType: 'medical_document', resourceId: id, patientId: doc.patientId, outcome: 'denied' });
      throw forbidden('Vous n’êtes pas habilité à valider des documents.');
    }
    if (doc.status !== 'pending_validation') throw conflict('Le document doit être soumis à validation.', 'invalid_transition');
    patch = { status: 'validated', validatedBy: a.userId, validatedAt: now };
  } else if (action === 'publish') {
    if (doc.status !== 'validated' || !doc.validatedBy) throw conflict('Un document non validé ne peut pas être publié.', 'not_validated');
    patch = { status: 'published', publishedAt: now };
  } else {
    patch = { status: 'archived' };
  }
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(schema.medicalDocuments).set(patch)
      .where(and(eq(schema.medicalDocuments.id, id), eq(schema.medicalDocuments.status, doc.status))).returning();
    if (!row) throw conflict('Le document a été modifié entre-temps.', 'stale');
    await audit(req, { action: `document.${action}`, resourceType: 'medical_document', resourceId: id, patientId: doc.patientId }, tx);
    return row;
  });
  if (action === 'publish') await notifyPatient(doc.patientId, NOTIF[doc.category] ?? 'document_available');
  return updated;
}

export function documentLink(docId: string, userId: string) {
  const token = signDownloadToken({ d: docId, u: userId, exp: Date.now() + config.DOWNLOAD_LINK_TTL_SECONDS * 1000 });
  return { url: `/api/files/${token}`, expiresInSeconds: config.DOWNLOAD_LINK_TTL_SECONDS };
}

/** Lien temporaire : le patient n'obtient un lien que pour SES documents publiés. */
export async function requestPatientLink(req: Request, docId: string) {
  const a = actorOf(req);
  const [doc] = await db.select().from(schema.medicalDocuments).where(eq(schema.medicalDocuments.id, docId));
  if (!doc || doc.patientId !== a.patientId || doc.status !== 'published') {
    await audit(req, { action: 'document.link', resourceType: 'medical_document', resourceId: docId, patientId: a.patientId, outcome: 'denied' });
    throw notFound();
  }
  await audit(req, { action: 'document.link', resourceType: 'medical_document', resourceId: docId, patientId: doc.patientId });
  return documentLink(doc.id, a.userId);
}

export async function requestStaffLink(req: Request, docId: string) {
  const doc = await loadStaffDoc(req, docId);
  await audit(req, { action: 'document.link', resourceType: 'medical_document', resourceId: docId, patientId: doc.patientId });
  return documentLink(doc.id, actorOf(req).userId);
}

// ── Téléchargement : jeton signé, expirant, lié à l'utilisateur ET revérifié avec la session courante.
export const filesRouter = Router();
filesRouter.get('/:token', async (req, res) => {
  const payload = verifyDownloadToken(req.params.token);
  const { loadActor } = await import('../lib/access.js');
  const actor = await loadActor(req);
  if (!payload || !actor || actor.userId !== payload.u) {
    req.actor = actor ?? undefined;
    await audit(req, { action: 'document.download', resourceType: 'medical_document', resourceId: payload?.d ?? null, outcome: 'denied' });
    throw notFound('Lien invalide ou expiré');
  }
  req.actor = actor;
  const [doc] = await db.select().from(schema.medicalDocuments).where(eq(schema.medicalDocuments.id, payload.d));
  if (!doc) throw notFound();
  // Double contrôle au moment du téléchargement (droits pouvant avoir changé depuis l'émission du lien)
  if (actor.role === 'patient') {
    if (doc.patientId !== actor.patientId || doc.status !== 'published') throw notFound();
  } else if (actor.role === 'practitioner') {
    if (doc.organizationId !== actor.organizationId) throw notFound();
    await assertPractitionerAccess(req, doc.patientId);
  } else {
    throw notFound();
  }
  const data = await storage.get(doc.storageKey);
  if (sha256(data) !== doc.sha256) throw new Error('Intégrité du fichier compromise');
  await audit(req, { action: 'document.download', resourceType: 'medical_document', resourceId: doc.id, patientId: doc.patientId });
  const ext = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[doc.mimeType] ?? 'bin';
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="document-${doc.id.slice(0, 8)}.${ext}"`);
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(data);
});
