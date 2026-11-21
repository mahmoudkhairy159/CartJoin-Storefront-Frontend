import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';

import { CartApi } from '@core/api/cart.api';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { Cart } from '@domain/models/commerce.model';
import { CartStore } from './cart.store';
import { PurchaseAvailabilityStore } from './purchase-availability.store';

describe('Cart language changes', () => {
  it('reloads the cart in the current language after a mutation started in the previous language', () => {
    const language = signal<'en' | 'ar'>('en');
    const quantity = signal(1);
    const cart = (name: string, amount: number) => ({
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
        { provide: PurchaseAvailabilityStore, useValue: { paused: signal(false), scope: () => 'buyer' } },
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
