import { HttpErrorResponse } from '@angular/common/http';
import { signal, WritableSignal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { Observable, Subject, of } from 'rxjs';

import { CartApi } from '@core/api/cart.api';
import { MoneyApi } from '@core/api/money.api';
import { WishlistApi } from '@core/api/wishlist.api';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { CartStore } from '@core/state/cart.store';
import { FeatureAccessStore } from '@core/state/feature-access.store';
import { Cart, CartItem, Wishlist } from '@domain/models/commerce.model';
import { CheckoutStore } from '../checkout/checkout.store';
import { CartComponent } from './cart.component';

describe('Cart shipping and loyalty redemption', () => {
  let cart: WritableSignal<Partial<Cart> | null>;
  const items = signal<unknown[]>([]);
  let applyLoyaltyCalls: { points: number; checksum: string; key: string }[];
  let attempts: Subject<Cart>[];

  beforeEach(() => {
    applyLoyaltyCalls = [];
    attempts = [];
    items.set([]);
    cart = signal<Partial<Cart> | null>({
      id: 11,
      currency: 'EGP',
      grand_total: '100.00',
      items: [],
      items_count: 0,
      subtotal: '100.00',
      discount_total: '0.00',
      tax_total: '0.00',
      shipping_total: '0.00',
    });
    TestBed.configureTestingModule({
      imports: [CartComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        { provide: SessionStore, useValue: { isAuthenticated: signal(false) } },
        {
          provide: CheckoutStore,
          useValue: { canRetry: signal(false), resumedInvoiceId: signal(null) },
        },
        {
          provide: CartStore,
          useValue: {
            cart,
            vendorGroups: signal([]),
            items,
            loading: signal(false),
            purchasesPaused: signal(false),
            refreshPurchaseAvailability: () => undefined,
            refresh: () => undefined,
            apply: (mutation: Observable<Cart | undefined>) => mutation,
            setQuantity: () => of(undefined),
            remove: () => undefined,
          },
        },
        // Never emits: the component's own loyalty sync must not fight the values the test pins.
        { provide: MoneyApi, useValue: { loyaltyAccount: () => new Subject<never>() } },
        { provide: ToastService, useValue: { show: () => undefined } },
        {
          provide: CartApi,
          useValue: {
            walletPreview: () => of(undefined),
            loyaltyPreview: () => of(undefined),
            removeLoyalty: () => of(undefined),
            applyLoyalty: (points: number, checksum: string, key: string) => {
              applyLoyaltyCalls.push({ points, checksum, key });
              const attempt = new Subject<Cart>();
              attempts.push(attempt);
              return attempt.asObservable();
            },
          },
        },
      ],
    });
  });

  describe('cart line actions', () => {
    function render({ allowed = true, saved = false, guest = false } = {}) {
      const item = {
        id: 42,
        product: { id: 2, name: 'Cup', slug: 'cup' },
        variant: { id: 7 },
        quantity: 1,
        unit_price: '10.00',
        line_total: '10.00',
        is_available: true,
      } as CartItem;
      items.set([item]);
      cart.update((current) => ({ ...current, items: [item] }));
      const scope = signal(guest ? null : 'buyer');
      const response = new Subject<Wishlist>();
      const quantity = new Subject<Cart>();
      const update = vi.fn(() => quantity);
      const remove = vi.fn();
      const add = vi.fn(() => response);
      const get = vi.fn(() => of({ items: [], variant_ids: saved ? [7] : [] }));
      const show = vi.fn();
      TestBed.overrideProvider(SessionStore, { useValue: { isAuthenticated: () => !!scope() } });
      TestBed.overrideProvider(CartStore, {
        useValue: {
          cart,
          items,
          vendorGroups: () => [{ vendorName: 'Maker', items: items() }],
          loading: () => false,
          purchasesPaused: () => false,
          refresh: vi.fn(),
          setQuantity: update,
          remove,
        },
      });
      TestBed.overrideProvider(ToastService, { useValue: { show } });
      TestBed.overrideProvider(PreferencesStore, {
        useValue: { language: () => 'en', currencyId: () => null },
      });
      TestBed.overrideProvider(FeatureAccessStore, {
        useValue: {
          scope,
          isAvailable: () => allowed,
          refreshAfterDenial: vi.fn(),
          messageKey: () => (allowed ? null : 'featureAccess.wishlistUnavailable'),
        },
      });
      TestBed.overrideProvider(WishlistApi, { useValue: { add, get } });
      const fixture = TestBed.createComponent(CartComponent);
      fixture.detectChanges();
      const controls: HTMLElement = fixture.nativeElement.querySelector('.line .ctl');
      const [minus, plus, discard, save] = controls.querySelectorAll('button');
      return {
        item,
        fixture,
        controls,
        plus,
        minus,
        discard,
        save,
        scope,
        response,
        quantity,
        update,
        remove,
        add,
        get,
        show,
      };
    }

    it('keeps the last confirmed quantity and prevents conflicting actions during a change', () => {
      const { fixture, controls, plus, minus, save, discard, quantity, update, remove, add, show } =
        render();
      plus!.focus();
      for (const button of [plus, plus, minus, discard, save]) button!.click();
      fixture.detectChanges();
      expect(update).toHaveBeenCalledOnce();
      expect(add).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(controls.getAttribute('aria-busy')).toBe('true');
      expect(document.activeElement).toBe(plus);
      expect(controls.querySelector('.qty span')?.textContent?.trim()).toBe('1');
      quantity.error(new HttpErrorResponse({ status: 422 }));
      fixture.detectChanges();
      expect(controls.getAttribute('aria-busy')).not.toBe('true');
      expect(show).toHaveBeenCalledWith('cart.quantityFailed', { tone: 'danger' });
      minus!.click();
      expect(remove).toHaveBeenCalledOnce();
    });

    it('removes once only after the server confirms this variant', () => {
      const { item, save, add, remove, response } = render();
      save!.click();
      save!.click();
      expect(add).toHaveBeenCalledExactlyOnceWith(7);
      expect(remove).not.toHaveBeenCalled();
      response.next({ items: [], variant_ids: [7] });
      response.complete();
      expect(remove).toHaveBeenCalledExactlyOnceWith(item, 'wishlist.saved');
    });

    it('moves focus to the stable cart region before removing the final focused line', () => {
      const { fixture, save, response } = render();
      save!.focus();
      save!.click();
      response.next({ items: [], variant_ids: [7] });
      expect(document.activeElement).toBe(fixture.nativeElement);
    });

    it('respects focus moved to another control during a save', () => {
      const { fixture, save, response } = render();
      save!.focus();
      save!.click();
      const link: HTMLAnchorElement = fixture.nativeElement.querySelector('.back');
      link.focus();
      response.next({ items: [], variant_ids: [7] });
      expect(document.activeElement).toBe(link);
    });

    it('moves keyboard focus to the next product when removing a line', () => {
      const { fixture, item, discard } = render();
      items.set([item, { ...item, id: 87 }]);
      fixture.detectChanges();
      discard!.focus();
      discard!.click();
      expect(document.activeElement).toBe(fixture.nativeElement.querySelectorAll('.line h3 a')[1]);
    });

    it.each(['rejected', 'missing', 'session', 'quantity', 'cycle', 'destroyed'])(
      'keeps the basket after a %s change while saving',
      (reason) => {
        const { save, response, scope, remove, fixture, item } = render();
        save!.click();
        if (reason === 'session') scope.set('another-buyer');
        if (reason === 'quantity') items.set([{ ...item, quantity: 2 }]);
        if (reason === 'cycle') cart.update((value) => ({ ...value, purchase_cycle: 'new' }));
        if (reason === 'destroyed') fixture.destroy();
        if (reason === 'rejected') response.error(new HttpErrorResponse({ status: 422 }));
        else response.next({ items: [], variant_ids: [reason === 'missing' ? 8 : 7] });
        response.complete();
        expect(remove).not.toHaveBeenCalled();
      },
    );

    it.each([{ allowed: false }, { guest: true }])('preserves a restricted basket %j', (data) => {
      const { save, add, remove } = render(data);
      save!.click();
      expect(add).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    it('rechecks a saved variant without adding it or toggling it off', () => {
      const { save, add, remove, get } = render({ allowed: false, saved: true });
      get.mockClear();
      save!.click();
      expect(get).toHaveBeenCalledOnce();
      expect(add).not.toHaveBeenCalled();
      expect(remove).toHaveBeenCalledOnce();
    });
  });

  it('only promises a shipping discount for a valid, explicit store threshold', () => {
    items.set([{}]);
    const fixture = TestBed.createComponent(CartComponent);
    const progress = () => fixture.nativeElement.querySelector('[role="progressbar"]');
    for (const value of [undefined, null, '', '0.00', 'oops', '100 EGP', '-10.00']) {
      cart.update((valueBefore) => ({ ...valueBefore, free_shipping_threshold: value }));
      fixture.detectChanges();
      expect(progress()).toBeNull();
    }
    cart.update((initial) => ({ ...initial, free_shipping_threshold: '200.00' }));
    fixture.detectChanges();
    expect(progress().getAttribute('aria-valuenow')).toBe('50');
    expect(fixture.componentInstance.remainingForFree()).toBe('100.00');
    cart.update((initial) => ({ ...initial, subtotal: '200.00' }));
    fixture.detectChanges();
    expect(progress().getAttribute('aria-valuenow')).toBe('100');
    expect(fixture.componentInstance.freeShipping()).toBe(true);
    cart.update((initial) => ({ ...initial, free_shipping_threshold: null }));
    fixture.detectChanges();
    expect(progress()).toBeNull();
  });

  it('reuses one key across retries of the same attempt and resets it after success or input change', () => {
    const component = TestBed.createComponent(CartComponent).componentRef.instance;
    component.loyaltyPoints.set(500);
    component.loyaltyPreview.set({
      requested_points: 500,
      applicable_points: 500,
      applicable_value: '50.00',
      policy_checksum: 'checksum-a',
      payable_remainder: '50.00',
    });

    component.toggleLoyalty();
    attempts[0]!.error(new Error('network'));
    component.toggleLoyalty();

    expect(applyLoyaltyCalls).toHaveLength(2);
    expect(applyLoyaltyCalls[0]!.key).toBe(applyLoyaltyCalls[1]!.key);
    expect(applyLoyaltyCalls[1]!.key).toMatch(/^[0-9a-f-]{36}$/i);

    attempts[1]!.next({
      items: [],
      items_count: 0,
      subtotal: '50.00',
      discount_total: '0.00',
      tax_total: '0.00',
      shipping_total: '0.00',
      grand_total: '50.00',
      currency: 'EGP',
    });
    attempts[1]!.complete();
    component.toggleLoyalty();
    expect(applyLoyaltyCalls[2]!.key).not.toBe(applyLoyaltyCalls[1]!.key);

    component.loyaltyPoints.set(300);
    component.loyaltyPreview.set({
      requested_points: 300,
      applicable_points: 300,
      applicable_value: '30.00',
      policy_checksum: 'checksum-b',
      payable_remainder: '70.00',
    });
    attempts[2]!.complete();
    component.toggleLoyalty();
    expect(applyLoyaltyCalls[3]!.key).not.toBe(applyLoyaltyCalls[2]!.key);
    expect(applyLoyaltyCalls[3]).toMatchObject({ points: 300, checksum: 'checksum-b' });
  });
});

describe('Cart gift card amount guard', () => {
  let applyGiftCardCalls: { code: string; amount?: string }[];

  function configureCart(overrides: Partial<Cart> = {}): CartComponent {
    applyGiftCardCalls = [];
    const cart = signal<Partial<Cart> | null>({
      id: 11,
      currency: 'EGP',
      currency_id: 1,
      grand_total: '100.00',
      items: [],
      items_count: 0,
      subtotal: '100.00',
      discount_total: '0.00',
      tax_total: '0.00',
      shipping_total: '0.00',
      ...overrides,
    });
    TestBed.configureTestingModule({
      imports: [CartComponent],
      providers: [
        provideTranslateService(),
        { provide: SessionStore, useValue: { isAuthenticated: signal(false) } },
        {
          provide: CheckoutStore,
          useValue: { canRetry: signal(false), resumedInvoiceId: signal(null) },
        },
        {
          provide: CartStore,
          useValue: {
            cart,
            vendorGroups: signal([]),
            items: signal([]),
            loading: signal(false),
            purchasesPaused: signal(false),
            refreshPurchaseAvailability: () => undefined,
            refresh: () => undefined,
            apply: (mutation: Observable<Cart | undefined>) => mutation,
            setQuantity: () => of(undefined),
            remove: () => undefined,
          },
        },
        { provide: MoneyApi, useValue: { loyaltyAccount: () => new Subject<never>() } },
        { provide: ToastService, useValue: { show: () => undefined } },
        {
          provide: CartApi,
          useValue: {
            walletPreview: () => of(undefined),
            loyaltyPreview: () => of(undefined),
            applyGiftCard: (code: string, amount?: string) => {
              applyGiftCardCalls.push({ code, amount });
              return of(cart());
            },
          },
        },
      ],
    });
    return TestBed.createComponent(CartComponent).componentRef.instance;
  }

  it('blocks invalid or over-remaining amounts and sends the decimal string', () => {
    const component = configureCart();
    component.giftCardControl.setValue('GIFT-2026-0001');

    // Nothing typed: no call at all.
    component.applyGiftCard();
    expect(applyGiftCardCalls).toHaveLength(0);

    // Over the remaining payable (100.00, no other tenders): blocked, marked touched.
    component.giftCardAmountControl.setValue('150.00');
    component.applyGiftCard();
    expect(applyGiftCardCalls).toHaveLength(0);
    expect(component.giftCardAmountControl.touched).toBe(true);

    // Not a decimal: blocked too.
    component.giftCardAmountControl.setValue('12,5');
    component.applyGiftCard();
    expect(applyGiftCardCalls).toHaveLength(0);

    // A valid partial amount goes out as an exact 2-decimal string.
    component.giftCardAmountControl.setValue('12.5');
    component.applyGiftCard();
    expect(applyGiftCardCalls).toEqual([{ code: 'GIFT-2026-0001', amount: '12.50' }]);
  });

  it('blocks amounts above the remaining payable when tenders already cover part of the cart', () => {
    const component = configureCart({
      wallet_tender_total: '40.00',
      loyalty_discount_total: '20.00',
      gift_card_total: '30.00',
    });
    component.giftCardControl.setValue('GIFT-2026-0002');

    // Remaining payable is 100 − 40 − 20 − 30 = 10.00.
    component.giftCardAmountControl.setValue('10.01');
    component.applyGiftCard();
    expect(applyGiftCardCalls).toHaveLength(0);

    component.giftCardAmountControl.setValue('10');
    component.applyGiftCard();
    expect(applyGiftCardCalls).toEqual([{ code: 'GIFT-2026-0002', amount: '10.00' }]);
  });
});
