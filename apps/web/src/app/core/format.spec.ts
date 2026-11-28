import { describe, it, expect } from 'vitest';
import { APPOINTMENT_STATUS, DOCUMENT_STATUS, fmtXof, fmtTime } from './format';

describe('format', () => {
  it('formate les montants en FCFA', () => {
    expect(fmtXof(15000).replace(/\s/g, ' ')).toBe('15 000 FCFA');
  });
  it('affiche l’heure de Ouagadougou (UTC+0)', () => {
    expect(fmtTime('2026-12-01T09:30:00Z')).toBe('09:30');
  });
  it('couvre les six statuts de rendez-vous exigés', () => {
    expect(Object.values(APPOINTMENT_STATUS).map((s) => s.label)).toEqual(['En attente', 'Confirmé', 'Annulé', 'Reporté', 'Terminé', 'Patient absent']);
  });
  it('couvre le circuit documentaire', () => {
    expect(Object.keys(DOCUMENT_STATUS)).toEqual(['draft', 'pending_validation', 'validated', 'published', 'archived']);
  });
});
