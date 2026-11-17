import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, tap, concatMap } from 'rxjs';
import { GuestShoppingAccess } from '@core/api/guest-shopping-access.service';
import { CartStore } from '@core/state/cart.store';
import { ToastService } from '@core/notifications/toast.service';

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

/**
 * `user-api` auth surface. NOTE: the backend exposes **no customer
 * registration endpoint** — the only ways in are password login, social login
 * and the password-reset flow; the sign-in screen is written accordingly.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiClient);
  private readonly session = inject(SessionStore);
  private readonly guestShopping = inject(GuestShoppingAccess);
  private readonly basket = inject(CartStore);
  private readonly toast = inject(ToastService);

  /** Called by the app initializer: rehydrate `me` when a token survived a reload. */
  restore(): Observable<Customer | null> {
    if (!this.session.token()) {
      return of(null);
    }
    return this.api.get<Customer>('me/get').pipe(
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
      tap((response) => this.storeToken(response)),
      concatMap((response) => this.guestShopping.merge().pipe(
        catchError(() => { this.toast.show('guest.mergeRetry', { tone: 'danger' }); return of(undefined); }),
        tap(() => this.basket.refresh()),
        map(() => response),
      )),
      map((response) => response?.user ?? null),
      tap((customer) => customer && this.session.setCustomer(customer)),
    );
  }

  socialLogin(payload: SocialLoginPayload): Observable<Customer | null> {
    return this.api.post<AuthTokenResponse>('auth/social-login', payload).pipe(
      tap((response) => this.storeToken(response)),
      map((response) => response?.user ?? null),
      tap((customer) => customer && this.session.setCustomer(customer)),
    );
  }

  refresh(): Observable<void> {
    return this.api.post<AuthTokenResponse>('auth/token/refresh').pipe(
      tap((response) => this.storeToken(response)),
      map(() => undefined),
    );
  }

  logout(): Observable<void> {
    return this.api.delete<void>('auth/logout').pipe(
      catchError(() => of(undefined)),
      tap(() => this.session.clear()),
      map(() => undefined),
    );
  }

  forgotPassword(payload: ForgotPasswordPayload): Observable<void> {
    return this.api.post<void>('auth/forgot-password', payload).pipe(map(() => undefined));
  }

  resendCode(payload: ForgotPasswordPayload): Observable<void> {
    return this.api.post<void>('auth/forgot-password/resend-code', payload).pipe(map(() => undefined));
  }

  verifyCode(payload: VerifyCodePayload): Observable<void> {
    return this.api.post<void>('auth/reset-password/verify-code', payload).pipe(map(() => undefined));
  }

  resetPassword(payload: ResetPasswordPayload): Observable<void> {
    return this.api.post<void>('auth/reset-password', payload).pipe(map(() => undefined));
  }

  changePassword(payload: ChangePasswordPayload): Observable<void> {
    return this.api.post<void>('auth/change-password', payload).pipe(map(() => undefined));
  }

  private storeToken(response: AuthTokenResponse | undefined): void {
    const token = response?.token ?? response?.access_token;
    if (!token) {
      return;
    }
    const ttlSeconds = response?.expires_in ?? 60 * 60;
    this.session.setCredential({ token, expiresAt: Date.now() + ttlSeconds * 1000 });
  }
}
