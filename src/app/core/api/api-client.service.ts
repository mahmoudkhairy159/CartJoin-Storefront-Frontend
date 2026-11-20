import { HttpClient, HttpContext, HttpHeaders, HttpParams, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, concatMap, map, throwError } from 'rxjs';
import { GuestShoppingAccess } from './guest-shopping-access.service';

import { ApiResponse } from '@core/models/api-response.model';
import { Paginated, RawPaginated, normalizePaginated } from '@core/models/paginated.model';
import { environment } from '@env/environment';

export type QueryParams = Record<
  string,
  string | number | boolean | null | undefined | readonly (string | number | boolean)[]
>;

export interface ApiRequestOptions {
  body?: unknown;
  headers?: HttpHeaders | Record<string, string | string[]>;
  params?: QueryParams;
  context?: HttpContext;
}

/**
 * Thin typed wrapper over `HttpClient` for the `user-api` guard. Unwraps the
 * `{ data }` envelope so feature services deal in domain types only.
 * Interceptors (`core/interceptors`) add tenant, bearer and locale headers.
 */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly http = inject(HttpClient);
  private readonly guests = inject(GuestShoppingAccess);
  private readonly baseUrl = environment.apiBaseUrl.replace(/\/$/, '');

  get<T>(path: string, options: Omit<ApiRequestOptions, 'body'> = {}): Observable<T | undefined> {
    return this.request<T>('GET', path, options);
  }

  /** GET a list endpoint and normalise either list envelope into `Paginated<T>`. */
  list<T>(path: string, options: Omit<ApiRequestOptions, 'body'> = {}): Observable<Paginated<T>> {
    return this.request<RawPaginated<T>>('GET', path, options).pipe(map(normalizePaginated));
  }

  getBlob(path: string, options: Omit<ApiRequestOptions, 'body'> = {}): Observable<HttpResponse<Blob>> {
    return this.guests.resolve(path, options.headers).pipe(concatMap((access) => this.http.get(this.toUrl(access.path), {
      context: options.context,
      headers: access.headers,
      params: toHttpParams(options.params),
      responseType: 'blob',
      observe: 'response',
    })));
  }

  post<T>(
    path: string,
    body?: unknown,
    options: Omit<ApiRequestOptions, 'body'> = {},
  ): Observable<T | undefined> {
    return this.request<T>('POST', path, { ...options, body });
  }

  put<T>(
    path: string,
    body?: unknown,
    options: Omit<ApiRequestOptions, 'body'> = {},
  ): Observable<T | undefined> {
    return this.request<T>('PUT', path, { ...options, body });
  }

  delete<T>(path: string, options: Omit<ApiRequestOptions, 'body'> = {}): Observable<T | undefined> {
    return this.request<T>('DELETE', path, options);
  }

  request<T>(method: string, path: string, options: ApiRequestOptions = {}): Observable<T | undefined> {
    const send = (retryRejectedGuest: boolean): Observable<T | undefined> =>
      this.guests.resolve(path, options.headers).pipe(concatMap((access) => this.http
        .request<ApiResponse<T>>(method, this.toUrl(access.path), {
          body: options.body,
          context: options.context,
          headers: access.headers,
          params: toHttpParams(options.params),
        })
        .pipe(
          map((response) => response?.data),
          // A stale guest token would otherwise fail every basket call silently (404s never toast).
          catchError((error: unknown) =>
            retryRejectedGuest && this.guests.discardRejected(access.path, access.headers, error)
              ? send(false)
              : throwError(() => error),
          ),
        )));
    return send(true);
  }

  toUrl(path: string): string {
    return `${this.baseUrl}/${path.replace(/^\//, '')}`;
  }
}

export function toHttpParams(params: QueryParams | undefined): HttpParams | undefined {
  if (!params) {
    return undefined;
  }

  let result = new HttpParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        result = result.append(`${key}[]`, String(item));
      }
      continue;
    }
    result = result.set(key, String(value));
  }
  return result;
}
