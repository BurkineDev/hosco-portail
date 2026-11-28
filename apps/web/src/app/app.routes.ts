import { Routes } from '@angular/router';
import { roleGuard } from './core/auth';

// Chargement différé par espace : le site public reste léger sur les connexions lentes.
export const routes: Routes = [
  { path: '', loadComponent: () => import('./public/home').then((m) => m.Home), title: 'Hôpital Saint Camille de Ouagadougou' },
  { path: 'rendez-vous', loadComponent: () => import('./public/booking').then((m) => m.PublicBooking), title: 'Prendre rendez-vous — Hôpital Saint Camille' },
  { path: 'connexion', loadComponent: () => import('./auth/login').then((m) => m.Login), title: 'Connexion — Espace patient' },
  { path: 'mot-de-passe-oublie', loadComponent: () => import('./auth/password').then((m) => m.Forgot), title: 'Mot de passe oublié' },
  { path: 'reinitialiser', loadComponent: () => import('./auth/password').then((m) => m.Reset), title: 'Nouveau mot de passe' },
  { path: 'espace-patient/activer', loadComponent: () => import('./auth/activate').then((m) => m.Activate), title: 'Activer mon compte' },
  {
    path: 'espace-patient',
    canActivate: [roleGuard('patient')],
    loadComponent: () => import('./patient/patient').then((m) => m.PatientShell),
    children: [
      { path: '', loadComponent: () => import('./patient/patient').then((m) => m.PatientDashboard), title: 'Tableau de bord — Espace patient' },
      { path: 'rendez-vous', loadComponent: () => import('./patient/appointments').then((m) => m.PatientAppointments), title: 'Rendez-vous' },
      { path: 'documents', loadComponent: () => import('./patient/patient').then((m) => m.PatientDocuments), title: 'Documents' },
      { path: 'resultats', loadComponent: () => import('./patient/patient').then((m) => m.PatientResults), title: 'Résultats' },
      { path: 'ordonnances', loadComponent: () => import('./patient/patient').then((m) => m.PatientPrescriptions), title: 'Ordonnances' },
      { path: 'factures', loadComponent: () => import('./patient/patient').then((m) => m.PatientInvoices), title: 'Factures' },
      { path: 'notifications', loadComponent: () => import('./patient/patient').then((m) => m.PatientNotifications), title: 'Notifications' },
      { path: 'messages', loadComponent: () => import('./patient/more').then((m) => m.PatientMessages), title: 'Messagerie' },
      { path: 'pre-admission', loadComponent: () => import('./patient/more').then((m) => m.PatientAdmission), title: 'Pré-admission' },
      { path: 'profil', loadComponent: () => import('./patient/more').then((m) => m.PatientProfile), title: 'Profil' },
    ],
  },
  {
    path: 'espace-pro',
    canActivate: [roleGuard('practitioner', 'secretary')],
    loadComponent: () => import('./staff/staff').then((m) => m.StaffShell),
    children: [
      { path: '', loadComponent: () => import('./staff/staff').then((m) => m.StaffDashboard), title: 'Tableau de bord' },
      { path: 'rendez-vous', loadComponent: () => import('./staff/staff').then((m) => m.StaffAgenda), title: 'Rendez-vous' },
      { path: 'patients', loadComponent: () => import('./staff/staff').then((m) => m.StaffPatients), title: 'Patients' },
      { path: 'patients/:id', loadComponent: () => import('./staff/patient-detail').then((m) => m.StaffPatient), title: 'Fiche patient' },
      { path: 'validation', loadComponent: () => import('./staff/staff').then((m) => m.StaffValidation), title: 'À valider' },
      { path: 'messages', loadComponent: () => import('./staff/staff').then((m) => m.StaffMessages), title: 'Messages' },
      { path: 'admissions', loadComponent: () => import('./staff/staff').then((m) => m.StaffAdmissions), title: 'Pré-admissions' },
      { path: 'demandes', loadComponent: () => import('./staff/online-requests').then((m) => m.StaffOnlineRequests), title: 'Demandes en ligne' },
      { path: 'factures', loadComponent: () => import('./staff/staff').then((m) => m.StaffInvoices), title: 'Factures' },
      { path: 'disponibilites', loadComponent: () => import('./staff/staff').then((m) => m.StaffAvailability), title: 'Disponibilités' },
      { path: 'historique', loadComponent: () => import('./staff/staff').then((m) => m.StaffHistory), title: 'Historique' },
    ],
  },
  {
    path: 'admin',
    canActivate: [roleGuard('admin')],
    loadComponent: () => import('./admin/admin').then((m) => m.AdminShell),
    children: [
      { path: '', loadComponent: () => import('./admin/admin').then((m) => m.AdminUsers), title: 'Utilisateurs' },
      { path: 'services', loadComponent: () => import('./admin/admin').then((m) => m.AdminServices), title: 'Services médicaux' },
      { path: 'permissions', loadComponent: () => import('./admin/admin').then((m) => m.AdminPermissions), title: 'Permissions' },
      { path: 'audit', loadComponent: () => import('./admin/admin').then((m) => m.AdminAudit), title: 'Journal d’audit' },
      { path: 'supervision', loadComponent: () => import('./admin/admin').then((m) => m.AdminSupervision), title: 'Supervision' },
      { path: 'configuration', loadComponent: () => import('./admin/admin').then((m) => m.AdminConfig), title: 'Configuration' },
    ],
  },
  { path: '**', redirectTo: '' },
];
