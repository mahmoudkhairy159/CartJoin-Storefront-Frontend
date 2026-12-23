import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Observable, Subject, of, throwError } from 'rxjs';

import { AccountApi } from '@core/api/account.api';
import { CartApi } from '@core/api/cart.api';
import { CheckoutApi } from '@core/api/checkout.api';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { CartStore } from '@core/state/cart.store';
import { PurchaseAvailabilityStore } from '@core/state/purchase-availability.store';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import {
  Cart,
  CheckoutPayload,
  CheckoutQuote,
  CheckoutResult,
  CheckoutSummary,
  PaymentMethod,
  ShippingMethod,
} from '@domain/models/commerce.model';
import { AddressType } from '@domain/enums/order-status.enum';
import { CustomerAddress } from '@domain/models/customer.model';
import { CheckoutComponent } from './checkout.component';
import { CheckoutStore } from './checkout.store';

const ATTEMPT_STORAGE_KEY = 'noor.storefront.checkout-attempt';
const version = { purchase_cycle: crypto.randomUUID(), basket_version: 4 };
const checkout: CheckoutSummary = {
  ...version,
  checkout_id: crypto.randomUUID(),
  status: 'open',
  invoice_id: null,
  invoice_number: null,
  order_ids: [],
  currency: null,
  grand_total: null,
  can_retry: false,
  created_at: '2026-10-01',
  expires_at: null,
  payment_status: null,
};

