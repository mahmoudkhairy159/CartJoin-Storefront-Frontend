import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { Observable, Subject, of } from 'rxjs';

import { CartApi } from '@core/api/cart.api';
import { MoneyApi } from '@core/api/money.api';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { CartStore } from '@core/state/cart.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { Cart } from '@domain/models/commerce.model';
import { CheckoutStore } from '../checkout/checkout.store';
import { CartComponent } from './cart.component';

describe('Cart loyalty redemption key', () => {
  let applyLoyaltyCalls: { points: number; checksum: string; key: string }[];
  let attempts: Subject<Cart>[];

  beforeEach(() => {
    applyLoyaltyCalls = [];
    attempts = [];
    const cart = signal<Partial<Cart> | null>({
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
        { provide: WishlistStore, useValue: { has: () => false, toggle: () => undefined } },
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
