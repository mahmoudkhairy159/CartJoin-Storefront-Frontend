import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';

import { AccountApi } from '@core/api/account.api';
import { CartApi } from '@core/api/cart.api';
import { CheckoutApi } from '@core/api/checkout.api';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { CartStore } from '@core/state/cart.store';
import { PurchaseAvailabilityStore } from '@core/state/purchase-availability.store';
import { Cart, CheckoutPayload, CheckoutQuote, ShippingMethod } from '@domain/models/commerce.model';
import { CheckoutStore } from './checkout.store';

describe('Checkout purchase availability', () => {
  const paused = signal(false);
  const scope = signal('guest');
  let store: CheckoutStore;
  let requests: { payload: CheckoutPayload; key: string; guestToken?: string }[];
  let guestToken: string | undefined;
  let firstError: HttpErrorResponse;
  let cartRefresh: Subject<Cart>;
  let shippingRefresh: Subject<ShippingMethod[]>;

  beforeEach(() => {
    paused.set(false);
    scope.set('guest');
    requests = [];
    guestToken = 'a'.repeat(64);
    firstError = new HttpErrorResponse({ status: 0 });
    cartRefresh = new Subject<Cart>();
    shippingRefresh = new Subject<ShippingMethod[]>();
    TestBed.configureTestingModule({
      providers: [
        { provide: AccountApi, useValue: {} },
        { provide: CartApi, useValue: { shippingEstimate: () => shippingRefresh } },
        { provide: CartStore, useValue: { cart: () => ({ grand_total: '100.00', wallet_applied: '15.00' }), reload: () => cartRefresh } },
        { provide: SessionStore, useValue: { isAuthenticated: () => false } },
        {
          provide: TokenStorage,
          useValue: { readGuest: () => guestToken && { token: guestToken } },
        },
        {
          provide: PurchaseAvailabilityStore,
          useValue: { paused, scope, recordDenial: () => false },
        },
        {
          provide: CheckoutApi,
          useValue: {
            checkout: (payload: CheckoutPayload, key: string, originalGuestToken?: string) => {
              requests.push({ payload, key, guestToken: originalGuestToken });
              return requests.length === 1 ? throwError(() => firstError) : of(undefined);
            },
          },
        },
      ],
    });
    store = TestBed.inject(CheckoutStore);
    store.useNewAddress({
      first_name: 'Mona',
      last_name: 'Adel',
      phone: '01012345678',
      address_line_1: '12 Nile Street',
      city: 'Cairo',
      state: 'Cairo',
      country: 'EG',
    });
    store.shippingMethods.set([{ id: 5, cost: '40.00', name: 'Standard' }]);
    store.selectedShippingId.set(5);
    store.selectedPayment.set('cod');
  });

  it('retries the exact submitted request after purchases pause and the form changes', () => {
    store.submit().subscribe({ error: () => undefined });
    expect(store.canRetry()).toBe(true);

    paused.set(true);
    store.contactEmail.set('different@example.test');
    store.selectedShippingId.set(null);
    store.submit().subscribe();

    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
  });

  it('keeps the attempt for a payment failure after an invoice committed', () => {
    firstError = new HttpErrorResponse({ status: 422, error: { errors: { invoice_id: 42 } } });
    store.submit().subscribe({ error: () => undefined });
    paused.set(true);

    expect(store.canRetry()).toBe(true);
    store.submit().subscribe();
    expect(requests[1]).toEqual(requests[0]);
  });

  it('uses the delivery quote for the payable amount and submits its revision and original rate', () => {
    store.shippingMethods.set([{
      id: 5,
      cost: '40.00',
      name: 'Standard',
      quote: {
        subtotal: '100.00',
        discount_total: '0.00',
        coupon_discount: '0.00',
        coupon_shipping_discount: '40.00',
        tax_total: '0.00',
        shipping_total: '0.00',
        grand_total: '100.00',
        revision: 'server-quote',
      },
    }]);

    expect(store.payable()).toBe('85.00');
    store.submit().subscribe({ error: () => undefined });
    expect(requests[0]?.payload).toMatchObject({
      quoted_shipping_cost: '40.00',
      quote_revision: 'server-quote',
    });
  });

  it('blocks a stale review until quote refresh and uses a fresh key after reconfirmation', () => {
    const originalQuote: CheckoutQuote = {
      subtotal: '100.00', discount_total: '0.00', coupon_discount: '0.00',
      coupon_shipping_discount: '0.00', tax_total: '0.00', shipping_total: '40.00',
      grand_total: '140.00', revision: 'before',
    };
    store.shippingMethods.set([{ id: 5, cost: '40.00', name: 'Standard', quote: originalQuote }]);
    firstError = new HttpErrorResponse({ status: 422, error: { errors: { quote_revision: ['changed'] } } });

    store.submit().subscribe({ error: () => undefined });
    expect(store.canRetry()).toBe(false);
    store.refreshAfterQuoteChange();
    store.submit().subscribe();
    expect(requests).toHaveLength(1);
    expect(store.quoteBeforeChange()?.amount).toBe('125.00');

    cartRefresh.next({ items: [{}] } as Cart);
    cartRefresh.complete();
    store.submit().subscribe();
    expect(requests).toHaveLength(1);

    shippingRefresh.next([{ id: 5, cost: '40.00', name: 'Standard', quote: {
      ...originalQuote, grand_total: '160.00', revision: 'after',
    } }]);
    shippingRefresh.complete();
    expect(store.quoteReviewBlocked()).toBe(false);
    expect(store.payable()).toBe('145.00');
    store.submit().subscribe();
    expect(requests).toHaveLength(2);
    expect(requests[1]?.key).not.toBe(requests[0]?.key);
    expect(requests[1]?.payload.quote_revision).toBe('after');
    expect(requests[1]?.guestToken).toBe(requests[0]?.guestToken);
  });

  it.each(['replaced', 'missing'])('rejects a retry with a %s guest credential', (state) => {
    store.submit().subscribe({ error: () => undefined });
    expect(requests[0]?.guestToken).toBe(guestToken);

    guestToken = state === 'missing' ? undefined : 'b'.repeat(64);
    store.submit().subscribe();

    expect(store.guestRecoveryRequired()).toBe(true);
    expect(requests).toHaveLength(1);
  });

  it('keeps a different shopping session from retrying a paused checkout', () => {
    store.submit().subscribe({ error: () => undefined });
    paused.set(true);
    scope.set('another actor');

    expect(store.canRetry()).toBe(false);
    store.submit().subscribe();
    expect(requests).toHaveLength(1);
  });
});
