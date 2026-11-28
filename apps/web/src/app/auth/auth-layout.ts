import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Mise en page commune des écrans d'accès (connexion, activation, mot de passe). */
@Component({
  selector: 'app-auth-layout',
  imports: [RouterLink],
  template: `
<div class="wrap">
  <aside class="side" aria-hidden="false">
    <img src="images/dsc_0022.jpg" alt="" class="bg" aria-hidden="true">
    <div class="side-text">
      <h1>Votre espace patient</h1>
      <p>Rendez-vous, documents validés, résultats, ordonnances et factures, réunis dans un espace sécurisé.</p>
      <p class="urgent"><strong>Urgence ?</strong> N’utilisez pas l’espace patient. Appelez le 25 36 12 32 ou présentez-vous aux urgences, ouvertes 24h/24.</p>
    </div>
  </aside>
  <main id="contenu" class="main">
    <div class="panel">
      <a routerLink="/" aria-label="Retour au site"><img src="images/logo.png" alt="Hôpital Saint Camille de Ouagadougou" class="logo" width="800" height="173"></a>
      <ng-content />
    </div>
  </main>
</div>`,
  styles: `
.wrap { display: flex; flex-wrap: wrap; min-height: 100vh; background: var(--bg); }
.side { flex: 1 1 420px; min-height: 300px; position: relative; overflow: hidden; background: var(--bordeaux); display: flex; align-items: flex-end; }
.bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: .3; }
.side-text { position: relative; padding: 48px; color: #fff; display: flex; flex-direction: column; gap: 14px; max-width: 520px; }
.side-text h1 { color: #fff; font-size: 36px; font-weight: 800; }
.urgent { background: rgba(0,0,0,.45); border-radius: 10px; padding: 14px 16px; font-size: 14px; }
.main { flex: 1 1 480px; display: flex; align-items: center; justify-content: center; padding: 40px 20px; }
.panel { width: 100%; max-width: 460px; display: flex; flex-direction: column; gap: 22px; }
.logo { height: 46px; width: auto; }
@media (max-width: 700px) { .side { min-height: 0; } .side-text { padding: 24px; } .side-text h1 { font-size: 26px; } }`,
})
export class AuthLayout {}
