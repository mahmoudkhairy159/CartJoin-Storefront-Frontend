import { isCmsEditorPreview } from './cms-editor-preview-path';
import { DOCUMENT } from '@angular/common';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Observable, defer, filter, finalize, shareReplay, tap, throwError } from 'rxjs';

import { PreferencesStore } from '@core/preferences/preferences.store';
import { CartApi } from '@core/api/cart.api';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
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
  private readonly tokens = inject(TokenStorage);
  private reloadId = 0;
  private readonly toast = inject(ToastService);
  private readonly purchaseAvailability = inject(PurchaseAvailabilityStore);
  private readonly owner = computed(() => ({
    scope: this.purchaseAvailability.scope(),
    guestRevision: this.session.isAuthenticated() ? null : this.tokens.guestRevision(),
  }));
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
    let previousOwner = this.owner();
    effect((onCleanup) => {
      const owner = this.owner();
      if (previousOwner !== owner) this.cartSignal.set(null);
      previousOwner = owner;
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
      const request = ++this.reloadId;
      const owner = this.owner();
      const currency = this.preferences.currencyId();
      const language = this.preferences.language();
      this.loadingSignal.set(true);
      return this.api.get().pipe(
        filter(
          () =>
            request === this.reloadId &&
            owner === this.owner() &&
            currency === this.preferences.currencyId() &&
            language === this.preferences.language(),
        ),
        tap((cart) => this.cartSignal.set(cart ?? null)),
        finalize(() => {
          if (request === this.reloadId) this.loadingSignal.set(false);
        }),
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
      const owner = this.owner();
      return request().pipe(
        filter(() => this.acceptMutation(owner)),
        tap({
          error: (error: unknown) => {
            if (
              owner === this.owner() &&
              this.purchaseAvailability.recordDenial(error, owner.scope)
            ) {
              this.toast.show(PURCHASE_PAUSED_MESSAGE, { tone: 'danger' });
            }
          },
        }),
      );
    });
  }

  /** Optimistic remove with a 5s undo (re-adds the same variant + quantity). */
  remove(item: CartItem, message: 'cart.removed' | 'wishlist.saved' = 'cart.removed'): void {
    const previous = this.cartSignal();
    const owner = this.owner();
    const language = this.preferences.language();
    const uncertain = message === 'wishlist.saved' ? 'cart.savedCheckCart' : 'cart.removeFailed';
    const optimistic = previous
      ? { ...previous, items: previous.items.filter((line) => line.id !== item.id) }
      : null;
    this.cartSignal.set(optimistic);
    this.syncMutation(this.api.removeItem(item.id)).subscribe({
      next: (cart) => {
        if (!cart || cart.items.some((line) => line.id === item.id)) {
          this.toast.show(uncertain, { tone: 'danger' });
          if (!cart) this.refresh();
          return;
        }
        const undo = this.purchasesPaused()
          ? undefined
          : () => {
              if (owner === this.owner()) {
                this.add(item.variant.id, item.quantity).subscribe({ error: () => undefined });
              }
            };
        this.toast.show(message, { undo });
      },
      error: () => {
        if (owner !== this.owner()) return;
        // The DELETE may have committed before the follow-up totals request failed.
        // Confirm with a fresh read before considering the last known basket.
        this.toast.show(uncertain, { tone: 'danger' });
        this.reload().subscribe({
          error: () => {
            if (
              owner === this.owner() &&
              language === this.preferences.language() &&
              this.cartSignal() === optimistic
            ) {
              this.cartSignal.set(previous);
            }
          },
        });
      },
    });
  }

  apply(mutation: Observable<Cart | undefined>): Observable<Cart | undefined> {
    return this.syncMutation(mutation);
  }

  private acceptMutation(owner: ReturnType<typeof this.owner>): boolean {
    if (owner === this.owner()) return true;
    // A renewed guest token may still have added the item. Read its cart
    // afresh instead of showing a response from an earlier guest session.
    if (owner.scope === this.owner().scope) this.refresh();
    return false;
  }

  private acceptBasket(initial: Cart | null, incoming?: Cart): boolean {
    const current = this.cartSignal();
    // Requests can commit in a different order from both their start time
    // and their arrival in this tab. Only compare versions within a cycle.
    if (
      current?.purchase_cycle &&
      current.purchase_cycle === incoming?.purchase_cycle &&
      current.basket_version != null &&
      incoming.basket_version != null
    ) {
      return incoming.basket_version >= current.basket_version;
    }
    if (current === initial) return true;
    // A different cycle may already have been consumed and refilled.
    // Resolve the ordering on the server before updating the displayed cart.
    this.refresh();
    return false;
  }

  private syncMutation(
    mutation: Observable<Cart | undefined>,
    clearOnEmpty = false,
  ): Observable<Cart | undefined> {
    return defer(() => {
      const owner = this.owner();
      const initial = this.cartSignal();
      const currency = this.preferences.currencyId();
      const language = this.preferences.language();
      return mutation.pipe(
        filter((cart) => this.acceptMutation(owner) && this.acceptBasket(initial, cart)),
        tap((cart) => {
          if (
            language !== this.preferences.language() ||
            currency !== this.preferences.currencyId()
          ) {
            this.refresh();
          } else if (cart || clearOnEmpty) {
            // A GET sent before this mutation cannot describe the new basket.
            ++this.reloadId;
            this.loadingSignal.set(false);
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
