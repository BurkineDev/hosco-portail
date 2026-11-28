import { signal } from '@angular/core';
import { errorMessage } from '../core/api';

/** Ressource asynchrone simple : chargement, erreur, données, rechargement. */
export function resource<T>(loader: () => Promise<T>) {
  const data = signal<T | undefined>(undefined);
  const loading = signal(true);
  const error = signal('');
  const reload = async () => {
    loading.set(true); error.set('');
    try { data.set(await loader()); } catch (e) { error.set(errorMessage(e)); } finally { loading.set(false); }
  };
  void reload();
  return { data, loading, error, reload };
}
