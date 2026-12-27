import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { defer, Observable, of } from 'rxjs';

import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { CartStore } from '@core/state/cart.store';
import { PurchaseAvailabilityStore } from '@core/state/purchase-availability.store';
import { CheckoutSummary } from '@domain/models/commerce.model';
import { environment } from '@env/environment';
import { CheckoutRecoveryComponent } from './checkout-recovery.component';
import { CheckoutStore } from './checkout.store';
import { CheckoutConfirmComponent } from './confirm/checkout-confirm.component';

const reference = { purchase_cycle: crypto.randomUUID(), basket_version: 12 };
const history = [101, 102].map((id): CheckoutSummary => ({
  checkout_id: crypto.randomUUID(),
  purchase_cycle: crypto.randomUUID(),
  basket_version: 2,
  invoice_id: id,
  invoice_number: 'INV-' + id,
  order_ids: [id * 10],
  status: 'confirmed',
  created_at: '2026-10-31',
  expires_at: null,
  grand_total: '300.00',
  currency: 'EGP',
  can_retry: false,
  payment_status: 'pending',
}));
const guest = 'a'.repeat(64);
const base = environment.apiBaseUrl;

describe('Authorized checkout choices', () => {
  function setup(asGuest = false) {
    const signedIn = signal(!asGuest);
    const generation = signal(0);
    const scope = signal('tenant-one');
    const refresh = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideTranslateService(),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ invoiceId: '101' }) } },
        },
        {
          provide: SessionStore,
          useValue: { generation, isAuthenticated: signedIn, customer: signal(null) },
        },
        { provide: PurchaseAvailabilityStore, useValue: { scope, paused: signal(false) } },
        {
          provide: CartStore,
          useValue: {
            items: signal([]),
            refresh,
            cart: signal(null),
            append: (factory: () => Observable<unknown>) => defer(factory),
            reload: () => of({ ...reference, items: [{}] }),
          },
        },
      ],
    });
    const storage = TestBed.inject(TokenStorage);
    if (asGuest)
      storage.writeGuest({ token: guest, expires_at: new Date(Date.now() + 60000).toISOString() });
    const fixture = TestBed.createComponent(CheckoutRecoveryComponent);
    return {
      fixture,
      storage,
      scope,
      generation,
      refresh,
      http: TestBed.inject(HttpTestingController),
      root: fixture.nativeElement as HTMLElement,
      store: TestBed.inject(CheckoutStore),
    };
  }

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  it.each([true, false])(
    'lists all choices after browser storage loss without placing or paying (guest = %s)',
    async (asGuest) => {
      const { fixture, root, http } = setup(asGuest);
      await fixture.whenStable();
      const lookup = http.expectOne(base + (asGuest ? '/guest' : '') + '/checkout/recover');
      expect(lookup.request.method).toBe('GET');
      expect(lookup.request.headers.get('X-Guest-Token')).toBe(asGuest ? guest : null);
      lookup.flush({ data: { ...reference, checkouts: history } });
      await fixture.whenStable();
      expect(root.textContent).toContain('INV-101');
      expect(root.textContent).toContain('INV-102');
      expect(root.textContent).not.toContain('checkout.paymentReturn.retryPayment');
      expect(root.querySelectorAll('a[href*="payment-return"]')).toHaveLength(2);
      http.expectNone((req) => req.method !== 'GET');
    },
  );

  it('checks eligibility and waits for an explicit retry before resuming one payment', async () => {
    const { fixture, root, http } = setup();
    await fixture.whenStable();
    http.expectOne(base + '/checkout/recover').flush({
      data: { ...reference, checkouts: [{ ...history[0], can_retry: true }, history[1]] },
    });
    await fixture.whenStable();
    expect(root.textContent).not.toContain('checkout.paymentReturn.retryPayment');
    const eligibility = http.expectOne(base + '/invoices/101/payment-action');
    expect(eligibility.request.method).toBe('GET');
    eligibility.flush({ data: { state: 'ready', provider: 'paymob' } });
    await fixture.whenStable();
    http.expectNone((req) => req.method !== 'GET');
    const retry = [...root.querySelectorAll('button')].find((el) =>
      el.textContent.includes('checkout.paymentReturn.retryPayment'),
    )!;
    retry.click();
    retry.click();
    const request = http.expectOne(base + '/invoices/101/resume-payment');
    expect(request.request.method).toBe('POST');
    request.flush({ data: { state: 'reconciling' } });
    await fixture.whenStable();
    expect(root.textContent).not.toContain('checkout.paymentReturn.retryPayment');
    expect(root.textContent).toContain('account.paymentReconciling');
  });

  it('gives each payment selector its own label when several invoices are eligible', async () => {
    const { fixture, root, http } = setup();
    await fixture.whenStable();
    http.expectOne(base + '/checkout/recover').flush({
      data: { ...reference, checkouts: history.map((item) => ({ ...item, can_retry: true })) },
    });
    await fixture.whenStable();
    for (const invoice of history) {
      http
        .expectOne(base + '/invoices/' + invoice.invoice_id + '/payment-action')
        .flush({ data: { state: 'ready', provider: null } });
    }
    await fixture.whenStable();
    for (const request of http.match(base + '/payment/methods')) request.flush({ data: [] });
    await fixture.whenStable();
    const selectors = [...root.querySelectorAll('select')];
    expect(new Set(selectors.map((selector) => selector.id)).size).toBe(2);
    for (const selector of selectors) expect(selector.labels?.length).toBe(1);
  });

  it('reports review when the fresh payment action supersedes an older retry offer', async () => {
    const { fixture, root, http } = setup();
    await fixture.whenStable();
    http.expectOne(base + '/checkout/recover').flush({
      data: { ...reference, checkouts: [{ ...history[0], can_retry: true }] },
    });
    await fixture.whenStable();
    http.expectOne(base + '/invoices/101/payment-action').flush({
      data: { state: 'reconciling', reason_code: 'payment-review' },
    });
    await fixture.whenStable();
    expect(root.textContent).toContain('checkoutRecovery.review');
    expect(root.textContent).not.toContain('checkout.paymentReturn.retryPayment');
    http.expectNone((req) => req.method !== 'GET');
  });

  it('binds an eligible guest retry to the selected invoice and rechecks after one POST', async () => {
    const { fixture, root, http } = setup(true);
    await fixture.whenStable();
    const eligible = { ...history[1], payment_status: null, can_retry: true };
    const recent = { ...reference, checkouts: [history[0], eligible] };
    http.expectOne(base + '/guest/checkout/recover').flush({ data: recent });
    await fixture.whenStable();
    http.expectNone((req) => req.method !== 'GET');
    const retry = [...root.querySelectorAll('button')].find((el) =>
      el.textContent.includes('checkout.paymentReturn.retryPayment'),
    )!;
    expect(retry).toBeTruthy();
    retry.click();
    retry.click();
    const request = http.expectOne(base + '/guest/invoices/102/resume-payment');
    expect(request.request.method).toBe('POST');
    expect(request.request.headers.get('X-Guest-Token')).toBe(guest);
    request.flush({ data: { state: 'reconciling' } });
    await fixture.whenStable();
    http.expectOne(base + '/guest/checkout/recover').flush({
      data: {
        ...reference,
        checkouts: [{ ...eligible, payment_status: 'review', can_retry: false }],
      },
    });
    await fixture.whenStable();
    expect(root.textContent).toContain('checkoutRecovery.review');
    expect(root.textContent).not.toContain('checkout.paymentReturn.retryPayment');
  });

  it('requires a fresh review after a double-click on Buy again', async () => {
    const { fixture, root, http, store, refresh } = setup();
    await fixture.whenStable();
    http
      .expectOne(base + '/checkout/recover')
      .flush({ data: { ...reference, checkouts: history } });
    await fixture.whenStable();
    store.agreed.set(true);
    store.goTo(4);
    const repeat = root.querySelector('app-buy-again button') as HTMLButtonElement;
    repeat.click();
    repeat.click();
    const call = http.expectOne(base + '/checkout/' + history[0]!.checkout_id + '/buy-again');
    expect(call.request.body).toEqual(reference);
    expect(call.request.headers.get('Idempotency-Key')).toBeTruthy();
    call.flush({ data: { purchase_cycle: crypto.randomUUID(), basket_version: 1, items: [{}] } });
    expect(store.agreed()).toBe(false);
    expect(store.step()).toBe(1);
    expect(refresh).toHaveBeenCalledOnce();
    http.expectNone((req) => req.method === 'POST');
  });

  it('requires explicit restart on expiry and never confirms using the old quote', async () => {
    const { fixture, root, http, store } = setup();
    const expired = { ...history[0], ...reference, status: 'expired', invoice_id: null };
    await fixture.whenStable();
    http
      .expectOne(base + '/checkout/recover')
      .flush({ data: { ...reference, checkouts: [expired] } });
    await fixture.whenStable();
    http.expectNone((req) => req.method !== 'GET');
    const button = [...root.querySelectorAll('button')].find((el) =>
      el.textContent.includes('checkoutRecovery.restart'),
    );
    expect(button).toBeTruthy();
    button!.click();
    const req = http.expectOne(base + '/checkout/start');
    expect(req.request.body).toEqual({ ...reference, restart: true });
    req.flush({ data: { ...expired, status: 'open', purchase_cycle: crypto.randomUUID() } });
    expect(store.agreed()).toBe(false);
    expect(store.step()).toBe(1);
    http.expectNone((req) => req.method === 'POST');
  });

  it('discards stale guest recovery results and does not replace missing proof', async () => {
    const { fixture, root, http, storage } = setup(true);
    await fixture.whenStable();
    const lookup = http.expectOne(base + '/guest/checkout/recover');
    storage.clearGuest();
    lookup.flush({ data: { ...reference, checkouts: history } });
    await fixture.whenStable();
    expect(root.textContent).not.toContain('INV-101');
    expect(root.querySelector('a[href="/track"]')).not.toBeNull();
    http.expectNone((req) => req.method !== 'GET');
  });

  for (const count of [1, 2]) {
    it('chooses confirmation text for ' + count + ' order(s)', async () => {
      const { fixture, http } = setup(true);
      fixture.destroy();
      const confirm = TestBed.createComponent(CheckoutConfirmComponent);
      http.expectOne(base + '/guest/invoices/101').flush({
        data: { id: 101, invoice_number: 'INV-101', orders_count: count, status: 1 },
      });
      await confirm.whenStable();
      expect(confirm.nativeElement.querySelector('.body').textContent.trim()).toBe(
        count === 1 ? 'checkout.confirmSingleOrder' : 'checkout.confirmBody',
      );
    });
  }

  it('separates vendor names on a mixed-language invoice without corrupting the text', async () => {
    const { fixture, http } = setup(true);
    fixture.destroy();
    const confirm = TestBed.createComponent(CheckoutConfirmComponent);
    http.expectOne(base + '/guest/invoices/101').flush({
      data: {
        id: 101,
        invoice_number: 'INV-101',
        status: 1,
        orders: [
          { id: 1, order_number: 'CJ-1', vendor: { name: 'North' } },
          { id: 2, order_number: 'CJ-2', vendor: { name: 'الشرق' } },
        ],
      },
    });
    await confirm.whenStable();
    expect(confirm.nativeElement.querySelector('.kpi span').textContent.trim()).toBe('North · الشرق');
  });

  it('does not render a guest invoice returned after a proof change', async () => {
    const { fixture, storage, http } = setup(true);
    fixture.destroy();
    const confirm = TestBed.createComponent(CheckoutConfirmComponent);
    const lookup = http.expectOne(base + '/guest/invoices/101');
    storage.clearGuest();
    lookup.flush({ data: { id: 101, invoice_number: 'INV-101' } });
    await confirm.whenStable();
    expect(confirm.componentInstance.invoice()).toBeNull();
    expect(confirm.nativeElement.textContent).not.toContain('INV-101');
    expect(confirm.nativeElement.querySelector('a[href="/track"]')).toBeTruthy();
  });

  it('requires an explicit choice before resuming and re-checks the selected checkout', async () => {
    const { fixture, root, http, store } = setup(true);
    const open = { ...history[0], ...reference, status: 'open', invoice_id: null };
    await fixture.whenStable();
    http
      .expectOne(base + '/guest/checkout/recover')
      .flush({ data: { ...reference, checkouts: [open, history[1]] } });
    await fixture.whenStable();
    http.expectNone(() => true);
    const button = [...root.querySelectorAll('button')].find((el) =>
      el.textContent.includes('checkoutRecovery.resume'),
    );
    expect(button).toBeTruthy();
    button!.click();
    const lookup = http.expectOne(base + '/guest/checkout/' + open.checkout_id);
    expect(lookup.request.method).toBe('GET');
    expect(lookup.request.headers.get('X-Guest-Token')).toBe(guest);
    lookup.flush({ data: open });
    expect(store.agreed()).toBe(false);
    http.expectNone((req) => req.method === 'POST');
  });

  it('discards previous choices across tenant changes and sign-out', async () => {
    const { fixture, root, http, scope, generation } = setup();
    await fixture.whenStable();
    http
      .expectOne(base + '/checkout/recover')
      .flush({ data: { ...reference, checkouts: history } });
    await fixture.whenStable();
    expect(root.textContent).toContain('INV-101');
    scope.set('tenant-two');
    await fixture.whenStable();
    expect(root.textContent).not.toContain('INV-101');
    const stale = http.expectOne(base + '/checkout/recover');
    generation.set(1);
    stale.flush({ data: { ...reference, checkouts: history } });
    await fixture.whenStable();
    http.expectOne(base + '/checkout/recover').flush({ data: { ...reference, checkouts: [] } });
    await fixture.whenStable();
    expect(root.textContent).not.toContain('INV-101');
  });
});
