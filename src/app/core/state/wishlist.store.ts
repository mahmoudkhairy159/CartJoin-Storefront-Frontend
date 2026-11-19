import { Injectable, computed, effect, inject, signal } from '@angular/core';

import { WishlistApi } from '@core/api/wishlist.api';
import { ToastService } from '@core/notifications/toast.service';
import { CartStore } from './cart.store';
import { FeatureAccessStore, WISHLIST_ADD } from './feature-access.store';
import { Wishlist, WishlistItem } from '@domain/models/commerce.model';

/** Wishlist is keyed by variant id; `has(variantId)` drives the heart state on cards. */
@Injectable({ providedIn: 'root' })
export class WishlistStore {
  private readonly api = inject(WishlistApi);
  private readonly access = inject(FeatureAccessStore);
  private readonly cart = inject(CartStore);
  private readonly toast = inject(ToastService);
  private readonly wishlistSignal = signal<{ scope: string; wishlist: Wishlist | null } | null>(null);

  readonly items = computed<WishlistItem[]>(() => {
    const current = this.wishlistSignal();
    return current?.scope === this.access.scope() ? current.wishlist?.items ?? [] : [];
  });
  readonly count = computed(() => this.items().length);
  readonly variantIds = computed(() => new Set(this.items().map((item) => item.variant.id)));
  readonly purchasesPaused = this.cart.purchasesPaused;
  readonly canAdd = computed(() => this.access.isAvailable(WISHLIST_ADD));
  readonly addMessageKey = computed(() => this.access.messageKey(WISHLIST_ADD));

  constructor() {
    effect(() => {
      if (!this.access.scope()) {
        this.wishlistSignal.set(null);
      } else {
        this.refresh();
      }
    });
  }

  has(variantId: number | undefined): boolean {
    return variantId !== undefined && this.variantIds().has(variantId);
  }

  refresh(): void {
    const scope = this.access.scope();
    if (!scope) {
      return;
    }
    this.api.get().subscribe({
      next: (wishlist) => {
        if (scope === this.access.scope()) {
          this.wishlistSignal.set({ scope, wishlist: wishlist ?? null });
        }
      },
      error: () => undefined,
    });
  }

  toggle(variantId: number): void {
    if (this.has(variantId)) {
      this.remove(variantId);
    } else if (this.canAdd()) {
      this.updateItem(variantId, true);
    }
  }

  remove(variantId: number): void {
    this.updateItem(variantId, false);
  }

  private updateItem(variantId: number, added: boolean): void {
    const scope = this.access.scope();
    if (!scope) {
      return;
    }
    const request = added ? this.api.add(variantId) : this.api.remove(variantId);
    request.subscribe({
      next: () => {
        if (scope !== this.access.scope()) {
          return;
        }
        // The mutation answers with the whole refreshed wishlist — re-sync
        // from the server instead of setting it wholesale (an item-shaped
        // payload here used to wipe items() until a full page reload).
        this.refresh();
        this.toast.show(added ? 'wishlist.saved' : 'wishlist.removed');
      },
      error: (error: unknown) => {
        if (added) {
          this.access.refreshAfterDenial(error, WISHLIST_ADD, scope);
        }
      },
    });
  }

  moveToCart(variantId: number): void {
    const scope = this.access.scope();
    if (!scope) {
      return;
    }
    this.cart.append(() => this.api.moveToCart(variantId)).subscribe({
      next: () => {
        if (scope !== this.access.scope()) {
          return;
        }
        this.refresh();
        this.cart.refresh();
        this.toast.show('wishlist.movedToCart');
      },
      error: () => undefined,
    });
  }
}
