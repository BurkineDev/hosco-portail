import type { RequestHandler } from 'express';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { HttpError } from './errors.js';

export const FEATURES = {
  online_booking: 'Prise de rendez-vous en ligne',
  public_booking: 'Prise de rendez-vous sans compte (site public)',
  messaging: 'Messagerie sécurisée',
  pre_admission: 'Pré-admission numérique',
  email_notifications: 'Notifications par e-mail (génériques)',
  online_payment: 'Paiement en ligne',
  sms: 'Notifications SMS',
  e_signature: 'Signature électronique',
} as const;
export type FeatureKey = keyof typeof FEATURES;

export async function isEnabled(key: FeatureKey): Promise<boolean> {
  const [f] = await db.select().from(schema.featureFlags).where(eq(schema.featureFlags.key, key));
  return !!f?.enabled && !f.locked;
}

/** Toute fonctionnalité incomplète ou non autorisée reste derrière un feature flag. */
export const requireFeature = (key: FeatureKey): RequestHandler => async (_req, _res, next) => {
  try {
    if (!(await isEnabled(key))) return next(new HttpError(503, 'feature_disabled', 'Fonctionnalité indisponible pour le moment'));
    next();
  } catch (e) { next(e); }
};
