import { DatePipe, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { TenantService } from '@core/tenant/tenant.service';
import { InvoicePaymentStatus } from '@domain/models/commerce.model';
import { invoiceStatusKey } from '@domain/enums/order-status.enum';
import { SkeletonComponent } from '@shared/components';
import { IconComponent } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { InvoicePaymentActionComponent } from '../../commerce-common/invoice-payment-action.component';
import { runPaymentPolling } from '../../commerce-common/payment-polling';
import { paymentStatusKey } from '../../account/pages/payments/payments.component';
import { GuestPaymentRetryComponent } from '../guest-payment-retry.component';

/** Payment outcomes that end the gateway wait on their own. */
const FAILED_PAYMENT_KEYS = ['failed', 'expired'];
const REFUND_PAYMENT_KEYS = ['refunded', 'partial_refund'];
/** Invoice states that close the invoice itself (without being paid). */
const CLOSED_INVOICE_KEYS = ['cancelled', 'credited', 'partially_credited'];

function paymentKey(status: InvoicePaymentStatus): string {
  return paymentStatusKey(status.payment_status ?? '');
}

/**
 * Pause automatic polling for terminal results, manual review or an explicit
 * retry decision. A paid payment can still be awaiting the invoice update.
 */
function isTerminalPayment(status: InvoicePaymentStatus): boolean {
  if (invoiceStatusKey(status.invoice_status) === 'paid') return true;
  if (CLOSED_INVOICE_KEYS.includes(invoiceStatusKey(status.invoice_status))) return true;
  const payment = paymentKey(status);
  return (
    status.can_retry ||
    payment === 'review' ||
    FAILED_PAYMENT_KEYS.includes(payment) ||
    REFUND_PAYMENT_KEYS.includes(payment)
  );
}

/**
 * `{storefront origin}/checkout/payment-return?invoice={id}` — where the
 * Paymob gateway sends shoppers back. The query string only identifies the
 * invoice; it is never proof of payment. The truth comes from polling
 * `invoices/{id}/payment-status` (user variant, or the guest variant through
 * `GuestShoppingAccess`, exactly like every other invoice call).
 */
@Component({
  selector: 'app-payment-return',
  imports: [
    RouterLink,
    DatePipe,
    TranslatePipe,
    MoneyPipe,
    SkeletonComponent,
    InvoicePaymentActionComponent,
    GuestPaymentRetryComponent,
    IconComponent,
  ],
  templateUrl: './payment-return.component.html',
  styleUrl: './payment-return.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PaymentReturnComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly orders = inject(OrdersApi);
  readonly session = inject(SessionStore);
  private readonly tenant = inject(TenantService);
  private readonly tokens = inject(TokenStorage);
  private readonly owner = computed(() => ({
    tenant: this.tenant.tenantId(),
    generation: this.session.generation(),
    guest: this.session.isAuthenticated() ? null : this.tokens.guestRevision(),
  }));
  private readonly initialOwner = this.owner();
  private readonly destroyRef = inject(DestroyRef);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly invoiceId = numericId(this.route.snapshot.queryParamMap.get('invoice'));

  readonly state = linkedSignal({
    source: this.owner,
    computation: (owner): 'loading' | 'ready' | 'invalid' | 'error' =>
      owner === this.initialOwner && this.invoiceId ? 'loading' : 'invalid',
  });
  readonly status = linkedSignal({
    source: this.owner,
    computation: (): InvoicePaymentStatus | null => null,
  });
  readonly refreshing = signal(false);
  readonly pollEnded = signal(false);

  readonly paid = computed(() => {
    const status = this.status();
    return !!status && invoiceStatusKey(status.invoice_status) === 'paid';
  });
  readonly closedInvoice = computed(() => {
    const status = this.status();
    return !!status && CLOSED_INVOICE_KEYS.includes(invoiceStatusKey(status.invoice_status));
  });
  /** The gateway captured the money but the invoice has not flipped yet. */
  readonly paymentAwaitingInvoice = computed(() => {
    const status = this.status();
    return !!status && !this.paid() && !this.closedInvoice() && paymentKey(status) === 'paid';
  });
  readonly paymentFailed = computed(() => {
    const status = this.status();
    return !!status && FAILED_PAYMENT_KEYS.includes(paymentKey(status));
  });
  readonly paymentExpired = computed(() => {
    const status = this.status();
    return status !== null && paymentKey(status) === 'expired';
  });
  readonly paymentRefunded = computed(() => {
    const status = this.status();
    return !!status && REFUND_PAYMENT_KEYS.includes(paymentKey(status));
  });
  readonly paymentPartiallyRefunded = computed(() => {
    const status = this.status();
    return status !== null && paymentKey(status) === 'partial_refund';
  });

  readonly returnUrl = `/checkout/payment-return${this.invoiceId ? `?invoice=${this.invoiceId}` : ''}`;

  constructor() {
    if (!this.invoiceId) return;
    this.fetch();
    // Timers stay out of SSR; the client picks up polling after hydration.
    if (!this.browser) return;
    const stop = runPaymentPolling({
      tick: () => this.fetch(),
      isDone: () => {
        const status = this.status();
        return this.owner() !== this.initialOwner || (status !== null && isTerminalPayment(status));
      },
      onEnd: () => this.pollEnded.set(true),
    });
    this.destroyRef.onDestroy(stop);
  }

  fetch(): void {
    const id = this.invoiceId;
    if (!id || this.refreshing() || this.owner() !== this.initialOwner) {
      return;
    }
    this.refreshing.set(true);
    this.orders
      .invoicePaymentStatus(id)
      .pipe(
        finalize(() => this.refreshing.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (status) => {
          if (this.owner() !== this.initialOwner || (status && status.invoice_id !== id)) return;
          this.status.set(status ?? null);
          this.state.set(status ? 'ready' : 'error');
        },
        error: () => {
          if (this.owner() !== this.initialOwner) return;
          if (!this.status()) {
            this.state.set('error');
          }
        },
      });
  }
}

function numericId(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}
