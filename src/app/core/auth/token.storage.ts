import { DOCUMENT, DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, defer, from, firstValueFrom, fromEvent } from 'rxjs';

import { SessionCredential } from './auth.models';
import { environment } from '@env/environment';

export const SESSION_KEY = 'noor.storefront.session';
type GuestProof = { token: string; expires_at: string };

/** localStorage persistence for the customer JWT (survives reloads and tabs). */
@Injectable({ providedIn: 'root' })
export class TokenStorage {
  private readonly guestKey = `cartjoin.guest.${environment.tenantId || 'host'}`;
  private guestFallback?: GuestProof | null;
  private sessionFallback?: SessionCredential | null;
  private readonly revision = signal(0);
  readonly guestRevision = this.revision.asReadonly();
  private expiry?: ReturnType<typeof setTimeout>;

  constructor() {
    const browser = inject(DOCUMENT).defaultView;
    if (!browser) return;
    this.changed();
    inject(DestroyRef).onDestroy(() => clearTimeout(this.expiry));
    fromEvent<StorageEvent>(browser, 'storage')
      .pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (!event.key || event.key === this.guestKey) {
          this.guestFallback = undefined;
          this.changed();
        }
        if (!event.key || event.key === SESSION_KEY) this.sessionFallback = undefined;
      });
  }

  private changed(): void {
    clearTimeout(this.expiry);
    this.revision.update((value) => value + 1);
    const proof = this.readGuest();
    if (proof) {
      const delay = Math.min(2_147_483_647, Date.parse(proof.expires_at) - Date.now());
      this.expiry = setTimeout(() => this.changed(), delay);
    }
  }

  readGuest(): { token: string; expires_at: string } | null {
    try {
      const value =
        this.guestFallback !== undefined
          ? this.guestFallback
          : JSON.parse(localStorage.getItem(this.guestKey) || 'null');
      return typeof value?.token === 'string' &&
        /^[a-f0-9]{64}$/.test(value.token) &&
        Date.parse(value.expires_at) > Date.now()
        ? value
        : null;
    } catch {
      return null;
    }
  }

  writeGuest(value: GuestProof): void {
    try {
      localStorage.setItem(this.guestKey, JSON.stringify(value));
      this.guestFallback = undefined;
    } catch {
      this.guestFallback = value;
    }
    this.changed();
  }

  clearGuest(): void {
    try {
      localStorage.removeItem(this.guestKey);
      this.guestFallback = undefined;
    } catch {
      this.guestFallback = null;
    }
    this.changed();
  }
  read(): SessionCredential | null {
    try {
      if (this.sessionFallback !== undefined) return this.sessionFallback;
      const raw = localStorage.getItem(SESSION_KEY);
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
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(credential));
      this.sessionFallback = undefined;
    } catch {
      this.sessionFallback = credential;
    }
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
    try {
      localStorage.removeItem(SESSION_KEY);
      this.sessionFallback = undefined;
    } catch {
      this.sessionFallback = null;
    }
  }

  withRefreshLock<T>(work: () => Observable<T>): Observable<T> {
    return defer(() =>
      typeof navigator !== 'undefined' && navigator.locks
        ? from(navigator.locks.request(SESSION_KEY + '.refresh', () => firstValueFrom(work())))
        : work(),
    );
  }
}
