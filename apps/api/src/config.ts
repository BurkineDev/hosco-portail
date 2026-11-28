import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  APP_URL: z.string().url().default('http://localhost:4200'),
  API_URL: z.string().url().default('http://localhost:3000'),
  // Origines supplémentaires autorisées (ex. frontend de test sur Vercel), séparées par des virgules
  TRUSTED_ORIGINS: z.string().default(''),
  AUTH_SECRET: z.string().min(32, 'AUTH_SECRET doit faire au moins 32 caractères'),
  // Clé AES-256 (32 octets en base64) pour chiffrer les champs et fichiers médicaux au repos
  DATA_ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'DATA_ENCRYPTION_KEY : 32 octets en base64'),
  STORAGE_DRIVER: z.enum(['local', 'r2', 'database']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./storage'),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY: z.string().optional(),
  R2_SECRET_KEY: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  MAIL_DRIVER: z.enum(['outbox', 'resend']).default('outbox'),
  MAIL_FROM: z.string().default('HOSCO Portail <no-reply@saintcamillebf.net>'),
  RESEND_API_KEY: z.string().optional(),
  // Environnement de démonstration : expose la boîte mail de test et les comptes de démo
  // Dossier du build Angular à servir sur la même origine (déploiement en un seul service)
  WEB_DIST: z.string().optional(),
  // Établissement servi par le site public (prise de rendez-vous sans compte)
  PUBLIC_ORG_SLUG: z.string().default('hosco'),
  DEMO_MODE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  MAX_UPLOAD_MB: z.coerce.number().default(20),
  DOWNLOAD_LINK_TTL_SECONDS: z.coerce.number().default(300),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Ne jamais afficher les valeurs : uniquement les clés en erreur
  console.error('Configuration invalide :', parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  process.exit(1);
}
export const config = parsed.data;
const extra = config.TRUSTED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
const exact = [new URL(config.APP_URL).origin, ...extra.filter((o) => !o.includes('*')).map((o) => new URL(o).origin)];
// Motifs limités à un seul segment de sous-domaine (ex. https://hosco-portail-*-burkinedevs-projects.vercel.app)
const patterns = extra.filter((o) => o.includes('*')).map((o) => new RegExp('^' + o.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-z0-9-]+') + '$'));
export const isAllowedOrigin = (origin: string) => exact.includes(origin) || patterns.some((r) => r.test(origin));
export const allowedOrigins = (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => cb(null, !origin || isAllowedOrigin(origin));

if (config.NODE_ENV === 'production' && config.DEMO_MODE && !process.env.ALLOW_DEMO_IN_PRODUCTION) {
  console.error('DEMO_MODE est interdit en production.');
  process.exit(1);
}
if (config.STORAGE_DRIVER === 'r2' && !(config.R2_ACCOUNT_ID && config.R2_ACCESS_KEY && config.R2_SECRET_KEY && config.R2_BUCKET)) {
  console.error('STORAGE_DRIVER=r2 nécessite R2_ACCOUNT_ID, R2_ACCESS_KEY, R2_SECRET_KEY, R2_BUCKET.');
  process.exit(1);
}
