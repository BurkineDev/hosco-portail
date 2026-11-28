import crypto from 'node:crypto';
import { config } from '../config.js';

const KEY = Buffer.from(config.DATA_ENCRYPTION_KEY, 'base64');

/** Chiffre une chaîne (AES-256-GCM). Format : v1.<iv>.<tag>.<ciphertext> en base64url. */
export function encryptText(plain: string | null | undefined): string | null {
  if (plain === null || plain === undefined || plain === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}

export function decryptText(enc: string | null | undefined): string | null {
  if (!enc) return null;
  const [v, iv, tag, ct] = enc.split('.');
  if (v !== 'v1') throw new Error('Format de chiffrement inconnu');
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
}

/** Chiffre un fichier binaire : [iv(12)][tag(16)][ciphertext]. */
export function encryptBuffer(buf: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const ct = Buffer.concat([cipher.update(buf), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

export function decryptBuffer(buf: Buffer): Buffer {
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]);
}

export const sha256 = (data: Buffer | string) => crypto.createHash('sha256').update(data).digest('hex');

/** Empreinte HMAC d'un code secret (invitation) — on ne stocke jamais le code en clair. */
export const hashSecret = (value: string) =>
  crypto.createHmac('sha256', config.AUTH_SECRET).update(value.trim().toUpperCase()).digest('hex');

/** Code d'invitation lisible : HOSCO-XXXX-XXXX (alphabet sans caractères ambigus). */
export function generateInvitationCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (n: number) => Array.from(crypto.randomBytes(n), (b) => alphabet[b % alphabet.length]).join('');
  return `HOSCO-${pick(4)}-${pick(4)}`;
}

/** Jeton de téléchargement signé et temporaire (HMAC). */
export function signDownloadToken(payload: { d: string; u: string; exp: number }): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', config.AUTH_SECRET).update(`dl.${body}`).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyDownloadToken(token: string): { d: string; u: string; exp: number } | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', config.AUTH_SECRET).update(`dl.${body}`).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}
