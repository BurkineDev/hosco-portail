import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { logger } from './logger.js';

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}
export const badRequest = (msg = 'Requête invalide', code = 'bad_request') => new HttpError(400, code, msg);
export const unauthorized = (msg = 'Authentification requise') => new HttpError(401, 'unauthorized', msg);
export const forbidden = (msg = 'Accès refusé') => new HttpError(403, 'forbidden', msg);
// On répond 404 (et non 403) aux ressources d'autres patients pour ne pas révéler leur existence.
export const notFound = (msg = 'Ressource introuvable') => new HttpError(404, 'not_found', msg);
export const conflict = (msg: string, code = 'conflict') => new HttpError(409, code, msg);

const PG_CONFLICT: Record<string, string> = {
  appointments_no_practitioner_overlap: 'Ce créneau vient d’être réservé. Choisissez-en un autre.',
  appointments_no_patient_overlap: 'Vous avez déjà un rendez-vous sur ce créneau.',
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: { code: 'validation_error', message: 'Données invalides', fields: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
    });
    return;
  }
  const pgErr = (err?.cause ?? err) as { code?: string; constraint?: string };
  if (pgErr?.code === '23P01' && pgErr.constraint && PG_CONFLICT[pgErr.constraint]) {
    res.status(409).json({ error: { code: 'slot_unavailable', message: PG_CONFLICT[pgErr.constraint] } });
    return;
  }
  // Interblocage/sérialisation entre réservations simultanées : la transaction est annulée, rien n'est écrit.
  if (pgErr?.code === '40P01' || pgErr?.code === '40001') {
    res.status(409).json({ error: { code: 'slot_unavailable', message: 'Ce créneau vient d’être réservé. Choisissez-en un autre.' } });
    return;
  }
  if (err?.type === 'entity.too.large' || err?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: { code: 'too_large', message: 'Fichier trop volumineux' } });
    return;
  }
  // Ne jamais journaliser le corps de la requête (peut contenir des données médicales)
  logger.error({ err: { message: err?.message, code: pgErr?.code, constraint: pgErr?.constraint }, path: req.path }, 'unhandled_error');
  res.status(500).json({ error: { code: 'internal', message: 'Erreur interne' } });
};
