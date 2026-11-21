import { DatePipe, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { InvoicePaymentStatus } from '@domain/models/commerce.model';
import { InvoiceStatus, invoiceStatusKey } from '@domain/enums/order-status.enum';
import { SkeletonComponent } from '@shared/components';
import { IconComponent } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { InvoicePaymentActionComponent } from '../../commerce-common/invoice-payment-action.component';
import { runPaymentPolling } from '../../commerce-common/payment-polling';
import { paymentStatusKey } from '../../account/pages/payments/payments.component';

/** Payment outcomes that end the gateway wait on their own. */
const FAILED_PAYMENT_KEYS = ['failed', 'expired'];
const REFUND_PAYMENT_KEYS = ['refunded', 'partial_refund'];
/** Invoice states that close the invoice itself (without being paid). */
const CLOSED_INVOICE_KEYS = ['cancelled', 'credited', 'partially_credited'];

/**
 * Terminal means no further poll can change the picture. A paid PAYMENT with
 * a not-yet-paid INVOICE is deliberately not terminal: the invoice side still
 * has to catch up, so polling continues inside the window.
 */
function isTerminalPayment(status: InvoicePaymentStatus): boolean {
  if (invoiceStatusKey(status.invoice_status) === 'paid') return true;
  if (CLOSED_INVOICE_KEYS.includes(invoiceStatusKey(status.invoice_status))) return true;
  const payment = paymentStatusKey(status.payment_status);
  return FAILED_PAYMENT_KEYS.includes(payment) || REFUND_PAYMENT_KEYS.includes(payment);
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
  private readonly destroyRef = inject(DestroyRef);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly invoiceId = numericId(this.route.snapshot.queryParamMap.get('invoice'));

  readonly state = signal<'loading' | 'ready' | 'invalid' | 'error'>(
    this.invoiceId ? 'loading' : 'invalid',
  );
  readonly status = signal<InvoicePaymentStatus | null>(null);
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
    return (
      !!status &&
      !this.paid() &&
      !this.closedInvoice() &&
      paymentStatusKey(status.payment_status) === 'paid'
    );
  });
  readonly paymentFailed = computed(() => {
    const status = this.status();
    return !!status && FAILED_PAYMENT_KEYS.includes(paymentStatusKey(status.payment_status));
  });
  readonly paymentExpired = computed(() => {
    const status = this.status();
    return status !== null && paymentStatusKey(status.payment_status) === 'expired';
  });
  readonly paymentRefunded = computed(() => {
    const status = this.status();
    return !!status && REFUND_PAYMENT_KEYS.includes(paymentStatusKey(status.payment_status));
  });
  readonly paymentPartiallyRefunded = computed(() => {
    const status = this.status();
    return status !== null && paymentStatusKey(status.payment_status) === 'partial_refund';
  });

  /** Resume-payment needs a session; guests are sent to sign-in and bounced back. */
  readonly returnUrl = `/checkout/payment-return${this.invoiceId ? `?invoice=${this.invoiceId}` : ''}`;
  readonly guestResuming = signal(false);
  readonly guestResumeFailed = signal(false);

  constructor() {
    if (!this.invoiceId) return;
    this.fetch();
    // Timers stay out of SSR; the client picks up polling after hydration.
    if (!this.browser) return;
    const stop = runPaymentPolling({
      tick: () => this.fetch(),
      isDone: () => {
        const status = this.status();
        return status !== null && isTerminalPayment(status);
      },
      onEnd: () => this.pollEnded.set(true),
    });
    this.destroyRef.onDestroy(stop);
  }

  fetch(): void {
    const id = this.invoiceId;
    if (!id || this.refreshing()) {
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
          this.status.set(status ?? null);
          this.state.set(status ? 'ready' : 'error');
        },
        error: () => {
          if (!this.status()) {
            this.state.set('error');
          }
        },
      });
  }

  /**
   * Guest retry: `POST guest/invoices/{id}/resume-payment` carries the same
   * guest capability header as every other guest invoice call (routed by
   * `GuestShoppingAccess`). A hosted provider answers with a redirect;
   * anything else means the state changed, so re-fetch the status.
   */
  resumeGuest(): void {
    if (this.guestResuming()) return;
    const id = this.status()?.invoice_id ?? this.invoiceId;
    if (!id) return;
    this.guestResuming.set(true);
    this.guestResumeFailed.set(false);
    this.orders
      .resumeInvoicePayment(id)
      .pipe(
        finalize(() => this.guestResuming.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (action) => {
          if (action?.state === 'requires_action' && action.redirect_url) {
            try {
              const redirect = new URL(action.redirect_url);
              if (redirect.protocol !== 'https:') throw new Error('Expected a secure gateway URL.');
              window.location.assign(redirect.href);
              return;
            } catch {
              this.guestResumeFailed.set(true);
            }
          }
          this.fetch();
        },
        error: () => this.guestResumeFailed.set(true),
      });
  }
}

function numericId(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}
