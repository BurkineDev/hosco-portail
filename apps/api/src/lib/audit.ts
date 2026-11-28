import type { Request } from 'express';
import { db, schema } from '../db/client.js';
import type { Tx } from '../db/client.js';
import { logger } from './logger.js';

export interface AuditEntry {
  action: string;               // ex. document.download
  resourceType: string;         // ex. medical_document
  resourceId?: string | null;
  patientId?: string | null;
  outcome?: 'success' | 'denied' | 'error';
  metadata?: Record<string, string | number | boolean | null>; // jamais de contenu médical
}

export async function audit(req: Request | null, entry: AuditEntry, tx?: Tx): Promise<void> {
  const actor = req?.actor;
  const row = {
    organizationId: actor?.organizationId ?? null,
    actorUserId: actor?.userId ?? null,
    actorRole: actor?.role ?? null,
    action: entry.action,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId ?? null,
    patientId: entry.patientId ?? null,
    outcome: entry.outcome ?? 'success',
    ipAddress: req?.ip ?? null,
    userAgent: req?.get('user-agent')?.slice(0, 300) ?? null,
    metadata: entry.metadata ?? {},
  };
  try {
    await (tx ?? db).insert(schema.auditLogs).values(row);
  } catch (e) {
    // L'échec d'audit est grave : on le signale sans contenu sensible.
    logger.error({ action: entry.action, err: (e as Error).message }, 'audit_write_failed');
    if (tx) throw e;
  }
}
