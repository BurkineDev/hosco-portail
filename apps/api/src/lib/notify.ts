// Notifications internes + e-mail générique. Jamais de contenu médical dans le titre ou l'e-mail.
import { eq } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import type { Tx } from '../db/client.js';
import { sendMail, mailTemplates } from './mailer.js';
import { isEnabled } from './features.js';

const TITLES = {
  document_available: 'Un nouveau document est disponible',
  result_available: 'Un résultat est disponible',
  prescription_available: 'Une ordonnance est disponible',
  appointment_confirmed: 'Votre rendez-vous a été confirmé',
  appointment_cancelled: 'Un rendez-vous a été annulé',
  appointment_requested: 'Nouvelle demande de rendez-vous',
  new_message: 'Vous avez un nouveau message',
  admission_updated: 'Votre demande de pré-admission a été mise à jour',
  invoice_issued: 'Une nouvelle facture est disponible',
} as const;
export type NotificationType = keyof typeof TITLES;

const LINKS: Record<NotificationType, string> = {
  document_available: '/espace-patient/documents',
  result_available: '/espace-patient/resultats',
  prescription_available: '/espace-patient/ordonnances',
  appointment_confirmed: '/espace-patient/rendez-vous',
  appointment_cancelled: '/espace-patient/rendez-vous',
  appointment_requested: '/espace-pro',
  new_message: '/espace-patient/messages',
  admission_updated: '/espace-patient/pre-admission',
  invoice_issued: '/espace-patient/factures',
};

export async function notifyUser(userId: string | null | undefined, type: NotificationType, opts: { email?: boolean; tx?: Tx; link?: string } = {}) {
  if (!userId) return;
  await (opts.tx ?? db).insert(schema.notifications).values({ userId, type, title: TITLES[type], link: opts.link ?? LINKS[type] });
  if (opts.email !== false && (await isEnabled('email_notifications'))) {
    const [u] = await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId));
    if (u) await sendMail({ to: u.email, ...mailTemplates.genericNotification() });
  }
}

export async function notifyPatient(patientId: string, type: NotificationType, opts: { email?: boolean; tx?: Tx } = {}) {
  const [p] = await (opts.tx ?? db).select({ userId: schema.patients.userId }).from(schema.patients).where(eq(schema.patients.id, patientId));
  await notifyUser(p?.userId, type, opts);
}
