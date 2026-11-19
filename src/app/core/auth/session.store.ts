import { Injectable, computed, inject, signal } from '@angular/core';

import { Customer } from '@domain/models/customer.model';
import { SessionCredential } from './auth.models';
import { TokenStorage } from './token.storage';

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

  readonly credential = this.credentialSignal.asReadonly();
  readonly customer = this.customerSignal.asReadonly();
  readonly generation = this.generationSignal.asReadonly();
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

  setCredential(credential: SessionCredential): void {
    const previous = this.credentialSignal();
    const sameSession = previous?.sessionId && credential.sessionId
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
