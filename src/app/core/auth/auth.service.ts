import { HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  map,
  of,
  tap,
  concatMap,
  defer,
  shareReplay,
  finalize,
  throwError,
} from 'rxjs';
import { GuestShoppingAccess } from '@core/api/guest-shopping-access.service';
import { CartStore } from '@core/state/cart.store';
import { ToastService } from '@core/notifications/toast.service';
import { SILENT_BACKGROUND_REQUEST } from '@core/interceptors/api-request';

import { ApiClient } from '@core/api/api-client.service';
import { Customer } from '@domain/models/customer.model';
import {
  AuthTokenResponse,
  ChangePasswordPayload,
  ForgotPasswordPayload,
  LoginPayload,
  ResetPasswordPayload,
  SocialLoginPayload,
  VerifyCodePayload,
} from './auth.models';
import { SessionStore } from './session.store';
import { TokenStorage } from './token.storage';

/**
 * `user-api` auth surface. NOTE: the backend exposes **no customer
 * registration endpoint** — the only ways in are password login, social login
 * and the password-reset flow; the sign-in screen is written accordingly.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private refreshInFlight: Observable<void> | null = null;
  private readonly storage = inject(TokenStorage);
  private readonly api = inject(ApiClient);
  private readonly session = inject(SessionStore);
  private readonly guestShopping = inject(GuestShoppingAccess);
  private readonly basket = inject(CartStore);
  private readonly toast = inject(ToastService);

  /** Called by the app initializer: rehydrate `me` when a token survived a reload. */
  restore(): Observable<Customer | null> {
    if (!this.session.credential()) {
      return of(null);
    }
    return (
      this.session.credential()!.expiresAt <= Date.now() ? this.refresh() : of(undefined)
    ).pipe(
      concatMap(() => this.api.get<Customer>('me/get')),
      tap((customer) => this.session.setCustomer(customer ?? null)),
      map((customer) => customer ?? null),
      catchError(() => {
        this.session.clear();
        return of(null);
      }),
    );
  }

  login(payload: LoginPayload): Observable<Customer | null> {
    return this.api.post<AuthTokenResponse>('auth/login', payload).pipe(
      tap((response) => this.storeToken(response, true)),
      concatMap((response) =>
        this.guestShopping.merge().pipe(
          catchError(() => {
            this.toast.show('guest.mergeRetry', { tone: 'danger' });
            return of(undefined);
          }),
          tap(() => this.basket.refresh()),
          map(() => response),
        ),
      ),
      map((response) => response?.user ?? null),
      tap((customer) => customer && this.session.setCustomer(customer)),
    );
  }

  socialLogin(payload: SocialLoginPayload): Observable<Customer | null> {
    return this.api.post<AuthTokenResponse>('auth/social-login', payload).pipe(
      tap((response) => this.storeToken(response, true)),
      map((response) => response?.user ?? null),
      tap((customer) => customer && this.session.setCustomer(customer)),
    );
  }

  refresh(): Observable<void> {
    this.refreshInFlight ??= defer(() => {
      const initial = this.session.credential();
      return this.storage.withRefreshLock(() => {
        const latest = this.storage.read();
        if (!initial || !latest || (latest.refreshableUntil ?? latest.expiresAt) <= Date.now()) {
          return throwError(() => new Error('Session ended.'));
        }
        if (latest.token !== initial.token) {
          if (!initial.sessionId || initial.sessionId !== latest.sessionId)
            return throwError(() => new Error('Session changed.'));
          this.session.setCredential(latest);
          return of(undefined);
        }
        return this.api.post<AuthTokenResponse>('auth/token/refresh').pipe(
          tap((response) => {
            if (this.storage.read()?.token !== initial.token)
              throw new Error('Session changed during renewal.');
            this.storeToken(response);
          }),
          map(() => undefined),
        );
      });
    }).pipe(
      finalize(() => {
        this.refreshInFlight = null;
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.refreshInFlight;
  }

  logout(): Observable<void> {
    return defer(() => {
      const token = this.session.credential()?.token;
      this.session.clear();
      if (!token) return of(undefined);

      return this.api.delete<void>('auth/logout', {
        headers: { Authorization: `Bearer ${token}` },
        context: new HttpContext().set(SILENT_BACKGROUND_REQUEST, true),
      }).pipe(catchError(() => of(undefined)), map(() => undefined));
    });
  }

  forgotPassword(payload: ForgotPasswordPayload): Observable<void> {
    return this.api.post<void>('auth/forgot-password', payload).pipe(map(() => undefined));
  }

  resendCode(payload: ForgotPasswordPayload): Observable<void> {
    return this.api
      .post<void>('auth/forgot-password/resend-code', payload)
      .pipe(map(() => undefined));
  }

  verifyCode(payload: VerifyCodePayload): Observable<void> {
    return this.api
      .post<void>('auth/reset-password/verify-code', payload)
      .pipe(map(() => undefined));
  }

  resetPassword(payload: ResetPasswordPayload): Observable<void> {
    return this.api.post<void>('auth/reset-password', payload).pipe(map(() => undefined));
  }

  changePassword(payload: ChangePasswordPayload): Observable<void> {
    return this.api.post<void>('auth/change-password', payload).pipe(map(() => undefined));
  }

  private storeToken(response: AuthTokenResponse | undefined, newSignIn = false): void {
    const token = response?.token ?? response?.access_token;
    if (!token) throw new Error('Authentication response did not include a credential.');
    const ttlSeconds =
      response?.expires_in_minutes !== undefined
        ? response.expires_in_minutes * 60
        : (response?.expires_in ?? 60 * 60);
    const refreshSeconds =
      response?.refresh_expires_in_minutes !== undefined
        ? response.refresh_expires_in_minutes * 60
        : ttlSeconds;
    this.session.setCredential({
      token,
      expiresAt: Date.now() + ttlSeconds * 1000,
      refreshableUntil: Date.now() + Math.max(ttlSeconds, refreshSeconds) * 1000,
      sessionId: (!newSignIn && this.session.credential()?.sessionId) || crypto.randomUUID(),
    });
  }
}
