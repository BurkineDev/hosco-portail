import { expect, type Page, type APIRequestContext } from '@playwright/test';

export const PASSWORD = 'Demo-HOSCO-2026';

async function mailbox(request: APIRequestContext) {
  return (await (await request.get('/api/dev/mailbox')).json()) as { to: string; text: string; sentAt: string }[];
}

export async function lastOtp(request: APIRequestContext, email: string, after: number) {
  for (let i = 0; i < 20; i++) {
    const m = (await mailbox(request)).find((x) => x.to === email && /code de vérification/.test(x.text) && Date.parse(x.sentAt) >= after);
    const code = m?.text.match(/est : (\d{6})/)?.[1];
    if (code) return code;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('OTP introuvable');
}

export async function uiLogin(page: Page, email: string, password = PASSWORD) {
  await page.goto('/connexion');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe').fill(password);
  const t = Date.now() - 1000;
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('heading', { name: 'Vérification en deux étapes' })).toBeVisible();
  await page.getByLabel('Code de vérification').fill(await lastOtp(page.request, email, t));
  await page.getByRole('button', { name: 'Valider' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/connexion'));
}

export async function logout(page: Page) {
  await page.getByRole('button', { name: 'Déconnexion' }).click();
  await expect(page).toHaveURL(/connexion/);
}
