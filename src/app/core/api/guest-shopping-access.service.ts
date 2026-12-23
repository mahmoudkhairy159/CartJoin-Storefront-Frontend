import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, of, shareReplay, finalize, tap, catchError, throwError } from 'rxjs';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { environment } from '@env/environment';

interface GuestCredential { token: string; expires_at: string }

/**
 * Basket paths that can safely start over on a fresh guest session. On these the only 404
 * is the guest middleware rejecting the token before any write (a missing variant is 422),
 * so a replay never duplicates work. Item-id, estimate, invoice and claim paths can 404 for
 * their own reasons or belong to the original session, so they are never retried.
 */
const RENEWABLE_GUEST_PATH = /^cart(?:\/items)?$/;

/** Restricts the guest capability to the backend's explicit shopping allowlist. */
@Injectable({ providedIn: 'root' })
export class GuestShoppingAccess {
  private readonly http = inject(HttpClient);
  private readonly measurement = inject(ShoppingMeasurementStore);
  private readonly session = inject(SessionStore);
  private readonly storage = inject(TokenStorage);
  private pending?: Observable<GuestCredential>;

  resolve(path: string, headers?: HttpHeaders | Record<string, string | string[]>): Observable<{path: string; headers: HttpHeaders}> {
    const original = new HttpHeaders(headers instanceof HttpHeaders ? undefined : headers);
    const existing = headers instanceof HttpHeaders ? headers : original;
    // Checkout explicitly binds its original guest credential in CheckoutApi.
    const guestPath =
      /^(cart(?:\/items(?:\/\d+)?|\/shipping-estimate)?|payment\/methods|invoices\/\d+(?:\/pdf|\/payment-status|\/resume-payment)?|guest\/claim(?:\/request)?)$/.test(
        path,
      );
    if (!guestPath || (this.session.isAuthenticated() && !path.startsWith('guest/'))) {
      return of({ path, headers: existing });
    }
    const credential = this.storage.readGuest();
    if (!credential && (path.startsWith('invoices/') || path.startsWith('guest/claim'))) {
      return throwError(() => new HttpErrorResponse({ status: 404 }));
    }
    const access = credential ? of(credential) : this.start();
    return access.pipe(map((guest) => ({ path: path.startsWith('guest/') ? path : `guest/${path}`, headers: existing.set('X-Guest-Token', guest.token) })));
  }

  clear(): void { this.storage.clearGuest(); }

  /**
   * The backend answers 404 for a guest token it no longer accepts (revoked after a claim,
   * expired server-side, or from another tenant) while the stored copy still looks valid.
   * Drop that token so the next basket request starts a fresh guest session.
   * Returns true when the caller should retry once.
   */
  discardRejected(path: string, headers: HttpHeaders, error: unknown): boolean {
    const token = headers.get('X-Guest-Token');
    if (
      !token ||
      !(error instanceof HttpErrorResponse) ||
      error.status !== 404 ||
      this.session.isAuthenticated() ||
      !RENEWABLE_GUEST_PATH.test(path.replace(/^guest\//, ''))
    ) {
      return false;
    }
    if (this.storage.readGuest()?.token !== token) return false;
    this.storage.clearGuest();
    return true;
  }

  merge(): Observable<void> {
    const credential = this.storage.readGuest();
    if (!credential) return of(undefined);
    return this.http.post(`${environment.apiBaseUrl}/cart/merge-guest`, {}, {
      headers: { 'X-Guest-Token': credential.token, ...this.measurement.prepareVerifiedMerge() },
    }).pipe(
      tap(() => {this.measurement.completeVerifiedMerge().subscribe()}),
      catchError(error=>{this.measurement.cancelVerifiedMerge();return throwError(()=>error)}),
      map(() => undefined),
    );
  }

  private start(): Observable<GuestCredential> {
    if (!this.pending) {
      const revision = this.storage.guestRevision();
      const generation = this.session.generation();
      this.pending = this.http.post<{data: GuestCredential}>(`${environment.apiBaseUrl}/guest/session`, {}).pipe(
        map((response) => response.data),
        tap((credential) => {
          // Another tab may have obtained proof before this response arrived.
          // Never transfer a queued mutation to a different session.
          if (revision !== this.storage.guestRevision() || this.storage.readGuest() ||
              generation !== this.session.generation() || this.session.isAuthenticated()) {
            throw new HttpErrorResponse({ status: 409 });
          }
          this.storage.writeGuest(credential);
        }),
        finalize(() => { this.pending = undefined; }),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
    }
    return this.pending;
  }
}
