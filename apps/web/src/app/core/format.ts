import { Pipe, PipeTransform } from '@angular/core';

// Fuseau de l'établissement : Africa/Ouagadougou (UTC+0).
const TZ = 'Africa/Ouagadougou';

export const fmtDate = (v: string | Date | null | undefined) =>
  v ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ }).format(new Date(v)) : '—';
export const fmtDateTime = (v: string | Date | null | undefined) =>
  v ? new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(v)) : '—';
export const fmtTime = (v: string | Date) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(v));
export const fmtDay = (v: string) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${v}T00:00:00Z`));
export const fmtXof = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n)} FCFA`;

export const APPOINTMENT_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: 'En attente', cls: 'badge-wait' },
  confirmed: { label: 'Confirmé', cls: 'badge-ok' },
  cancelled: { label: 'Annulé', cls: 'badge-no' },
  rescheduled: { label: 'Reporté', cls: 'badge-wait' },
  completed: { label: 'Terminé', cls: '' },
  no_show: { label: 'Patient absent', cls: 'badge-no' },
};
export const DOCUMENT_STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Brouillon', cls: '' },
  pending_validation: { label: 'À valider', cls: 'badge-wait' },
  validated: { label: 'Validé', cls: 'badge-ok' },
  published: { label: 'Publié', cls: 'badge-ok' },
  archived: { label: 'Archivé', cls: '' },
};
export const CATEGORY: Record<string, string> = {
  report: 'Compte rendu', lab_result: 'Résultat d’analyse', imaging: 'Imagerie', prescription: 'Ordonnance', other: 'Autre',
};

@Pipe({ name: 'dt' })
export class DateTimePipe implements PipeTransform {
  transform(v: string | Date | null | undefined, mode: 'date' | 'datetime' | 'time' = 'datetime') {
    if (!v) return '—';
    return mode === 'date' ? fmtDate(v) : mode === 'time' ? fmtTime(v) : fmtDateTime(v);
  }
}

@Pipe({ name: 'xof' })
export class XofPipe implements PipeTransform {
  transform(v: number | null | undefined) { return v == null ? '—' : fmtXof(v); }
}
