import { Injectable } from '@angular/core';
import { Observable, defer, from, firstValueFrom } from 'rxjs';

import { SessionCredential } from './auth.models';
import { environment } from '@env/environment';

const KEY = 'noor.storefront.session';

/** localStorage persistence for the customer JWT (survives reloads and tabs). */
@Injectable({ providedIn: 'root' })
export class TokenStorage {
  private readonly guestKey = `cartjoin.guest.${environment.tenantId || 'host'}`;

  readGuest(): { token: string; expires_at: string } | null {
    try {
      const value = JSON.parse(localStorage.getItem(this.guestKey) || 'null');
      return typeof value?.token === 'string' &&
        /^[a-f0-9]{64}$/.test(value.token) &&
        Date.parse(value.expires_at) > Date.now()
        ? value
        : null;
    } catch {
      return null;
    }
  }

  writeGuest(value: { token: string; expires_at: string }): void {
    localStorage.setItem(this.guestKey, JSON.stringify(value));
  }

  clearGuest(): void {
    localStorage.removeItem(this.guestKey);
  }
  read(): SessionCredential | null {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<SessionCredential>;
      return typeof parsed.token === 'string' && typeof parsed.expiresAt === 'number'
        ? {
            token: parsed.token,
            expiresAt: parsed.expiresAt,
            refreshableUntil: parsed.refreshableUntil ?? parsed.expiresAt,
            sessionId: parsed.sessionId,
          }
        : null;
    } catch {
      return null;
    }
  }

  write(credential: SessionCredential): void {
    localStorage.setItem(KEY, JSON.stringify(credential));
  }

  clear(expected?: SessionCredential | null): void {
    if (expected !== undefined) {
      const current = this.read();
      if (
        !expected ||
        !current ||
        (current.token !== expected.token &&
          (!expected.sessionId || current.sessionId !== expected.sessionId))
      )
        return;
    }
    localStorage.removeItem(KEY);
  }

  withRefreshLock<T>(work: () => Observable<T>): Observable<T> {
    return defer(() =>
      typeof navigator !== 'undefined' && navigator.locks
        ? from(navigator.locks.request(KEY + '.refresh', () => firstValueFrom(work())))
        : work(),
    );
  }
}
