import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';

import { ApiClient } from '@core/api/api-client.service';
import { SessionCredential } from '@core/auth/auth.models';
import { SessionStore } from '@core/auth/session.store';
import { TenantService } from '@core/tenant/tenant.service';
import { FeatureAccessStore, WISHLIST_ADD } from './feature-access.store';

const payload = (tenant_id: number, available: boolean) => ({
  tenant_id,
  features: [{ key: WISHLIST_ADD, available, reason: available ? 'included' : 'override_disabled' }],
});

describe('Customer feature access', () => {
  const credential = signal<SessionCredential | null>(null);
  const tenantId = signal('1');
  let requests: Subject<ReturnType<typeof payload>>[];
  let store: FeatureAccessStore;

  beforeEach(() => {
    credential.set(null);
    tenantId.set('1');
    requests = [];
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ApiClient,
          useValue: {
            get: () => {
              const request = new Subject<ReturnType<typeof payload>>();
              requests.push(request);
              return request;
            },
          },
        },
        { provide: SessionStore, useValue: { credential, isAuthenticated: () => !!credential() } },
        { provide: TenantService, useValue: { tenantId } },
      ],
    });
    store = TestBed.inject(FeatureAccessStore);
    TestBed.tick();
  });

  function signIn(id: string): void {
    credential.set({ token: id, sessionId: id, expiresAt: Date.now() + 60000 });
    TestBed.tick();
  }

  it('ignores an old response during a tenant switch and uses the current tenant’s grants', () => {
    expect(requests).toHaveLength(0);
    signIn('buyer');
    expect(store.isAvailable(WISHLIST_ADD)).toBe(false);

    tenantId.set('2');
    requests[0]!.next(payload(1, true));
    expect(store.isAvailable(WISHLIST_ADD)).toBe(false);
    TestBed.tick();
    requests[1]!.next(payload(2, true));
    expect(store.isAvailable(WISHLIST_ADD)).toBe(true);
  });

  it('clears the previous buyer’s grant and rejects a mismatched tenant response', () => {
    signIn('first');
    requests[0]!.next(payload(1, true));
    expect(store.isAvailable(WISHLIST_ADD)).toBe(true);

    signIn('second');
    expect(store.isAvailable(WISHLIST_ADD)).toBe(false);
    requests[1]!.next(payload(2, true));
    expect(store.messageKey(WISHLIST_ADD)).toBe('featureAccess.checkFailed');
  });

  it('closes a stale grant and rechecks access after a policy denial', () => {
    signIn('buyer');
    requests[0]!.next(payload(1, true));
    expect(store.isAvailable(WISHLIST_ADD)).toBe(true);

    const denial = new HttpErrorResponse({
      status: 403,
      error: { data: { feature: WISHLIST_ADD } },
    });
    expect(store.refreshAfterDenial(denial, WISHLIST_ADD, store.scope()!)).toBe(true);
    expect(store.isAvailable(WISHLIST_ADD)).toBe(false);
    TestBed.tick();
    requests[1]!.next(payload(1, false));
    expect(store.messageKey(WISHLIST_ADD)).toBe('featureAccess.wishlistUnavailable');
  });

  it('keeps a known denial during a failed same-store refresh and discards it on a store switch', () => {
    signIn('buyer');
    requests[0]!.next(payload(1, false));
    store.refresh();
    TestBed.tick();
    requests[1]!.error(new HttpErrorResponse({ status: 503 }));
    expect(store.messageKey(WISHLIST_ADD)).toBe('featureAccess.wishlistUnavailable');

    tenantId.set('2');
    expect(store.messageKey(WISHLIST_ADD)).toBe('featureAccess.checking');
  });
});
