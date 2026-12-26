import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { CartStore } from '@core/state/cart.store';
import { isPurchaseAvailabilityDenial } from '@core/state/purchase-availability.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { CartItem } from '@domain/models/commerce.model';
import { IconComponent } from '@shared/icons';

@Component({
  selector: 'app-cart-line-actions',
  imports: [TranslatePipe, IconComponent],
  templateUrl: './cart-line-actions.component.html',
  styleUrl: './cart-line-actions.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CartLineActionsComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly session = inject(SessionStore);
  private readonly wishlist = inject(WishlistStore);
  private readonly toast = inject(ToastService);
  readonly store = inject(CartStore);
  readonly item = input.required<CartItem>();
  readonly removingFocusedLine = output<void>();
  readonly pending = signal<'quantity' | 'save' | null>(null);
  readonly saveRestriction = computed(() =>
    this.session.isAuthenticated() && !this.wishlist.has(this.item().variant.id)
      ? this.wishlist.addMessageKey()
      : null,
  );

  changeQuantity(delta: -1 | 1): void {
    if (this.pending() || (delta > 0 && this.store.purchasesPaused())) return;
    const item = this.item();
    const next = item.quantity + delta;
    if (next <= 0) return this.remove();

    this.pending.set('quantity');
    this.store
      .setQuantity(item, next)
      .pipe(
        finalize(() => this.pending.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        error: (error: unknown) => {
          if (
            error instanceof HttpErrorResponse &&
            [404, 422].includes(error.status) &&
            !isPurchaseAvailabilityDenial(error)
          ) {
            this.toast.show('cart.quantityFailed', { tone: 'danger' });
          }
        },
      });
  }

  remove(): void {
    if (this.pending() || !this.store.items().includes(this.item())) return;
    this.removeLine(this.item(), 'cart.removed');
  }

  private removeLine(item: CartItem, message: 'cart.removed' | 'wishlist.saved'): void {
    const host = this.host.nativeElement;
    if (host.contains(host.ownerDocument.activeElement)) this.removingFocusedLine.emit();
    this.store.remove(item, message);
  }

  saveForLater(): void {
    if (this.pending() || this.saveRestriction()) return;
    if (!this.session.isAuthenticated()) {
      this.toast.show('guest.benefits');
      return;
    }

    const item = this.item();
    const cycle = this.store.cart()?.purchase_cycle;
    this.pending.set('save');
    this.wishlist
      .save(item.variant.id)
      .pipe(
        finalize(() => this.pending.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (saved) => {
          if (!saved) return;
          // Another surface may have updated the basket while the save was in flight.
          const current = this.store.items().find((line) => line.id === item.id);
          if (
            this.store.cart()?.purchase_cycle === cycle &&
            current?.variant.id === item.variant.id &&
            current.quantity === item.quantity
          ) {
            this.removeLine(current, 'wishlist.saved');
          } else {
            this.toast.show('wishlist.saved');
          }
        },
        error: () => undefined,
      });
  }
}
