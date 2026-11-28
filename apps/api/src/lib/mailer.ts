// Envoi d'e-mails. Règle : aucun contenu médical — uniquement des invitations à se connecter.
import { config } from '../config.js';
import { logger } from './logger.js';

export interface Mail { to: string; subject: string; text: string }

const outbox: (Mail & { sentAt: string })[] = [];

/** Boîte d'envoi de démonstration (DEMO_MODE uniquement), lisible via /api/dev/mailbox. */
export const devOutbox = () => outbox.slice(-50).reverse();

export async function sendMail(mail: Mail): Promise<void> {
  if (config.MAIL_DRIVER === 'resend' && config.RESEND_API_KEY) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: config.MAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text }),
    });
    if (!res.ok) logger.error({ status: res.status }, 'mail_send_failed');
    return;
  }
  outbox.push({ ...mail, sentAt: new Date().toISOString() });
  if (outbox.length > 200) outbox.shift();
  logger.info({ subject: mail.subject }, 'mail_queued_outbox');
}

export const mailTemplates = {
  invitation: (code: string) => ({
    subject: 'Activez votre espace patient — Hôpital Saint Camille',
    text: `Bonjour,\n\nLe secrétariat de l'Hôpital Saint Camille de Ouagadougou a créé votre espace patient.\n\nCode d'invitation : ${code}\nActivez votre compte sur ${config.APP_URL}/espace-patient/activer — le code expire dans 72 heures.\n\nSi vous n'êtes pas à l'origine de cette démarche, ignorez ce message.`,
  }),
  otp: (otp: string) => ({
    subject: 'Votre code de connexion — HOSCO',
    text: `Votre code de vérification est : ${otp}\nIl expire dans 5 minutes. Ne le communiquez à personne.`,
  }),
  resetPassword: (url: string) => ({
    subject: 'Réinitialisation de votre mot de passe — HOSCO',
    text: `Pour choisir un nouveau mot de passe, ouvrez ce lien (valable 30 minutes) :\n${url}\n\nSi vous n'avez rien demandé, ignorez ce message.`,
  }),
  genericNotification: () => ({
    subject: 'Nouvelle information dans votre espace patient',
    text: `Une nouvelle information est disponible dans votre espace patient.\nConnectez-vous sur ${config.APP_URL}/espace-patient pour la consulter.`,
  }),
};
