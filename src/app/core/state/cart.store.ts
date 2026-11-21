import { isCmsEditorPreview } from './cms-editor-preview-path';
import { DOCUMENT } from '@angular/common';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Observable, defer, filter, finalize, shareReplay, tap, throwError } from 'rxjs';

import { PreferencesStore } from '@core/preferences/preferences.store';
import { CartApi } from '@core/api/cart.api';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { PURCHASE_PAUSED_MESSAGE, PurchaseAvailabilityStore } from './purchase-availability.store';
import { Cart, CartItem } from '@domain/models/commerce.model';

/**
 * Single source of truth for the basket. The header badge, mobile tab bar,
 * cart page, checkout summary and the "flying dot" all read from here.
 *
 * Guest baskets use a tenant-bound shopping capability; signed-in baskets use JWT.
 * `bumpVersion` lets the badge replay its bump.
 */
@Injectable({ providedIn: 'root' })
export class CartStore {
  private readonly preferences = inject(PreferencesStore);
  private readonly api = inject(CartApi);
  private readonly session = inject(SessionStore);
  private readonly toast = inject(ToastService);
  private readonly purchaseAvailability = inject(PurchaseAvailabilityStore);
  private readonly cartSignal = signal<Cart | null>(null);
  private readonly loadingSignal = signal(false);
  private readonly bumpSignal = signal(0);

  readonly cart = this.cartSignal.asReadonly();
  readonly loading = this.loadingSignal.asReadonly();
  readonly purchasesPaused = this.purchaseAvailability.paused;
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
    if (isCmsEditorPreview(inject(DOCUMENT).location.pathname)) return;
    effect((onCleanup) => {
      this.session.isAuthenticated();
      this.preferences.language();
      this.preferences.currencyId();
      const request = this.reload().subscribe({ error: () => undefined });
      onCleanup(() => request.unsubscribe());
    });
  }

  refresh(): void {
    this.reload().subscribe({ error: () => undefined });
  }

  reload(): Observable<Cart | undefined> {
    return defer(() => {
      const scope = this.purchaseAvailability.scope();
      const currency = this.preferences.currencyId();
      const language = this.preferences.language();
      this.loadingSignal.set(true);
      return this.api.get().pipe(
        filter(() => scope === this.purchaseAvailability.scope()
          && currency === this.preferences.currencyId()
          && language === this.preferences.language()),
        tap((cart) => this.cartSignal.set(cart ?? null)),
        finalize(() => this.loadingSignal.set(false)),
      );
    });
  }

  add(variantId: number, quantity = 1): Observable<Cart | undefined> {
    return this.syncMutation(this.append(() => this.api.addItem(variantId, quantity))).pipe(
      tap(() => this.bumpSignal.update((value) => value + 1)),
      // Finish the mutation if the shopper opens Cart before the product card unmounts.
      shareReplay({ bufferSize: 1, refCount: false }),
    );
  }

  setQuantity(item: CartItem, quantity: number): Observable<Cart | undefined> {
    const update = () => this.api.updateItem(item.id, quantity);
    const mutation = quantity > item.quantity ? this.append(update) : update();
    return this.syncMutation(mutation, true);
  }

  /** Guard any action that appends new quantities, including wishlist moves and repeat orders. */
  append<T>(request: () => Observable<T>): Observable<T> {
    return defer(() => {
      if (this.purchasesPaused()) {
        this.toast.show(PURCHASE_PAUSED_MESSAGE, { tone: 'danger' });
        return throwError(() => new Error(PURCHASE_PAUSED_MESSAGE));
      }
      const scope = this.purchaseAvailability.scope();
      return request().pipe(
        filter(() => scope === this.purchaseAvailability.scope()),
        tap({
          error: (error: unknown) => {
            if (this.purchaseAvailability.recordDenial(error, scope)) {
              this.toast.show(PURCHASE_PAUSED_MESSAGE, { tone: 'danger' });
            }
          },
        }),
      );
    });
  }

  /** Optimistic remove with a 5s undo (re-adds the same variant + quantity). */
  remove(item: CartItem): void {
    const previous = this.cartSignal();
    const scope = this.purchaseAvailability.scope();
    const language = this.preferences.language();
    this.cartSignal.set(
      previous ? { ...previous, items: previous.items.filter((line) => line.id !== item.id) } : null,
    );
    this.syncMutation(this.api.removeItem(item.id)).subscribe({
      next: () => {
        const undo = this.purchasesPaused()
          ? undefined
          : () => this.add(item.variant.id, item.quantity).subscribe({ error: () => undefined });
        this.toast.show('cart.removed', { undo });
      },
      error: () => {
        if (scope !== this.purchaseAvailability.scope()) return;
        if (language === this.preferences.language()) {
          this.cartSignal.set(previous);
        } else {
          this.refresh();
        }
      },
    });
  }

  apply(mutation: Observable<Cart | undefined>): Observable<Cart | undefined> {
    return this.syncMutation(mutation);
  }

  private syncMutation(mutation: Observable<Cart | undefined>, clearOnEmpty = false): Observable<Cart | undefined> {
    return defer(() => {
      const scope = this.purchaseAvailability.scope();
      const currency = this.preferences.currencyId();
      const language = this.preferences.language();
      return mutation.pipe(
        filter(() => scope === this.purchaseAvailability.scope()),
        tap((cart) => {
          if (language !== this.preferences.language() || currency !== this.preferences.currencyId()) {
            this.refresh();
          } else if (cart || clearOnEmpty) {
            this.cartSignal.set(cart ?? null);
          }
        }),
        filter(() => currency === this.preferences.currencyId()),
      );
    });
  }

  refreshPurchaseAvailability(): void {
    this.purchaseAvailability.refresh();
  }

  clear(): void {
    this.cartSignal.set(null);
  }
}
