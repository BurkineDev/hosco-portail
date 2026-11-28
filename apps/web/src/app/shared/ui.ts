import { Component, input, output } from '@angular/core';

/** États de chargement / erreur / vide réutilisables. */
@Component({
  selector: 'app-state',
  styles: `:host { display: flex; flex-direction: column; gap: 20px; }`,
  template: `
@if (loading()) {
  <div class="stack" aria-busy="true" aria-live="polite"><span class="sr-only">Chargement…</span>
    @for (i of [1, 2, 3]; track i) { <div class="skeleton" style="height: 44px"></div> }
  </div>
} @else if (error()) {
  <div class="alert alert-err row between" role="alert"><span>{{ error() }}</span><button type="button" class="btn btn-sm btn-soft" (click)="retry.emit()">Réessayer</button></div>
} @else if (empty()) {
  <p class="empty">{{ emptyText() }}</p>
} @else {
  <ng-content />
}`,
})
export class StateView {
  readonly loading = input(false);
  readonly error = input('');
  readonly empty = input(false);
  readonly emptyText = input('Rien à afficher pour le moment.');
  readonly retry = output<void>();
}

@Component({
  selector: 'app-badge',
  template: `<span class="badge" [class]="'badge ' + (map()[value()]?.cls ?? '')">{{ map()[value()]?.label ?? value() }}</span>`,
})
export class Badge {
  readonly value = input.required<string>();
  readonly map = input.required<Record<string, { label: string; cls: string }>>();
}
