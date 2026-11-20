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
import { ArrowRight, LucideAngularModule } from 'lucide-angular';
import { finalize } from 'rxjs';

import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { InvoicePaymentStatus } from '@domain/models/commerce.model';
import { InvoiceStatus, invoiceStatusKey } from '@domain/enums/order-status.enum';
import { SkeletonComponent } from '@shared/components';
import { provideLucideIcons } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { InvoicePaymentActionComponent } from '../../commerce-common/invoice-payment-action.component';
import { runPaymentPolling } from '../../commerce-common/payment-polling';
import { paymentStatusKey } from '../../account/pages/payments/payments.component';

/** Payment states that end the gateway wait (no further polling can change them). */
const TERMINAL_PAYMENT_KEYS = ['paid', 'failed', 'expired', 'refunded', 'partial_refund'];
/** Invoice states that close the invoice itself. */
const CLOSED_INVOICE_KEYS = ['paid', 'cancelled', 'credited', 'partially_credited'];

function isTerminalPayment(status: InvoicePaymentStatus): boolean {
  return (
    CLOSED_INVOICE_KEYS.includes(invoiceStatusKey(status.invoice_status)) ||
    TERMINAL_PAYMENT_KEYS.includes(paymentStatusKey(status.payment_status))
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
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ ArrowRight })],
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
    return (
      !!status &&
      ['cancelled', 'credited', 'partially_credited'].includes(
        invoiceStatusKey(status.invoice_status),
      )
    );
  });
  readonly paymentFailed = computed(() => {
    const status = this.status();
    return !!status && ['failed', 'expired'].includes(paymentStatusKey(status.payment_status));
  });
  readonly paymentExpired = computed(
    () => this.status() !== null && paymentStatusKey(this.status()!.payment_status) === 'expired',
  );

  /** Resume-payment needs a session; guests are sent to sign-in and bounced back. */
  readonly returnUrl = `/checkout/payment-return${this.invoiceId ? `?invoice=${this.invoiceId}` : ''}`;

  constructor() {
    if (!this.invoiceId) return;
    this.fetch();
    // Timers stay out of SSR; the client picks up polling after hydration.
    if (!this.browser) return;
    const stop = runPaymentPolling({
      tick: () => this.fetch(),
      isDone: () => this.status() !== null && isTerminalPayment(this.status()!),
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
}

function numericId(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}
