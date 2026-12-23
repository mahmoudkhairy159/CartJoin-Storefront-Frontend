import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';

import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { TenantService } from '@core/tenant/tenant.service';
import { CheckoutSummary, InvoicePaymentStatus } from '@domain/models/commerce.model';

/** Only a new server snapshot can re-enable a submitted retry. */
@Component({
  selector: 'app-guest-payment-retry',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (phase() === 'unknown') {
      <p role="alert">{{ 'checkout.paymentReturn.retryFailed' | translate }}</p>
      <button type="button" class="btn sm ghost" (click)="refresh.emit()">
        {{ 'checkout.paymentReturn.refresh' | translate }}
      </button>
    } @else {
      <button type="button" class="btn sm" [disabled]="phase() !== 'ready'" (click)="resume()">
        {{
          (phase() === 'ready'
            ? 'checkout.paymentReturn.retryPayment'
            : 'checkout.paymentReturn.retrying'
          ) | translate
        }}
      </button>
    }
  `,
})
export class GuestPaymentRetryComponent {
  private readonly orders = inject(OrdersApi);
  private readonly session = inject(SessionStore);
  private readonly tenant = inject(TenantService);
  private readonly tokens = inject(TokenStorage);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly owner = computed(() => ({
    tenant: this.tenant.tenantId(),
    generation: this.session.generation(),
    guest: this.tokens.guestRevision(),
  }));
  private readonly originalOwner = this.owner();
  private readonly proof = this.tokens.readGuest()?.token;
  readonly purchase = input.required<CheckoutSummary | InvoicePaymentStatus>();
  readonly refresh = output<void>();
  readonly phase = linkedSignal({
    source: this.purchase,
    computation: (): 'ready' | 'sending' | 'unknown' => 'ready',
  });

  resume(): void {
    const purchase = this.purchase();
    const current = () =>
      this.owner() === this.originalOwner &&
      !this.session.isAuthenticated() &&
      !!this.proof &&
      this.tokens.readGuest()?.token === this.proof &&
      purchase === this.purchase();
    if (
      !current() ||
      this.phase() !== 'ready' ||
      !purchase.invoice_id ||
      !purchase.can_retry ||
      purchase.payment_status === 'review'
    )
      return;
    this.phase.set('sending');
    this.orders
      .resumeInvoicePayment(purchase.invoice_id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (action) => {
          if (!current()) return;
          if (action?.state === 'requires_action' && action.redirect_url) {
            try {
              const redirect = new URL(action.redirect_url);
              if (redirect.protocol === 'https:' && this.document.defaultView) {
                this.document.defaultView.location.assign(redirect.href);
                return;
              }
            } catch {
              // A malformed redirect cannot establish whether payment began.
            }
          }
          this.phase.set('unknown');
          this.refresh.emit();
        },
        error: () => {
          if (current()) this.phase.set('unknown');
        },
      });
  }
}
