// Limitation des tentatives de connexion (fichier isolé : seuil bas avant chargement de l'application).
process.env.AUTH_SIGNIN_MAX = '3';
import { describe, it, expect } from 'vitest';
import request from 'supertest';

describe('Limitation des tentatives de connexion', () => {
  it('bloque après le seuil (429)', async () => {
    const { createApp } = await import('../src/app.ts');
    const app = createApp();
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await request(app).post('/api/auth/sign-in/email').set('Origin', 'http://localhost:4200').set('X-Forwarded-For', '203.0.113.77')
        .send({ email: 'inconnu@demo.hosco.bf', password: 'mauvais-mot-de-passe' });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 3).every((s) => s === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});
