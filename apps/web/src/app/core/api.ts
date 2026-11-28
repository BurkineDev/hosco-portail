import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

/** Les cookies de session (httpOnly) accompagnent chaque appel à l'API. */
export const credentialsInterceptor: HttpInterceptorFn = (req, next) =>
  next(req.url.startsWith('/api') ? req.clone({ withCredentials: true }) : req);

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: { path: string; message: string }[]) {
    super(message);
  }
}

function toApiError(e: unknown): ApiError {
  if (e instanceof HttpErrorResponse) {
    const body = e.error?.error ?? e.error;
    if (e.status === 0) return new ApiError(0, 'network', 'Connexion impossible. Vérifiez votre accès Internet et réessayez.');
    return new ApiError(e.status, body?.code ?? 'error', body?.message ?? 'Une erreur est survenue.', body?.fields);
  }
  return new ApiError(500, 'error', 'Une erreur est survenue.');
}

@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);

  async get<T>(url: string, params?: Record<string, string | number | undefined>): Promise<T> {
    const clean = Object.fromEntries(Object.entries(params ?? {}).filter(([, v]) => v !== undefined && v !== '')) as Record<string, string>;
    try { return await firstValueFrom(this.http.get<T>(`/api${url}`, { params: clean })); } catch (e) { throw toApiError(e); }
  }
  async post<T>(url: string, body: unknown = {}): Promise<T> {
    try { return await firstValueFrom(this.http.post<T>(`/api${url}`, body)); } catch (e) { throw toApiError(e); }
  }
  async put<T>(url: string, body: unknown): Promise<T> {
    try { return await firstValueFrom(this.http.put<T>(`/api${url}`, body)); } catch (e) { throw toApiError(e); }
  }
  async patch<T>(url: string, body: unknown): Promise<T> {
    try { return await firstValueFrom(this.http.patch<T>(`/api${url}`, body)); } catch (e) { throw toApiError(e); }
  }
  async upload<T>(url: string, form: FormData): Promise<T> {
    try { return await firstValueFrom(this.http.post<T>(`/api${url}`, form)); } catch (e) { throw toApiError(e); }
  }

  /** Télécharge un fichier via un lien temporaire signé (jamais d'URL permanente). */
  async download(linkEndpoint: string): Promise<void> {
    const { url } = await this.post<{ url: string }>(linkEndpoint);
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

export function errorMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : 'Une erreur est survenue.';
}
