import { DatePipe, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  effect,
  inject,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { CheckoutApi } from '@core/api/checkout.api';
import { CartStore } from '@core/state/cart.store';
import { CheckoutRecovery, CheckoutSummary } from '@domain/models/commerce.model';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { InvoicePaymentActionComponent } from '../commerce-common/invoice-payment-action.component';
import { BuyAgainComponent } from './buy-again.component';
import { CheckoutStore } from './checkout.store';
import { GuestPaymentRetryComponent } from './guest-payment-retry.component';

@Component({
  selector: 'app-checkout-recovery',
  imports: [
    RouterLink,
    DatePipe,
    MoneyPipe,
    TranslatePipe,
    BuyAgainComponent,
    GuestPaymentRetryComponent,
    InvoicePaymentActionComponent,
  ],
  templateUrl: './checkout-recovery.component.html',
  styleUrl: './checkout-recovery.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CheckoutRecoveryComponent {
  readonly store = inject(CheckoutStore);
  readonly cart = inject(CartStore);
  private readonly api = inject(CheckoutApi);
  private readonly destroyRef = inject(DestroyRef);
  readonly snapshot = linkedSignal({
    source: this.store.owner,
    computation: (): CheckoutRecovery | null => null,
  });
  readonly busy = signal(false);
  readonly failed = signal(false);
  readonly refresh = signal(0);
  readonly review = output<void>();
  private restartIntent?: { cycle: string; version: number; key: string };

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    effect((cleanup) => {
      const owner = this.store.owner();
      this.refresh();
      this.store.recoveryRevision();
      this.failed.set(false);
      this.snapshot.set(null);
      if (!owner.signedIn && !owner.guestToken) return;
      this.busy.set(true);
      const subscription = untracked(() =>
        this.api
          .recover(owner.guestToken)
          .pipe(finalize(() => this.busy.set(false)))
          .subscribe({
            next: (result) => {
              if (owner !== this.store.owner()) return;
              if (!result) {
                this.failed.set(true);
                return;
              }
              this.snapshot.set(result);
              this.store.reconcile(result.checkouts);
            },
            error: () => {
              if (owner === this.store.owner()) this.failed.set(true);
            },
          }),
      );
      cleanup(() => subscription.unsubscribe());
    });
  }

  reload(): void {
    this.refresh.update((n) => n + 1);
  }

  resume(candidate: CheckoutSummary): void {
    const owner = this.store.owner();
    const current = this.snapshot();
    if (
      this.busy() ||
      this.store.submitting() ||
      this.store.purchasesPaused() ||
      !current?.purchase_cycle ||
      current.basket_version === null ||
      !current.checkouts.includes(candidate) ||
      candidate.purchase_cycle !== current.purchase_cycle ||
      !['open', 'expired'].includes(candidate.status)
    )
      return;
    const version = {
      purchase_cycle: current.purchase_cycle,
      basket_version: current.basket_version,
    };
    const restart = candidate.status === 'expired';
    if (
      this.restartIntent?.cycle !== version.purchase_cycle ||
      this.restartIntent.version !== version.basket_version
    ) {
      this.restartIntent = {
        cycle: version.purchase_cycle,
        version: version.basket_version,
        key: crypto.randomUUID(),
      };
    }
    const action = restart
      ? this.api.start(version, this.restartIntent.key, owner.guestToken, true)
      : this.api.status(candidate.checkout_id, owner.guestToken);
    this.busy.set(true);
    action
      .pipe(
        finalize(() => this.busy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (updated) => {
          if (owner !== this.store.owner()) return;
          if (
            updated?.status !== 'open' ||
            (restart
              ? updated.purchase_cycle === version.purchase_cycle
              : updated.checkout_id !== candidate.checkout_id)
          ) {
            this.reload();
            return;
          }
          this.store.reset();
          this.cart.refresh();
          this.review.emit();
          if (restart) this.reload();
        },
        error: () => {
          if (owner === this.store.owner()) this.failed.set(true);
        },
      });
  }
}
