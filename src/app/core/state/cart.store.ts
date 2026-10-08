import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Observable, finalize, tap } from 'rxjs';

import { CartApi } from '@core/api/cart.api';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { Cart, CartItem } from '@domain/models/commerce.model';

/**
 * Single source of truth for the basket. The header badge, mobile tab bar,
 * cart page, checkout summary and the "flying dot" all read from here.
 *
 * The backend cart is per customer + tenant, so a guest has no cart: the
 * product page shows the "sign in to keep this basket" sheet instead (see
 * `GuestSheetComponent`). `bumpVersion` lets the badge replay its bump.
 */
@Injectable({ providedIn: 'root' })
export class CartStore {
  private readonly api = inject(CartApi);
  private readonly session = inject(SessionStore);
  private readonly toast = inject(ToastService);
  private readonly cartSignal = signal<Cart | null>(null);
  private readonly loadingSignal = signal(false);
  private readonly bumpSignal = signal(0);

  readonly cart = this.cartSignal.asReadonly();
  readonly loading = this.loadingSignal.asReadonly();
  readonly bumpVersion = this.bumpSignal.asReadonly();
  readonly items = computed<CartItem[]>(() => this.cartSignal()?.items ?? []);
  readonly count = computed(() => this.items().reduce((sum, item) => sum + item.quantity, 0));
  readonly vendorGroups = computed(() => {
    const groups = new Map<number, { vendorName: string; items: CartItem[] }>();
    for (const item of this.items()) {
      const vendor = item.product.vendor;
      const key = vendor?.id ?? 0;
      const group = groups.get(key) ?? { vendorName: vendor?.name ?? '', items: [] };
      group.items.push(item);
      groups.set(key, group);
    }
    return [...groups.values()];
  });

  constructor() {
    effect(() => {
      if (this.session.isAuthenticated()) {
        this.refresh();
      } else {
        this.cartSignal.set(null);
      }
    });
  }

  refresh(): void {
    if (!this.session.isAuthenticated()) {
      return;
    }
    this.loadingSignal.set(true);
    this.api
      .get()
      .pipe(finalize(() => this.loadingSignal.set(false)))
      .subscribe({ next: (cart) => this.cartSignal.set(cart ?? null), error: () => undefined });
  }

  add(variantId: number, quantity = 1): Observable<Cart | undefined> {
    return this.api.addItem(variantId, quantity).pipe(
      tap((cart) => {
        this.cartSignal.set(cart ?? this.cartSignal());
        this.bumpSignal.update((v) => v + 1);
      }),
    );
  }

  setQuantity(item: CartItem, quantity: number): Observable<Cart | undefined> {
    return this.api.updateItem(item.id, quantity).pipe(tap((cart) => this.cartSignal.set(cart ?? null)));
  }

  /** Optimistic remove with a 5s undo (re-adds the same variant + quantity). */
  remove(item: CartItem): void {
    const previous = this.cartSignal();
    this.cartSignal.set(
      previous ? { ...previous, items: previous.items.filter((line) => line.id !== item.id) } : null,
    );
    this.api.removeItem(item.id).subscribe({
      next: (cart) => {
        this.cartSignal.set(cart ?? this.cartSignal());
        this.toast.show('cart.removed', {
          undo: () => this.add(item.variant.id, item.quantity).subscribe({ next: () => undefined, error: () => undefined }),
        });
      },
      error: () => this.cartSignal.set(previous),
    });
  }

  apply(mutation: Observable<Cart | undefined>): Observable<Cart | undefined> {
    return mutation.pipe(tap((cart) => cart && this.cartSignal.set(cart)));
  }

  clear(): void {
    this.cartSignal.set(null);
  }
}
