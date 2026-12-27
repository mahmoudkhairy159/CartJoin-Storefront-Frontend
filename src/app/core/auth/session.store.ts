import { DOCUMENT, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent } from 'rxjs';

import { Customer } from '@domain/models/customer.model';
import { SessionCredential } from './auth.models';
import { SESSION_KEY, TokenStorage } from './token.storage';

/**
 * Signed-in state. `token` feeds the auth interceptor; `customer` is what the
 * header avatar, account shell and greeting read. Guests have neither.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly storage = inject(TokenStorage);
  private readonly credentialSignal = signal<SessionCredential | null>(this.storage.read());
  private readonly customerSignal = signal<Customer | null>(null);
  private readonly generationSignal = signal(0);
  private readonly endedElsewhereSignal = signal(false);

  readonly credential = this.credentialSignal.asReadonly();
  readonly customer = this.customerSignal.asReadonly();
  readonly generation = this.generationSignal.asReadonly();
  readonly endedElsewhere = this.endedElsewhereSignal.asReadonly();
  readonly token = computed(() => {
    const credential = this.credentialSignal();
    return credential && credential.expiresAt > Date.now() ? credential.token : null;
  });
  readonly isAuthenticated = computed(() => {
    const credential = this.credentialSignal();
    // Expired access may still be renewable: preserve the authenticated cart
    // path so its 401 triggers renewal, rather than creating a guest basket.
    return (
      credential !== null && (credential.refreshableUntil ?? credential.expiresAt) > Date.now()
    );
  });

  constructor() {
    const browser = inject(DOCUMENT).defaultView;
    if (!browser) return;
    fromEvent<StorageEvent>(browser, 'storage')
      .pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (event.key && event.key !== SESSION_KEY) return;
        const previous = this.credential();
        if (!previous) return;
        const latest = this.storage.read();
        if (
          previous.token === latest?.token ||
          (previous.sessionId && previous.sessionId === latest?.sessionId)
        ) {
          this.credentialSignal.set(latest);
          return;
        }
        // Another tab signed out or changed buyers. Never adopt a different
        // account or delete its session while a confirmation is in flight.
        this.credentialSignal.set(null);
        this.customerSignal.set(null);
        this.generationSignal.update((value) => value + 1);
        this.endedElsewhereSignal.set(true);
      });
  }

  setCredential(credential: SessionCredential): void {
    this.endedElsewhereSignal.set(false);
    const previous = this.credentialSignal();
    const sameSession =
      previous?.sessionId && credential.sessionId
        ? previous.sessionId === credential.sessionId
        : previous?.token === credential.token;
    if (!sameSession) {
      this.customerSignal.set(null);
      this.generationSignal.update((value) => value + 1);
    }
    this.credentialSignal.set(credential);
    this.storage.write(credential);
  }

  setCustomer(customer: Customer | null): void {
    this.customerSignal.set(customer);
  }

  clear(): void {
    this.storage.clear(this.credentialSignal());
    this.credentialSignal.set(null);
    this.customerSignal.set(null);
    this.generationSignal.update((value) => value + 1);
  }
}