const SERVER_QUOTE: CheckoutQuote = {
  ...version,
  tender_revision: 'd'.repeat(64),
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
  let confirmation: Subject<CheckoutResult> | null;
  const start = vi.fn((): Observable<CheckoutSummary> => of(checkout));
  const createAddress = vi.fn<() => Observable<CustomerAddress>>();
  const generation = signal(0);
  const signedIn = signal(false);
  const clear = vi.fn();
  const refresh = vi.fn();
  const cart = signal({ ...version, grand_total: '100.00', wallet_applied: '15.00' });

  function configure(): void {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTranslateService(),
        { provide: PreferencesStore, useValue: { language: signal('en') } },
        { provide: StorefrontSettingsStore, useValue: { settings: signal(null) } },
        { provide: AccountApi, useValue: { createAddress } },
        { provide: CartApi, useValue: { shippingEstimate: () => shippingRefresh } },
        {
          provide: CartStore,
          useValue: {
            cart,
            clear,
            refresh,
            reload: () => cartRefresh,
          },
        },
        {
          provide: SessionStore,
          useValue: { isAuthenticated: signedIn, generation },
        },
        {
          provide: TokenStorage,
          useValue: {
            guestRevision: signal(0),
            readGuest: () => guestToken && { token: guestToken },
          },
        },
        {
          provide: PurchaseAvailabilityStore,
          useValue: { paused, scope, recordDenial: () => false },
        },
        {
          provide: CheckoutApi,
          useValue: {
            start,
            checkout: (payload: CheckoutPayload, key: string, originalGuestToken?: string) => {
              requests.push({ payload, key, guestToken: originalGuestToken });
              if (confirmation) return confirmation;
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
    store.agreed.set(true);
  }

  beforeEach(() => {
    start.mockClear();
    generation.set(0);
    signedIn.set(false);
    confirmation = null;
    clear.mockClear();
    refresh.mockClear();
    cart.set({ ...version, grand_total: '100.00', wallet_applied: '15.00' });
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

  it('routes committed payment errors to recovery, including during a purchase pause', () => {
    firstError = new HttpErrorResponse({ status: 422, error: { errors: { invoice_id: 42 } } });
    store.submit().subscribe({ error: () => undefined });
    paused.set(true);
    expect(store.canRetry()).toBe(false);
    expect(store.resumedInvoiceId()).toBe(42);
    expect(store.isInterrupted(checkout)).toBe(true);
    expect(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)).toContain(requests[0]!.key);
    store.submit().subscribe();
    expect(requests).toHaveLength(1);
    expect(clear).not.toHaveBeenCalled();
  });

  it.each(['start', 'confirmation'])(
    'retains a pending %s for recovery and exact replay',
    (phase) => {
      firstError = new HttpErrorResponse({
        status: 409,
        error: { errors: { code: 'checkout_pending' } },
      });
      if (phase === 'start') start.mockImplementationOnce(() => throwError(() => firstError));
      const before = store.recoveryRevision();
      store.submit().subscribe({ error: () => undefined });
      expect(store.recoveryRevision()).toBeGreaterThan(before);
      expect(store.canRetry()).toBe(true);
      const saved = JSON.parse(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)!);
      expect(start).toHaveBeenCalledWith(version, saved.key, guestToken);
      expect(saved.checkout_id).toBe(phase === 'start' ? undefined : checkout.checkout_id);
      store.contactEmail.set('different@example.test');
      store.submit().subscribe({ error: () => undefined });
      if (phase === 'start') expect(start.mock.calls[1]).toEqual(start.mock.calls[0]);
      else expect(requests[1]).toEqual(requests[0]);
      expect(requests[0]?.key).toBe(saved.key);
      expect(requests[0]?.payload.email).toBeUndefined();
    },
  );

  it('loads the new owner’s addresses and payment methods while old requests are outstanding', () => {
    signedIn.set(true);
    const oldAddresses = new Subject<CustomerAddress[]>();
    const currentAddresses = new Subject<CustomerAddress[]>();
    const oldMethods = new Subject<PaymentMethod[]>();
    const currentMethods = new Subject<PaymentMethod[]>();
    TestBed.inject(AccountApi).addresses = vi
      .fn()
      .mockReturnValueOnce(oldAddresses)
      .mockReturnValueOnce(currentAddresses);
    TestBed.inject(CheckoutApi).paymentMethods = vi
      .fn()
      .mockReturnValueOnce(oldMethods)
      .mockReturnValueOnce(currentMethods);
    store.loadAddresses();
    store.loadPaymentMethods();
    generation.update((value) => value + 1);
    store.loadAddresses();
    store.loadPaymentMethods();
    oldAddresses.next([{ id: 91, type: AddressType.Home, address_line_1: 'Previous home' }]);
    oldAddresses.complete();
    oldMethods.next([{ provider: 'cod', label: 'Previous method' }]);
    oldMethods.complete();
    expect(store.addresses()).toEqual([]);
    expect(store.paymentMethods()).toEqual([]);
    expect(store.addressesLoading()).toBe(true);
    expect(store.paymentLoading()).toBe(true);
    currentAddresses.next([{ id: 92, type: AddressType.Home, address_line_1: 'Current home' }]);
    currentAddresses.complete();
    currentMethods.next([{ provider: 'paymob', label: 'Current method' }]);
    currentMethods.complete();
    expect(store.addresses()[0]?.id).toBe(92);
    expect(store.paymentMethods()[0]?.provider).toBe('paymob');
    expect(store.addressesLoading()).toBe(false);
    expect(store.paymentLoading()).toBe(false);
  });

  it('opens the address form when a signed-in address book loads empty', () => {
    signedIn.set(true);
    store.addressesLoading.set(true);
    const fixture = TestBed.createComponent(CheckoutComponent);
    const component = fixture.componentInstance;
    expect(component.showNewAddress()).toBe(false);
    store.addressesLoading.set(false);
    expect(component.showNewAddress()).toBe(true);
    store.addresses.set([{ address_line_1: '1 Street', type: AddressType.Home, id: 91 }]);
    expect(component.showNewAddress()).toBe(false);
    component.toggleNewAddress();
    expect(component.showNewAddress()).toBe(true);
    component.pickAddress(store.addresses()[0]!);
    expect(component.showNewAddress()).toBe(false);
    fixture.destroy();
  });

  it.each(['success', 'unavailable'])(
    'ignores late address save %s after a change of owner',
    (outcome) => {
      signedIn.set(true);
      const saved = new Subject<CustomerAddress>();
      createAddress.mockReturnValueOnce(saved);
      const fixture = TestBed.createComponent(CheckoutComponent);
      const component = fixture.componentInstance;
      const address = store.newAddress()!;
      component.newAddressForm.patchValue({ ...address, country_id: 1 });
      Object.defineProperty(component, 'addressForm', {
        value: () => ({ toCheckoutAddress: () => address, toPayload: () => address }),
      });
      component.deliverHere();
      expect(component.savingAddress()).toBe(true);
      generation.update((value) => value + 1);
      store.reset();
      if (outcome === 'success')
        saved.next({ address_line_1: address.address_line_1, type: AddressType.Home, id: 91 });
      else saved.error(new HttpErrorResponse({ status: 503 }));
      expect(store.addresses()).toHaveLength(0);
      expect(store.newAddress()).toBeNull();
      expect(store.step()).toBe(1);
      expect(component.savingAddress()).toBe(false);
      fixture.destroy();
    },
  );

  it.each([false, true])(
    'retries the same cycle and key after a lost start, signed in = %s',
    (authenticated) => {
      signedIn.set(authenticated);
      start.mockImplementationOnce(() => throwError(() => firstError));
      store.submit().subscribe({ error: () => undefined });
      const original = JSON.parse(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)!);
      expect(original).toMatchObject(version);
      expect(requests).toHaveLength(0);
      store.submit().subscribe({ error: () => undefined });
      expect(start).toHaveBeenCalledTimes(2);
      expect(start.mock.calls[0]).toEqual([
        version,
        original.key,
        authenticated ? undefined : guestToken,
      ]);
      expect(start.mock.calls[1]).toEqual(start.mock.calls[0]);
      expect(requests[0]?.key).toBe(original.key);
    },
  );

  it('opens the committed invoice without deleting its recovery reference on a payment error', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    firstError = new HttpErrorResponse({ status: 503, error: { errors: { invoice_id: 42 } } });
    const fixture = TestBed.createComponent(CheckoutComponent);
    fixture.componentInstance.placeOrder();
    expect(navigate).toHaveBeenCalledWith(['/checkout/confirm', 42]);
    expect(store.canRetry()).toBe(false);
    expect(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)).toContain(requests[0]!.key);
    expect(clear).not.toHaveBeenCalled();
    fixture.destroy();
  });

  it('preserves the selected reference for read-only recovery on a conflicting confirmation', () => {
    firstError = new HttpErrorResponse({
      status: 409,
      error: { errors: { code: 'idempotency_conflict' } },
    });
    store.submit().subscribe({ error: () => undefined });
    expect(store.canRetry()).toBe(false);
    expect(store.agreed()).toBe(false);
    expect(store.isInterrupted(checkout)).toBe(true);
    store.submit().subscribe();
    expect(requests).toHaveLength(1);
  });

  it('does not confirm a completed start or select a result implicitly', () => {
    start.mockReturnValueOnce(of({ ...checkout, status: 'confirmed', invoice_id: 45 }));
    store.submit().subscribe();
    expect(requests).toHaveLength(0);
    expect(store.lastResult()).toBeNull();
    expect(store.isInterrupted(checkout)).toBe(true);
  });

  it('prevents duplicate clicks and leaves a refilled cart intact after an old response', () => {
    confirmation = new Subject<CheckoutResult>();
    store.submit().subscribe();
    store.submit().subscribe();
    expect(requests).toHaveLength(1);
    cart.set({ ...cart(), purchase_cycle: crypto.randomUUID() });
    confirmation.next({ invoice: { id: 25 } } as CheckoutResult);
    expect(clear).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(store.lastResult()?.invoice.id).toBe(25);
  });

  it.each(['logout', 'guest conversion', 'replacement', 'tenant change'])(
    'ignores stale responses after %s',
    (change) => {
      confirmation = new Subject<CheckoutResult>();
      signedIn.set(change === 'logout');
      store.submit().subscribe();
      if (change === 'tenant change') scope.set('another tenant');
      else if (change === 'replacement') guestToken = 'b'.repeat(64);
      else {
        signedIn.set(!signedIn());
        generation.update((v) => v + 1);
      }
      confirmation.next({ invoice: { id: 25 } } as CheckoutResult);
      expect(store.lastResult()).toBeNull();
      expect(refresh).not.toHaveBeenCalled();
      expect(clear).not.toHaveBeenCalled();
    },
  );

  it('keeps the original request in memory when session storage is blocked', () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      store.submit().subscribe({ error: () => undefined });
      store.submit().subscribe();
      expect(requests[1]).toEqual(requests[0]);
      expect(start).toHaveBeenCalledTimes(1);
    } finally {
      blocked.mockRestore();
    }
  });

  it('shows the server-quoted payable and submits its revision and original rate', () => {
    expect(store.payable()).toBe('125.00');
    store.submit().subscribe({ error: () => undefined });
    expect(requests[0]?.payload).toMatchObject({
      ...version,
      checkout_id: checkout.checkout_id,
      quoted_shipping_cost: '40.00',
      quote_revision: 'server-quote',
    });
  });

  it('stores no address, contact, tender or authentication details during a network failure', () => {
    scope.set('jwt-secret');
    store.contactEmail.set('test@example.test');
    store.submit().subscribe({ error: () => undefined });
    const stored = sessionStorage.getItem(ATTEMPT_STORAGE_KEY)!;
    expect(stored).toContain(requests[0]!.key);
    expect(stored).not.toMatch(/Nile|example|cod|jwt-secret|01012345678/);
    expect(JSON.parse(stored)).toMatchObject({ ...version, checkout_id: checkout.checkout_id });
  });

  it('requires new agreement for a pre-commit rejection even if the price did not change', () => {
    store.agreed.set(true);
    firstError = new HttpErrorResponse({
      status: 422,
      error: { errors: { shipping_address: ['invalid'] } },
    });
    store.submit().subscribe({ error: () => undefined });
    expect(store.agreed()).toBe(false);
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
      ...version,
      tender_revision: 'e'.repeat(64),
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
    expect(store.agreed()).toBe(false);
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
    expect(requests).toHaveLength(1);
    store.agreed.set(true);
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

  it.each([29, 30, 31])(
    'uses a %i-minute reference as a hint only for its authorized candidate',
    (minutes) => {
      store.submit().subscribe({ error: () => undefined });
      const saved = JSON.parse(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)!);
      saved.savedAt = Date.now() - minutes * 60 * 1000;
      sessionStorage.setItem(ATTEMPT_STORAGE_KEY, JSON.stringify(saved));
      TestBed.resetTestingModule();
      configure();
      expect(store.canRetry()).toBe(false);
      expect(store.isInterrupted(checkout)).toBe(minutes < 30);
      expect(store.isInterrupted({ ...checkout, checkout_id: crypto.randomUUID() })).toBe(false);
      expect(store.resumedInvoiceId()).toBeNull();
      expect(requests).toHaveLength(1);
    },
  );

  it.each(['{}', 'invalid', JSON.stringify({ payload: { email: 'test@example.test' } })])(
    'does not submit malformed or legacy browser data',
    (raw) => {
      sessionStorage.setItem(ATTEMPT_STORAGE_KEY, raw);
      TestBed.resetTestingModule();
      configure();
      expect(store.isInterrupted(checkout)).toBe(false);
      expect(store.canRetry()).toBe(false);
      expect(sessionStorage.getItem(ATTEMPT_STORAGE_KEY)).toBeNull();
      expect(requests).toHaveLength(0);
    },
  );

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
