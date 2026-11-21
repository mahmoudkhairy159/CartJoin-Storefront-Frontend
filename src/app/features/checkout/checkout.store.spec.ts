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
import {
  Cart,
  CheckoutPayload,
  CheckoutQuote,
  ShippingMethod,
} from '@domain/models/commerce.model';
import { CheckoutStore } from './checkout.store';

const ATTEMPT_STORAGE_KEY = 'noor.storefront.checkout-attempt';

const SERVER_QUOTE: CheckoutQuote = {
  subtotal: '100.00',
  discount_total: '0.00',
  coupon_discount: '0.00',
  coupon_shipping_discount: '0.00',
  tax_total: '0.00',
  shipping_total: '40.00',
  grand_total: '140.00',
  external_payment_due: '125.00',
  revision: 'server-quote',
};

describe('Checkout purchase availability', () => {
  const paused = signal(false);
  const scope = signal('guest');
  let store: CheckoutStore;
  let requests: { payload: CheckoutPayload; key: string; guestToken?: string }[];
  let guestToken: string | undefined;
  let firstError: HttpErrorResponse;
  let cartRefresh: Subject<Cart>;
  let shippingRefresh: Subject<ShippingMethod[]>;

  function configure(): void {
    TestBed.configureTestingModule({
      providers: [
        { provide: AccountApi, useValue: {} },
        { provide: CartApi, useValue: { shippingEstimate: () => shippingRefresh } },
        {
          provide: CartStore,
          useValue: {
            cart: () => ({ grand_total: '100.00', wallet_applied: '15.00' }),
            reload: () => cartRefresh,
          },
        },
        {
          provide: SessionStore,
          useValue: { isAuthenticated: () => false, generation: signal(0) },
        },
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
    store.shippingMethods.set([
      { id: 5, cost: '40.00', name: 'Standard', quote: { ...SERVER_QUOTE } },
    ]);
    store.selectedShippingId.set(5);
    store.selectedPayment.set('cod');
  }

  beforeEach(() => {
    paused.set(false);
    scope.set('guest');
    requests = [];
    guestToken = 'a'.repeat(64);
    firstError = new HttpErrorResponse({ status: 0 });
    cartRefresh = new Subject<Cart>();
    shippingRefresh = new Subject<ShippingMethod[]>();
    try {
      sessionStorage.removeItem(ATTEMPT_STORAGE_KEY);
    } catch {
      // ignore
    }
    configure();
  });

  afterEach(() => {
    try {
      sessionStorage.removeItem(ATTEMPT_STORAGE_KEY);
    } catch {
      // ignore
    }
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

  it('shows the server-quoted payable and submits its revision and original rate', () => {
    expect(store.payable()).toBe('125.00');
    store.submit().subscribe({ error: () => undefined });
    expect(requests[0]?.payload).toMatchObject({
      quoted_shipping_cost: '40.00',
      quote_revision: 'server-quote',
    });
  });

  it('reduces a gross quote by the tenders the quote reports when no net figure arrives', () => {
    store.shippingMethods.set([
      {
        id: 5,
        cost: '40.00',
        name: 'Standard',
        quote: {
          ...SERVER_QUOTE,
          external_payment_due: undefined,
          grand_total: '100.00',
          wallet_tender_total: '15.00',
          gift_card_total: '5.50',
          loyalty_discount_total: '10.00',
          revision: 'no-net',
        },
      },
    ]);
    // 100 − 15 − 5.50 − 10 = 69.50, exactly as the server's tenders report.
    expect(store.payable()).toBe('69.50');
  });

  it('falls back to the cart tenders when the quote omits them', () => {
    store.shippingMethods.set([
      {
        id: 5,
        cost: '40.00',
        name: 'Standard',
        quote: {
          ...SERVER_QUOTE,
          external_payment_due: undefined,
          grand_total: '100.00',
          revision: 'bare-quote',
        },
      },
    ]);
    // Cart mock carries wallet_applied '15.00'.
    expect(store.payable()).toBe('85.00');
  });

  it('blocks an unpriced submit until the quote carries a revision', () => {
    store.shippingMethods.set([{ id: 5, cost: '40.00', name: 'Standard' }]);
    store.submit().subscribe({ error: () => undefined });
    expect(requests).toHaveLength(0);
    expect(store.submitError()).toBe('checkout.quoteMissing');
  });

  it('blocks a stale review until quote refresh and uses a fresh key after reconfirmation', () => {
    const originalQuote: CheckoutQuote = {
      subtotal: '100.00',
      discount_total: '0.00',
      coupon_discount: '0.00',
      coupon_shipping_discount: '0.00',
      tax_total: '0.00',
      shipping_total: '40.00',
      grand_total: '140.00',
      external_payment_due: '125.00',
      revision: 'before',
    };
    store.shippingMethods.set([{ id: 5, cost: '40.00', name: 'Standard', quote: originalQuote }]);
    firstError = new HttpErrorResponse({
      status: 422,
      error: { errors: { quote_revision: ['changed'] } },
    });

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

    shippingRefresh.next([
      {
        id: 5,
        cost: '40.00',
        name: 'Standard',
        quote: {
          ...originalQuote,
          grand_total: '160.00',
          external_payment_due: '145.00',
          revision: 'after',
        },
      },
    ]);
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

  it('persists the pending attempt so a refresh resumes it with the same key and step', () => {
    firstError = new HttpErrorResponse({ status: 422, error: { errors: { invoice_id: 42 } } });
    store.goTo(3);
    store.submit().subscribe({ error: () => undefined });
    expect(store.canRetry()).toBe(true);
    expect(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)).toContain(requests[0]!.key);
    expect(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)).not.toContain(guestToken!);

    // A page refresh: brand-new application state, same sessionStorage.
    TestBed.resetTestingModule();
    configure();
    const restored = TestBed.inject(CheckoutStore);

    expect(restored.canRetry()).toBe(true);
    expect(restored.resumedInvoiceId()).toBe(42);
    expect(restored.step()).toBe(3);
    restored.submit().subscribe();
    expect(requests).toHaveLength(2);
    expect(requests[1]!.key).toBe(requests[0]!.key);
    expect(requests[1]!.guestToken).toBe(requests[0]!.guestToken);
  });

  it('discards a stored attempt older than 30 minutes', () => {
    firstError = new HttpErrorResponse({ status: 422, error: { errors: { invoice_id: 42 } } });
    store.submit().subscribe({ error: () => undefined });
    expect(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)).not.toBeNull();

    const stored = JSON.parse(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)!);
    stored.savedAt = Date.now() - 31 * 60 * 1000;
    sessionStorage.setItem(ATTEMPT_STORAGE_KEY, JSON.stringify(stored));

    TestBed.resetTestingModule();
    configure();
    expect(TestBed.inject(CheckoutStore).canRetry()).toBe(false);
  });

  it('keeps a stored attempt that is still inside the 30-minute window', () => {
    firstError = new HttpErrorResponse({ status: 422, error: { errors: { invoice_id: 42 } } });
    store.submit().subscribe({ error: () => undefined });

    const stored = JSON.parse(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)!);
    stored.savedAt = Date.now() - 29 * 60 * 1000;
    sessionStorage.setItem(ATTEMPT_STORAGE_KEY, JSON.stringify(stored));

    TestBed.resetTestingModule();
    configure();
    expect(TestBed.inject(CheckoutStore).canRetry()).toBe(true);
  });

  it('drops a stored attempt whose step is outside 1-4 or whose payload is malformed', () => {
    firstError = new HttpErrorResponse({ status: 422, error: { errors: { invoice_id: 42 } } });
    store.submit().subscribe({ error: () => undefined });
    expect(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)).not.toBeNull();

    for (const mutation of [
      (attempt: Record<string, unknown>) => {
        attempt['step'] = 5;
      },
      (attempt: Record<string, unknown>) => {
        attempt['step'] = 0;
      },
      (attempt: Record<string, unknown>) => {
        attempt['payload'] = { ...(attempt['payload'] as object), quote_revision: '' };
      },
      (attempt: Record<string, unknown>) => {
        attempt['payload'] = { ...(attempt['payload'] as object), shipping_method_id: 'five' };
      },
      (attempt: Record<string, unknown>) => {
        delete attempt['key'];
      },
    ]) {
      const stored = JSON.parse(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)!);
      mutation(stored);
      sessionStorage.setItem(ATTEMPT_STORAGE_KEY, JSON.stringify(stored));

      TestBed.resetTestingModule();
      configure();
      expect(TestBed.inject(CheckoutStore).canRetry()).toBe(false);
      expect(TestBed.inject(CheckoutStore).resumedInvoiceId()).toBeNull();
    }
  });

  it('ignores a stored attempt placed under another purchase scope', () => {
    firstError = new HttpErrorResponse({ status: 422, error: { errors: { invoice_id: 42 } } });
    store.submit().subscribe({ error: () => undefined });

    const stored = JSON.parse(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)!);
    stored.scope = 'someone else';
    sessionStorage.setItem(ATTEMPT_STORAGE_KEY, JSON.stringify(stored));

    TestBed.resetTestingModule();
    configure();
    expect(TestBed.inject(CheckoutStore).canRetry()).toBe(false);
    expect(TestBed.inject(CheckoutStore).resumedInvoiceId()).toBeNull();
  });

  it('drops the stored attempt when no invoice was placed', () => {
    firstError = new HttpErrorResponse({
      status: 400,
      error: { errors: { shipping_address: ['bad'] } },
    });
    store.submit().subscribe({ error: () => undefined });
    expect(store.canRetry()).toBe(false);
    expect(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)).toBeNull();
  });

  it('clears the stored attempt when the checkout is reset', () => {
    firstError = new HttpErrorResponse({ status: 422, error: { errors: { invoice_id: 42 } } });
    store.submit().subscribe({ error: () => undefined });
    expect(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)).not.toBeNull();

    store.reset();
    expect(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)).toBeNull();
    expect(store.resumedInvoiceId()).toBeNull();
    expect(store.agreed()).toBe(false);
  });
});
