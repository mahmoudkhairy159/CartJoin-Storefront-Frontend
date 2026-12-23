import { HttpHeaders, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import { environment } from '@env/environment';
import { CartApi } from '@core/api/cart.api';
import { CheckoutApi } from '@core/api/checkout.api';
import { GuestShoppingAccess } from '@core/api/guest-shopping-access.service';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { ShoppingMeasurementStore } from './shopping-measurement.store';
import { CheckoutPayload } from '@domain/models/commerce.model';
const token = 'b'.repeat(64),
  url = (s: string) => environment.apiBaseUrl.replace(/\/$/, '') + '/' + s;
const identity = {
  resolve: (path: string, headers?: Record<string, string> | HttpHeaders) =>
    of({
      path,
      headers: headers instanceof HttpHeaders ? headers : new HttpHeaders(headers ?? {}),
    }),
};
describe('Measurement never becomes commerce authorization or a global header', () => {
  function setup() {
    const measurement = { headers: () => ({ 'X-Shopping-Journey': token }) };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: GuestShoppingAccess, useValue: identity },
        { provide: ShoppingMeasurementStore, useValue: measurement },
      ],
    });
    return {
      http: TestBed.inject(HttpTestingController),
      cart: TestBed.inject(CartApi),
      checkout: TestBed.inject(CheckoutApi),
    };
  }
  it('adds a capability only to actual cart add/update requests, never reads/removals/coupons', () => {
    const { http, cart } = setup();
    cart.addItem(7, 2).subscribe();
    const add = http.expectOne(url('cart/items'));
    expect(add.request.headers.get('X-Shopping-Journey')).toBe(token);
    expect(add.request.body).toEqual({ variant_id: 7, quantity: 2 });
    add.flush({ data: { item: {} } });
    const get = http.expectOne(url('cart'));
    expect(get.request.headers.has('X-Shopping-Journey')).toBe(false);
    get.flush({ data: undefined });
    cart.updateItem(1, 3).subscribe();
    const put = http.expectOne(url('cart/items/1'));
    expect(put.request.headers.get('X-Shopping-Journey')).toBe(token);
    put.flush({ data: { item: {} } });
    http.expectOne(url('cart')).flush({ data: undefined });
    cart.removeItem(1).subscribe();
    const remove = http.expectOne(url('cart/items/1'));
    expect(remove.request.headers.has('X-Shopping-Journey')).toBe(false);
    remove.flush({ data: null });
    http.expectOne(url('cart')).flush({ data: undefined });
    cart.applyCoupon('TEST').subscribe();
    const coupon = http.expectOne(url('cart/coupon'));
    expect(coupon.request.headers.has('X-Shopping-Journey')).toBe(false);
    coupon.flush({ data: undefined });
    http.verify();
  });
  it('preserves checkout idempotency and the original guest proof without changing its body', () => {
    const { http, checkout } = setup();
    const payload: CheckoutPayload = {
      checkout_id: crypto.randomUUID(),
      purchase_cycle: crypto.randomUUID(),
      basket_version: 1,
      quote_revision: 'a'.repeat(64),
      tender_revision: 'b'.repeat(64),
      shipping_method_id: 1,
      payment_method: 'cod',
      shipping_address: {
        first_name: 'Test',
        last_name: 'Customer',
        phone: '01000000000',
        address_line_1: 'Test street',
        city: 'Cairo',
        state: 'Cairo',
        country: 'EG',
      },
    };
    checkout.checkout(payload, 'checkout-retry-key', 'original-guest-proof').subscribe();
    const req = http.expectOne(url('guest/checkout'));
    expect(req.request.headers.get('Idempotency-Key')).toBe('checkout-retry-key');
    expect(req.request.headers.get('X-Guest-Token')).toBe('original-guest-proof');
    expect(req.request.headers.get('X-Shopping-Journey')).toBe(token);
    expect(req.request.body).toEqual(payload);
    req.flush({ data: undefined });
    http.verify();
  });
  it('does not wait for optional capability validation after a successful real guest merge', () => {
    const validation = new Subject<void>();
    const measurement = {
      prepareVerifiedMerge: vi.fn().mockReturnValue({ 'X-Shopping-Journey': token }),
      completeVerifiedMerge: vi.fn().mockReturnValue(validation),
      cancelVerifiedMerge: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ShoppingMeasurementStore, useValue: measurement },
        { provide: SessionStore, useValue: { isAuthenticated: () => true } },
        {
          provide: TokenStorage,
          useValue: { readGuest: () => ({ token: 'verified-guest-proof' }) },
        },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    let complete = false;
    TestBed.inject(GuestShoppingAccess)
      .merge()
      .subscribe(() => (complete = true));
    const req = http.expectOne(url('cart/merge-guest'));
    expect(req.request.headers.get('X-Guest-Token')).toBe('verified-guest-proof');
    expect(req.request.headers.get('X-Shopping-Journey')).toBe(token);
    expect(req.request.body).toEqual({});
    req.flush({ data: {} });
    expect(complete).toBe(true);
    expect(measurement.completeVerifiedMerge).toHaveBeenCalledTimes(1);
    validation.complete();
    http.verify();
  });
});
