// Scénario E2E obligatoire, piloté dans un vrai navigateur (Chrome) à travers l'interface Angular.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { PASSWORD, logout, uiLogin } from './helpers';

test.describe.configure({ mode: 'serial' });

const stamp = Date.now();
const email = `bintou.${stamp}@demo.hosco.bf`;
const lastName = `Kiemde${String(stamp).slice(-5)}`;
const newPassword = 'Bintou-E2E-2026';
let invitationCode = '';
let ipp = '';

test('le site public reprend la charte et mène à l’espace patient', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Des soins de qualité pour votre santé');
  await expect(page.getByRole('img', { name: 'Hôpital Saint Camille de Ouagadougou' }).first()).toBeVisible();
  // Régression visuelle : la feuille de style globale doit être appliquée (bouton rouge, sans soulignement)
  const btn = page.getByRole('link', { name: 'Prendre rendez-vous', exact: true }).first();
  await expect(btn).toHaveCSS('background-color', 'rgb(217, 0, 0)');
  await expect(btn).toHaveCSS('text-decoration-line', 'none');
  const cspErrors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy/.test(m.text())) cspErrors.push(m.text()); });
  await page.reload();
  expect(cspErrors).toEqual([]);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => v.id)).toEqual([]);
  await page.getByRole('link', { name: 'Espace patient', exact: true }).first().click();
  await expect(page).toHaveURL(/connexion/);
});

test('chaque service a sa page et ouvre la prise de rendez-vous sur ce service', async ({ page }) => {
  await page.goto('/services');
  await page.getByRole('link', { name: /Kinésithérapie/ }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Kinésithérapie' })).toBeVisible();
  await expect(page.getByText('Benjamin NIKIEMA').first()).toBeVisible();
  await page.getByRole('link', { name: 'Prendre un rendez-vous' }).click();
  await expect(page.getByRole('heading', { name: /Avec quel professionnel/ })).toContainText('Kinésithérapie');
});

test('sur smartphone, la connexion n’est pas une impasse et Rendez-vous / Espace patient restent visibles', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto('/connexion');
  const header = page.locator('app-site-header header');
  await expect(header.getByRole('link', { name: 'Rendez-vous' })).toBeVisible();
  await expect(header.getByRole('link', { name: 'Espace patient' })).toBeVisible();
  const box = await header.boundingBox();
  expect(box!.height).toBeLessThan(80); // une seule ligne
  await header.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'NOS SERVICES' }).click();
  await expect(page).toHaveURL(/\/services$/);
  await page.close();
});

