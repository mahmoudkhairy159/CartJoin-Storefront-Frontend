import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, of, shareReplay, finalize, tap, catchError, throwError } from 'rxjs';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { environment } from '@env/environment';

interface GuestCredential {
  token: string;
  expires_at: string;
}

/** Restricts the guest capability to the backend's explicit shopping allowlist. */
@Injectable({ providedIn: 'root' })
export class GuestShoppingAccess {
  private readonly http = inject(HttpClient);
  private readonly measurement = inject(ShoppingMeasurementStore);
  private readonly session = inject(SessionStore);
  private readonly storage = inject(TokenStorage);
  private pending?: Observable<GuestCredential>;

  resolve(
    path: string,
    headers?: HttpHeaders | Record<string, string | string[]>,
  ): Observable<{ path: string; headers: HttpHeaders }> {
    const original = new HttpHeaders(headers instanceof HttpHeaders ? undefined : headers);
    const existing = headers instanceof HttpHeaders ? headers : original;
    // Checkout explicitly binds its original guest credential in CheckoutApi.
    const guestPath =
      /^(cart(?:\/items(?:\/\d+)?|\/shipping-estimate)?|payment\/methods|invoices\/\d+(?:\/pdf|\/payment-status)?|guest\/claim(?:\/request)?)$/.test(
        path,
      );
    if (!guestPath || (this.session.isAuthenticated() && !path.startsWith('guest/'))) {
      return of({ path, headers: existing });
    }
    const credential = this.storage.readGuest();
    const access = credential ? of(credential) : this.start();
    return access.pipe(
      map((guest) => ({
        path: path.startsWith('guest/') ? path : `guest/${path}`,
        headers: existing.set('X-Guest-Token', guest.token),
      })),
    );
  }

  clear(): void {
    this.storage.clearGuest();
  }

  merge(): Observable<void> {
    const credential = this.storage.readGuest();
    if (!credential) return of(undefined);
    return this.http
      .post(
        `${environment.apiBaseUrl}/cart/merge-guest`,
        {},
        {
          headers: {
            'X-Guest-Token': credential.token,
            ...this.measurement.prepareVerifiedMerge(),
          },
        },
      )
      .pipe(
        tap(() => {
          this.measurement.completeVerifiedMerge().subscribe();
        }),
        catchError((error) => {
          this.measurement.cancelVerifiedMerge();
          return throwError(() => error);
        }),
        map(() => undefined),
      );
  }

  private start(): Observable<GuestCredential> {
    if (!this.pending) {
      this.pending = this.http
        .post<{ data: GuestCredential }>(`${environment.apiBaseUrl}/guest/session`, {})
        .pipe(
          map((response) => response.data),
          tap((credential) => this.storage.writeGuest(credential)),
          finalize(() => {
            this.pending = undefined;
          }),
          shareReplay({ bufferSize: 1, refCount: false }),
        );
    }
    return this.pending;
  }
}
