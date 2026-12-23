import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { concatMap, filter, finalize, of } from 'rxjs';

import { CheckoutApi } from '@core/api/checkout.api';
import { ToastService } from '@core/notifications/toast.service';
import { CartStore } from '@core/state/cart.store';
import { isPurchaseAvailabilityDenial } from '@core/state/purchase-availability.store';
import { CheckoutRecovery } from '@domain/models/commerce.model';
import { CheckoutStore } from './checkout.store';

/** Refill only an empty basket. A new quote and confirmation are separate actions. */
@Component({
  selector: 'app-buy-again',
  imports: [TranslatePipe],
  template: `
    <button
      type="button"
      class="btn sm ghost"
      (click)="repeat()"
      [disabled]="
        busy() || store.submitting() || store.purchasesPaused() || cart.items().length > 0
      "
    >
      {{ 'account.buyAgain' | translate }}
    </button>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuyAgainComponent {
  private readonly api = inject(CheckoutApi);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  readonly store = inject(CheckoutStore);
  readonly cart = inject(CartStore);
  readonly checkoutId = input.required<string>();
  readonly snapshot = input<CheckoutRecovery>();
  readonly refilled = output<void>();
  readonly busy = signal(false);
  private intent?: { signature: string; key: string };

  repeat(): void {
    const owner = this.store.owner();
    if (
      this.busy() ||
      this.store.submitting() ||
      this.store.purchasesPaused() ||
      this.cart.items().length ||
      (!owner.signedIn && !owner.guestToken)
    )
      return;
    const id = this.checkoutId();
    const current = this.snapshot();
    this.busy.set(true);
    this.cart
      .append(() =>
        (current ? of(current) : this.api.recover(owner.guestToken)).pipe(
          filter((snapshot) => !!snapshot && owner === this.store.owner()),
          concatMap((snapshot) => {
            const { purchase_cycle, basket_version } = snapshot!;
            const signature = JSON.stringify([
              id,
              purchase_cycle,
              basket_version,
              owner.generation,
            ]);
            if (this.intent?.signature !== signature)
              this.intent = { signature, key: crypto.randomUUID() };
            return this.api.buyAgain(
              id,
              { purchase_cycle, basket_version },
              this.intent.key,
              owner.guestToken,
            );
          }),
        ),
      )
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (cart) => {
          if (!cart || owner !== this.store.owner()) return;
          this.intent = undefined;
          this.store.reset();
          this.cart.refresh();
          this.toast.show('account.addedAgain', { tone: 'success' });
          this.refilled.emit();
        },
        error: (error: unknown) => {
          if (owner !== this.store.owner()) return;
          this.cart.refresh();
          if (!isPurchaseAvailabilityDenial(error)) {
            this.toast.show('account.buyAgainUnavailable', { tone: 'danger' });
          }
        },
      });
  }
}
