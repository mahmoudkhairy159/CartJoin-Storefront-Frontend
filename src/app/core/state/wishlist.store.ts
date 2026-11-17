import { Injectable, computed, effect, inject, signal } from '@angular/core';

import { WishlistApi } from '@core/api/wishlist.api';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { CartStore } from './cart.store';
import { Wishlist, WishlistItem } from '@domain/models/commerce.model';

/** Wishlist is keyed by variant id; `has(variantId)` drives the heart state on cards. */
@Injectable({ providedIn: 'root' })
export class WishlistStore {
  private readonly api = inject(WishlistApi);
  private readonly session = inject(SessionStore);
  private readonly cart = inject(CartStore);
  private readonly toast = inject(ToastService);
  private readonly wishlistSignal = signal<Wishlist | null>(null);

  readonly items = computed<WishlistItem[]>(() => this.wishlistSignal()?.items ?? []);
  readonly count = computed(() => this.items().length);
  readonly variantIds = computed(() => new Set(this.items().map((item) => item.variant.id)));

  constructor() {
    effect(() => {
      if (this.session.isAuthenticated()) {
        this.refresh();
      } else {
        this.wishlistSignal.set(null);
      }
    });
  }

  has(variantId: number | undefined): boolean {
    return variantId !== undefined && this.variantIds().has(variantId);
  }

  refresh(): void {
    if (!this.session.isAuthenticated()) {
      return;
    }
    this.api
      .get()
      .subscribe({ next: (w) => this.wishlistSignal.set(w ?? null), error: () => undefined });
  }

  toggle(variantId: number): void {
    const request = this.has(variantId) ? this.api.remove(variantId) : this.api.add(variantId);
    const added = !this.has(variantId);
    request.subscribe({
      next: () => {
        // The mutation answers with the whole refreshed wishlist — re-sync
        // from the server instead of setting it wholesale (an item-shaped
        // payload here used to wipe items() until a full page reload).
        this.refresh();
        this.toast.show(added ? 'wishlist.saved' : 'wishlist.removed');
      },
      error: () => undefined,
    });
  }

  moveToCart(variantId: number): void {
    this.api.moveToCart(variantId).subscribe({
      next: () => {
        this.refresh();
        this.cart.refresh();
        this.toast.show('wishlist.movedToCart');
      },
      error: () => undefined,
    });
  }
}
