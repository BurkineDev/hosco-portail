// Tests unitaires : chiffrement, jetons, codes d'invitation, matrice des permissions.
import { describe, it, expect } from 'vitest';
import { decryptBuffer, decryptText, encryptBuffer, encryptText, generateInvitationCode, hashSecret, signDownloadToken, verifyDownloadToken } from '../src/lib/crypto.ts';
import { PERMISSIONS } from '../src/lib/access.ts';
import { inspectFile } from '../src/modules/documents.ts';
import { demoPdf } from '../src/db/seed.ts';

describe('Chiffrement', () => {
  it('chiffre/déchiffre un texte avec un IV aléatoire', () => {
    const a = encryptText('Tension 12/8')!, b = encryptText('Tension 12/8')!;
    expect(a).not.toBe(b);
    expect(decryptText(a)).toBe('Tension 12/8');
  });
  it('détecte une altération (GCM)', () => {
    const e = encryptText('secret')!.split('.');
    e[3] = Buffer.from('altere').toString('base64url');
    expect(() => decryptText(e.join('.'))).toThrow();
  });
  it('chiffre les fichiers', () => {
    const buf = Buffer.from('%PDF-1.4 contenu');
    const enc = encryptBuffer(buf);
    expect(enc.includes(Buffer.from('%PDF'))).toBe(false);
    expect(decryptBuffer(enc).equals(buf)).toBe(true);
  });
});

describe('Jetons et codes', () => {
  it('jeton de téléchargement : signature, expiration', () => {
    const t = signDownloadToken({ d: 'doc', u: 'user', exp: Date.now() + 1000 });
    expect(verifyDownloadToken(t)?.d).toBe('doc');
    expect(verifyDownloadToken(t.slice(0, -2) + 'xx')).toBeNull();
    expect(verifyDownloadToken(signDownloadToken({ d: 'doc', u: 'user', exp: Date.now() - 1 }))).toBeNull();
  });
  it('codes d’invitation lisibles et hachés insensiblement à la casse', () => {
    const c = generateInvitationCode();
    expect(c).toMatch(/^HOSCO-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(hashSecret(c.toLowerCase())).toBe(hashSecret(c));
  });
});

describe('Permissions', () => {
  it('l’admin technique n’a aucune permission médicale', () => {
    for (const [perm, roles] of Object.entries(PERMISSIONS)) {
      if (/^(medical|document|self|patient)\./.test(perm)) expect(roles as readonly string[]).not.toContain('admin');
    }
  });
  it('seuls les professionnels valident', () => {
    expect(PERMISSIONS['document.validate']).toEqual(['practitioner']);
  });
});

describe('Inspection des fichiers', () => {
  const f = (buffer: Buffer) => ({ buffer } as Express.Multer.File);
  it('accepte un PDF sain', async () => { expect((await inspectFile(f(demoPdf('ok')))).mime).toBe('application/pdf'); });
  it('rejette un contenu non reconnu', async () => { await expect(inspectFile(f(Buffer.from('texte brut')))).rejects.toThrow(); });
  it('rejette un fichier vide', async () => { await expect(inspectFile(undefined)).rejects.toThrow(); });
});