test('un visiteur prend rendez-vous sans compte, le secrétariat le confirme', async ({ page }) => {
  const visitorEmail = `visiteur.${stamp}@demo.hosco.bf`;
  await page.goto('/');
  await page.getByRole('link', { name: 'Prendre rendez-vous', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Prendre rendez-vous' })).toBeVisible();
  await page.getByRole('button', { name: 'Médecine générale' }).click();
  await page.getByRole('button', { name: /Dr Paul Zongo/ }).click();
  await page.locator('button.slot:not([disabled])').nth(2).click();
  await page.getByLabel('Nom', { exact: true }).fill(`Visiteur${String(stamp).slice(-4)}`);
  await page.getByLabel('Prénom(s)').fill('Salif');
  await page.getByLabel('Date de naissance').fill('1985-02-14');
  await page.getByLabel('Téléphone').fill('+226 76 11 22 33');
  await page.getByLabel('E-mail (facultatif)').fill(visitorEmail);
  await page.getByLabel(/J’accepte que ces informations/).check();
  const t = Date.now() - 1000;
  await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect(page.getByRole('heading', { name: 'Confirmez votre demande' })).toBeVisible();
  let code = '';
  for (let i = 0; i < 20 && !code; i++) {
    const box = await (await page.request.get('/api/dev/mailbox')).json();
    code = box.find((m: { to: string; text: string; sentAt: string }) => m.to === visitorEmail && Date.parse(m.sentAt) >= t)?.text.match(/est : (\d{6})/)?.[1] ?? '';
    if (!code) await page.waitForTimeout(250);
  }
  await page.getByLabel('Code de confirmation').fill(code);
  await page.getByRole('button', { name: 'Confirmer' }).click();
  await expect(page.getByRole('heading', { name: 'Demande enregistrée' })).toBeVisible();

  await uiLogin(page, 'secretariat@demo.hosco.bf');
  await page.getByRole('link', { name: /Demandes en ligne/ }).first().click();
  const card = page.locator('section.card', { hasText: `Visiteur${String(stamp).slice(-4)}` });
  page.once('dialog', (d) => d.dismiss()); // pas d'invitation
  await card.getByRole('button', { name: 'Nouveau dossier et confirmer' }).click();
  await expect(page.getByRole('status')).toContainText('rendez-vous confirmé');
  await logout(page);
});

test('1. le secrétariat crée le patient et obtient le code d’invitation', async ({ page }) => {
  await uiLogin(page, 'secretariat@demo.hosco.bf');
  await expect(page).toHaveURL(/espace-pro/);
  await page.getByRole('link', { name: 'Patients', exact: true }).click();
  await page.getByLabel('Nom', { exact: true }).fill(lastName);
  await page.getByLabel('Prénom(s)').fill('Bintou');
  await page.getByLabel('Date de naissance').fill('1992-04-08');
  await page.getByLabel('E-mail').fill(email);
  await page.getByRole('button', { name: 'Créer le dossier' }).click();
  const status = page.getByRole('status');
  await expect(status).toContainText('Code à remettre en main propre');
  invitationCode = (await status.locator('strong').nth(1).textContent())!.trim();
  ipp = (await status.locator('strong').first().textContent())!.trim();
  expect(invitationCode).toMatch(/^HOSCO-/);
  await logout(page);
});

test('2. le patient active son compte puis se connecte', async ({ page }) => {
  await page.goto('/espace-patient/activer');
  await page.getByLabel('Code d’invitation').fill(invitationCode);
  await page.getByLabel('Date de naissance').fill('1992-04-08');
  await page.getByLabel('N° de dossier (IPP)').fill(ipp);
  await page.getByRole('button', { name: 'Vérifier mon identité' }).click();
  await expect(page.getByRole('status')).toContainText('Bonjour Bintou');
  await page.getByLabel('Choisissez un mot de passe').fill(newPassword);
  await page.getByLabel('Confirmez le mot de passe').fill(newPassword);
  await page.getByLabel(/J’accepte les conditions/).check();
  await page.getByRole('button', { name: 'Activer mon compte' }).click();
  await expect(page.getByRole('status')).toContainText('Votre compte est activé');
  await uiLogin(page, email, newPassword);
  await expect(page).toHaveURL(/espace-patient$/);
  await expect(page.getByRole('heading', { name: 'Bonjour Bintou' })).toBeVisible();
});

test('3. le patient prend rendez-vous en cardiologie (médecine spécialisée I)', async ({ page }) => {
  await uiLogin(page, email, newPassword);
  await page.getByRole('link', { name: 'Rendez-vous', exact: true }).click();
  await page.getByRole('button', { name: 'Médecine spécialisée I', exact: true }).click();
  await page.getByRole('button', { name: /Dr Issa Kaboré/ }).click();
  await page.locator('button.slot:not([disabled])').nth(4).click();
  await page.getByLabel(/Motif/).fill('Suivi');
  await page.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
  await expect(page.getByRole('status')).toContainText('En attente');
  await expect(page.locator('table')).toContainText('Dr Issa Kaboré');
  await logout(page);
});

test('4. le professionnel confirme, consulte et publie un document validé', async ({ page }) => {
  await uiLogin(page, 'dr.kabore@demo.hosco.bf');
  await page.getByRole('link', { name: 'Agenda' }).click();
  await page.getByLabel('Au').fill(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
  await page.getByLabel('Au').dispatchEvent('change');
  const row = page.locator('tr', { hasText: lastName });
  await row.getByRole('button', { name: 'Confirmer' }).click();
  await expect(page.getByRole('status')).toContainText('Rendez-vous mis à jour');
  await row.getByRole('link', { name: 'Consultation' }).click();
  await expect(page.getByRole('heading', { name: `Bintou ${lastName}` })).toBeVisible();
  await page.getByLabel('Tension (mmHg)').fill('12/8');
  await page.getByLabel('Observations').fill('Observations fictives (test).');
  await page.getByRole('button', { name: 'Enregistrer la consultation' }).click();
  await expect(page.getByRole('status')).toContainText('Consultation enregistrée');

  await page.getByLabel('Titre').fill('Compte rendu de cardiologie (test)');
  await page.locator('input[type=file]').setInputFiles({ name: 'cr.pdf', mimeType: 'application/pdf', buffer: Buffer.from(minimalPdf()) });
  await page.getByRole('button', { name: 'Enregistrer en brouillon' }).click();
  await expect(page.getByRole('status')).toContainText('brouillon');
  const doc = page.locator('.list-row', { hasText: 'Compte rendu de cardiologie (test)' });
  await doc.getByRole('button', { name: 'Soumettre à validation' }).click();
  await expect(page.getByRole('status')).toContainText('soumis');
  await doc.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByRole('status')).toContainText('validé');
  await doc.getByRole('button', { name: 'Publier au patient' }).click();
  await expect(page.getByRole('status')).toContainText('publié');
  await logout(page);
});

test('5. le patient est notifié et télécharge son document', async ({ page }) => {
  await uiLogin(page, email, newPassword);
  await expect(page.getByText('Un nouveau document est disponible').first()).toBeVisible();
  await page.getByRole('link', { name: 'Documents', exact: true }).click();
  const doc = page.locator('.list-row', { hasText: 'Compte rendu de cardiologie (test)' });
  const download = page.waitForEvent('download');
  await doc.getByRole('button', { name: 'Télécharger' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/patient-mobile.png', fullPage: true });
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => v.id)).toEqual([]);
});

test('6. un autre patient ne peut pas accéder au document, même via l’URL ou l’API', async ({ page }) => {
  // Récupère l'identifiant du document côté patient légitime
  await uiLogin(page, email, newPassword);
  const docs = await (await page.request.get('/api/me/documents')).json();
  const docId = docs.find((d: { title: string }) => d.title === 'Compte rendu de cardiologie (test)').id;
  const link = await (await page.request.post(`/api/me/documents/${docId}/link`, { headers: { Origin: (process.env.BASE_URL ?? 'http://localhost:4200') } })).json();
  await logout(page);

  await uiLogin(page, 'moussa.ilboudo@demo.hosco.bf', PASSWORD);
  expect((await page.request.post(`/api/me/documents/${docId}/link`, { headers: { Origin: (process.env.BASE_URL ?? 'http://localhost:4200') } })).status()).toBe(404);
  expect((await page.request.get(link.url)).status()).toBe(404);
  await page.goto('/espace-patient/documents');
  await expect(page.getByText('Compte rendu de cardiologie (test)')).toHaveCount(0);
  await page.goto('/espace-pro/patients');
  await expect(page).toHaveURL(/espace-patient/); // garde de route : rôle patient redirigé
});

function minimalPdf(): string {
  const stream = 'BT /F1 14 Tf 50 780 Td (Compte rendu E2E - donnees fictives) Tj ET';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const off: number[] = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return out;
}
