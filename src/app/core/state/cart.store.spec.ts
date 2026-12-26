import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';

import { CartApi } from '@core/api/cart.api';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { Cart, CartItem } from '@domain/models/commerce.model';
import { CartStore } from './cart.store';
import { PurchaseAvailabilityStore } from './purchase-availability.store';

describe('Cart ownership and response ordering', () => {
  const basket = (purchase_cycle: string, basket_version: number): Cart =>
    ({ purchase_cycle, basket_version, items: [] }) as unknown as Cart;

  function setupOrdering() {
    const original = basket('A', 1);
    const get = vi.fn(() => of(original));
    TestBed.configureTestingModule({
      providers: [
        { provide: PreferencesStore, useValue: { language: () => 'en', currencyId: () => null } },
        { provide: SessionStore, useValue: { isAuthenticated: () => true } },
        { provide: CartApi, useValue: { get } },
        {
          provide: PurchaseAvailabilityStore,
          useValue: { paused: signal(false), scope: () => 'buyer' },
        },
      ],
    });
    const store = TestBed.inject(CartStore);
    TestBed.tick();
    const earlier = new Subject<Cart>();
    const applied = vi.fn();
    store.apply(earlier).subscribe(applied);
    return { store, earlier, applied, get };
  }

  it.each([
    ['A', 3, 2],
    ['B', 1, 9],
  ] as const)(
    'keeps cycle %s at version %i after delayed mutation A/%i',
    (cycle, version, stale) => {
      const { store, earlier, applied, get } = setupOrdering();
      const latest = basket(cycle, version);
      get.mockReturnValue(of(latest));
      store.apply(of(latest)).subscribe();
      earlier.next(basket('A', stale));
      earlier.complete();
      expect(store.cart()).toBe(latest);
      expect(applied).not.toHaveBeenCalled();
    },
  );

  it('accepts the newest server version even when its request started first', () => {
    const { store, earlier, applied } = setupOrdering();
    store.apply(of(basket('A', 2))).subscribe();
    earlier.next(basket('A', 3));
    earlier.complete();
    expect(store.cart()?.basket_version).toBe(3);
    expect(applied).toHaveBeenCalledOnce();
  });

  it('offers Undo with the saved variant and quantity only after a confirmed removal', () => {
    const { store } = setupOrdering();
    const pending = new Subject<Cart>();
    const item = { id: 1, variant: { id: 7 }, quantity: 3 } as CartItem;
    store.apply(of({ ...basket('A', 2), items: [item] })).subscribe();
    const api = TestBed.inject(CartApi);
    api.removeItem = () => pending;
    api.addItem = vi.fn(() => of(basket('A', 4)));
    const toast = TestBed.inject(ToastService);
    store.remove(item, 'wishlist.saved');
    expect(toast.current()).toBeNull();
    pending.next(basket('A', 3));
    pending.complete();
    expect(toast.current()?.message).toBe('wishlist.saved');
    toast.current()?.undo?.();
    expect(api.addItem).toHaveBeenCalledExactlyOnceWith(7, 3);
    toast.dismiss();
  });

  it.each([true, false])(
    'reads back an uncertain transfer without offering Undo (item retained = %s)',
    (retained) => {
      const { store, get } = setupOrdering();
      const item = { id: 1, variant: { id: 7 }, quantity: 3 } as CartItem;
      const initial = { ...basket('A', 2), items: [item] };
      store.apply(of(initial)).subscribe();
      const pending = new Subject<Cart>();
      TestBed.inject(CartApi).removeItem = () => pending;
      const actual = retained ? initial : basket('A', 3);
      get.mockClear().mockReturnValue(of(actual));
      store.remove(item, 'wishlist.saved');
      pending.error(new Error('unconfirmed removal'));
      expect(get).toHaveBeenCalledOnce();
      expect(store.cart()).toBe(actual);
      const toast = TestBed.inject(ToastService);
      expect(toast.current()?.message).toBe('cart.savedCheckCart');
      expect(toast.current()?.undo).toBeUndefined();
      toast.dismiss();
    },
  );

  it('does not offer Undo if the removal response still contains the line', () => {
    const { store } = setupOrdering();
    const item = { id: 1 } as CartItem;
    const retained = { ...basket('A', 2), items: [item] };
    store.apply(of(retained)).subscribe();
    TestBed.inject(CartApi).removeItem = () => of(retained);
    store.remove(item);
    const toast = TestBed.inject(ToastService);
    expect(toast.current()?.message).toBe('cart.removeFailed');
    expect(toast.current()?.undo).toBeUndefined();
    toast.dismiss();
  });

  it('does not restore a stale optimistic removal after a newer cart arrived', () => {
    const { store, get } = setupOrdering();
    const pending = new Subject<Cart>();
    TestBed.inject(CartApi).removeItem = () => pending;
    store.remove({ id: 1 } as CartItem);
    const latest = basket('B', 1);
    get.mockReturnValue(of(latest));
    store.apply(of(latest)).subscribe();
    pending.error(new Error('lost response'));
    expect(store.cart()).toBe(latest);
  });
  it('discards a guest mutation response after the session is replaced in another tab', () => {
    const response = new Subject<Cart>();
    const guestRevision = signal(1);
    const basket = (id: number) => ({ purchase_cycle: String(id), items: [] }) as unknown as Cart;
    TestBed.configureTestingModule({
      providers: [
        { provide: PreferencesStore, useValue: { language: () => 'en', currencyId: () => null } },
        { provide: SessionStore, useValue: { isAuthenticated: () => false } },
        { provide: TokenStorage, useValue: { guestRevision } },
        { provide: CartApi, useValue: { get: () => of(basket(guestRevision())) } },
        {
          provide: PurchaseAvailabilityStore,
          useValue: { paused: signal(false), scope: () => 'tenant' },
        },
      ],
    });
    const store = TestBed.inject(CartStore);
    TestBed.tick();
    const applied = vi.fn();
    store.apply(response).subscribe(applied);
    guestRevision.set(2);
    TestBed.tick();
    response.next(basket(1));
    response.complete();
    expect(store.cart()?.purchase_cycle).toBe('2');
    expect(applied).not.toHaveBeenCalled();
  });

  it('ignores a delayed checkout refresh after a refilled cart arrives', () => {
    const response = new Subject<Cart>();
    const refilled = { purchase_cycle: 'refilled', items: [] } as unknown as Cart;
    TestBed.configureTestingModule({
      providers: [
        { provide: PreferencesStore, useValue: { language: () => 'en', currencyId: () => null } },
        { provide: SessionStore, useValue: { isAuthenticated: () => true } },
        { provide: CartApi, useValue: { get: () => response } },
        {
          provide: PurchaseAvailabilityStore,
          useValue: { paused: signal(false), scope: () => 'buyer' },
        },
      ],
    });
    const store = TestBed.inject(CartStore);
    TestBed.tick();
    store.apply(of(refilled)).subscribe();
    response.next({ ...refilled, purchase_cycle: 'consumed' });
    response.complete();
    expect(store.cart()?.purchase_cycle).toBe('refilled');
  });
  it('reloads the cart in the current language after a mutation started in the previous language', () => {
    const language = signal<'en' | 'ar'>('en');
    const quantity = signal(1);
    const cart = (name: string, amount: number) =>
      ({
        items: [{ id: 1, product: { name }, quantity: amount }],
      }) as Cart;
    const response = new Subject<Cart>();
    const get = vi.fn(() => of(cart(language() === 'ar' ? 'وعاء' : 'Bowl', quantity())));
    TestBed.configureTestingModule({
      providers: [
        { provide: PreferencesStore, useValue: { language, currencyId: () => null } },
        { provide: SessionStore, useValue: { isAuthenticated: () => true } },
        { provide: CartApi, useValue: { get, updateItem: () => response } },
        { provide: ToastService, useValue: {} },
        {
          provide: PurchaseAvailabilityStore,
          useValue: { paused: signal(false), scope: () => 'buyer' },
        },
      ],
    });
    const store = TestBed.inject(CartStore);
    TestBed.tick();
    store.setQuantity(store.items()[0]!, 2).subscribe();
    language.set('ar');
    TestBed.tick();

    quantity.set(2);
    response.next(cart('Bowl', 2));
    response.complete();

    expect(get).toHaveBeenCalledTimes(3);
    expect(store.items()).toMatchObject([{ product: { name: 'وعاء' }, quantity: 2 }]);
  });
});
