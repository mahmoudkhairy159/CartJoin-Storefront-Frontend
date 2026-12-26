import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { EMPTY, Observable, Subscription, filter, finalize, map, of, switchMap, tap } from 'rxjs';

import { WishlistApi } from '@core/api/wishlist.api';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { CartStore } from './cart.store';
import { FeatureAccessStore, WISHLIST_ADD, isShopperFeatureDenial } from './feature-access.store';
import { Wishlist, WishlistItem } from '@domain/models/commerce.model';

/** Wishlist is keyed by variant id; `has(variantId)` drives the heart state on cards. */
@Injectable({ providedIn: 'root' })
export class WishlistStore {
  private readonly api = inject(WishlistApi);
  private readonly access = inject(FeatureAccessStore);
  private readonly cart = inject(CartStore);
  private readonly toast = inject(ToastService);
  private readonly preferences = inject(PreferencesStore);
  private readonly wishlistSignal = signal<{ scope: string; wishlist: Wishlist | null } | null>(null);
  private readonly readingScope = signal<string | null>(null);
  private request?: Subscription;

  private readonly activeWishlist = computed(() => {
    const current = this.wishlistSignal();
    return current?.scope === this.access.scope() ? current.wishlist : null;
  });
  readonly items = computed<WishlistItem[]>(() => this.activeWishlist()?.items ?? []);
  readonly count = computed(() => this.activeWishlist()?.items_count ?? this.items().length);
  readonly pagination = computed(() => this.activeWishlist()?.pagination ?? null);
  readonly loading = computed(() => {
    const scope = this.access.scope();
    return scope !== null && this.readingScope() === scope;
  });
  readonly variantIds = computed(() => new Set(savedVariantIds(this.activeWishlist())));
  readonly purchasesPaused = this.cart.purchasesPaused;
  readonly canAdd = computed(() => this.access.isAvailable(WISHLIST_ADD));
  readonly addMessageKey = computed(() => this.access.messageKey(WISHLIST_ADD));

  constructor() {
    effect(() => {
      const scope = this.access.scope();
      this.preferences.language();
      this.preferences.currencyId();
      untracked(() => {
        if (!scope) {
          this.request?.unsubscribe();
          this.wishlistSignal.set(null);
        } else {
          this.refresh(true);
        }
      });
    });
  }

  has(variantId: number | undefined): boolean {
    return variantId !== undefined && this.variantIds().has(variantId);
  }

  selectPage(page: number): void {
    const pagination = this.pagination();
    if (pagination && page !== pagination.current_page && page >= 1 && page <= pagination.last_page) {
      this.refresh(true, page);
    }
  }

  refresh(force = false, page = this.pagination()?.current_page ?? 1): void {
    const scope = this.access.scope();
    if (!scope || (!force && scope === this.readingScope())) {
      return;
    }
    this.request?.unsubscribe();
    this.readingScope.set(scope);
    this.request = this.api.get(page).pipe(
      switchMap((wishlist) => {
        const pagination = wishlist?.pagination;
        return pagination && pagination.current_page > pagination.last_page
          ? this.api.get(pagination.last_page)
          : of(wishlist);
      }),
      finalize(() => this.readingScope.set(null)),
    ).subscribe({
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
    } else {
      this.save(variantId).subscribe({
        next: (saved) => {
          if (saved) this.toast.show('wishlist.saved');
        },
        error: () => undefined,
      });
    }
  }

  /** A cart transfer needs fresh membership, even if the cached heart is already filled. */
  save(variantId: number): Observable<boolean> {
    const scope = this.access.scope();
    const checking = this.has(variantId);
    if (!scope || (!checking && !this.canAdd())) return EMPTY;

    const request = checking ? this.api.get(this.pagination()?.current_page) : this.api.add(variantId);
    return request.pipe(
      filter(() => scope === this.access.scope()),
      map((list) => savedVariantIds(list).includes(variantId)),
      tap({
        next: (saved) => {
          if (!checking || !saved) this.refresh(true);
          if (!saved) this.toast.show('wishlist.saveFailed', { tone: 'danger' });
        },
        error: (error: unknown) => {
          if (scope !== this.access.scope()) return;
          if (!checking) this.access.refreshAfterDenial(error, WISHLIST_ADD, scope);
          // Other failures are already announced by the HTTP interceptor.
          if (error instanceof HttpErrorResponse &&
              (isShopperFeatureDenial(error) || [404, 422].includes(error.status))) {
            this.toast.show('wishlist.saveFailed', { tone: 'danger' });
          }
        },
      }),
    );
  }

  remove(variantId: number): void {
    const scope = this.access.scope();
    if (!scope) {
      return;
    }
    this.api.remove(variantId).subscribe({
      next: () => {
        if (scope !== this.access.scope()) {
          return;
        }
        this.refresh(true);
        this.toast.show('wishlist.removed');
      },
      error: () => undefined,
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
        this.refresh(true);
        this.cart.refresh();
        this.toast.show('wishlist.movedToCart');
      },
      error: () => undefined,
    });
  }
}

function savedVariantIds(list?: Wishlist | null): number[] {
  return list?.variant_ids ?? list?.items?.map((entry) => entry.variant.id) ?? [];
}
