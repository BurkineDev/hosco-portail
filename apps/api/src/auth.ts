import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { twoFactor } from 'better-auth/plugins';
import { APIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import { config, isAllowedOrigin } from './config.js';
import { db, schema } from './db/client.js';
import { sendMail, mailTemplates } from './lib/mailer.js';

const isProd = config.NODE_ENV === 'production';
const signInMax = Number(process.env.AUTH_SIGNIN_MAX ?? 10);
const otpMax = Number(process.env.AUTH_OTP_MAX ?? 10);

export const auth = betterAuth({
  appName: 'HOSCO Portail',
  baseURL: config.API_URL,
  basePath: '/api/auth',
  secret: config.AUTH_SECRET,
  trustedOrigins: (request) => {
    const o = request?.headers.get('origin');
    return o && isAllowedOrigin(o) ? [o] : [new URL(config.APP_URL).origin];
  },
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: {
      user: schema.users,
      session: schema.sessions,
      account: schema.accounts,
      verification: schema.verifications,
      twoFactor: schema.twoFactors,
      rateLimit: schema.rateLimits,
    },
  }),
  advanced: {
    database: { generateId: 'uuid' },
    cookiePrefix: 'hosco',
    useSecureCookies: isProd,
    defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', secure: isProd },
  },
  // Pas d'inscription libre : les comptes sont créés par invitation (patients) ou par l'administration (personnel).
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 30 * 60,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendMail({ to: user.email, ...mailTemplates.resetPassword(url) });
    },
  },
  session: {
    expiresIn: 60 * 60 * 8, // 8 h
    updateAge: 60 * 30,
  },
  user: {
    additionalFields: {
      role: { type: 'string', input: false, required: false, defaultValue: 'patient' },
      organizationId: { type: 'string', input: false, required: false },
      active: { type: 'boolean', input: false, required: false, defaultValue: true },
    },
  },
  rateLimit: {
    enabled: true,
    storage: 'database',
    window: 60,
    max: 120,
    customRules: {
      '/sign-in/email': { window: 15 * 60, max: signInMax },
      '/request-password-reset': { window: 15 * 60, max: 3 },
      '/two-factor/send-otp': { window: 5 * 60, max: otpMax },
      '/two-factor/verify-otp': { window: 5 * 60, max: otpMax + 2 },
    },
  },
  databaseHooks: {
    session: {
      create: {
        // Un compte désactivé ne peut plus ouvrir de session.
        before: async (session) => {
          const [u] = await db.select({ active: schema.users.active }).from(schema.users).where(eq(schema.users.id, session.userId));
          if (!u?.active) throw new APIError('FORBIDDEN', { message: 'Compte désactivé' });
          return { data: session };
        },
      },
    },
  },
  plugins: [
    twoFactor({
      issuer: 'HOSCO',
      otpOptions: {
        period: 5,
        sendOTP: async ({ user, otp }) => {
          await sendMail({ to: user.email, ...mailTemplates.otp(otp) });
        },
      },
    }),
  ],
});

export async function hashPassword(password: string) {
  const ctx = await auth.$context;
  return ctx.password.hash(password);
}

/** Crée un identifiant mot de passe pour un utilisateur existant (activation, création du personnel). */
export async function setCredentialPassword(userId: string, password: string) {
  const ctx = await auth.$context;
  const hash = await ctx.password.hash(password);
  const existing = await db.select({ id: schema.accounts.id }).from(schema.accounts).where(eq(schema.accounts.userId, userId));
  if (existing.length) {
    await db.update(schema.accounts).set({ password: hash, updatedAt: new Date() }).where(eq(schema.accounts.userId, userId));
  } else {
    await db.insert(schema.accounts).values({ userId, accountId: userId, providerId: 'credential', password: hash });
  }
}
