import { DatePipe, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  afterRenderEffect,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription, finalize } from 'rxjs';

import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { TenantService } from '@core/tenant/tenant.service';
import { InvoicePaymentStatus } from '@domain/models/commerce.model';
import { invoiceStatusKey, paymentStatusKey } from '@domain/enums/order-status.enum';
import { SkeletonComponent } from '@shared/components';
import { IconComponent } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { InvoicePaymentActionComponent } from '../../commerce-common/invoice-payment-action.component';
import { runPaymentPolling } from '../../commerce-common/payment-polling';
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

  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  private readonly invoiceId = computed(() =>
    this.owner() === this.initialOwner ? numericId(this.query().get('invoice')) : null,
  );
  private request?: Subscription;
  private readonly paidHeading = viewChild<ElementRef<HTMLHeadingElement>>('paidHeading');
  private retryFocus?: HTMLElement;

  readonly state = linkedSignal({
    source: this.invoiceId,
    computation: (id): 'loading' | 'ready' | 'invalid' | 'error' => (id ? 'loading' : 'invalid'),
  });
  readonly status = linkedSignal({
    source: this.invoiceId,
    computation: (): InvoicePaymentStatus | null => null,
  });
  readonly refreshing = signal(false);
  private readonly pollingInvoice = computed(() => {
    const status = this.status();
    return status && isTerminalPayment(status) ? null : this.invoiceId();
  });
  readonly pollEnded = linkedSignal({ source: this.pollingInvoice, computation: () => false });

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

  readonly returnUrl = computed(() => `/checkout/payment-return?invoice=${this.invoiceId()}`);

  constructor() {
    effect((onCleanup) => {
      this.retryFocus = undefined;
      if (!this.invoiceId()) return;
      untracked(() => this.fetch());
      onCleanup(() => this.request?.unsubscribe());
    });
    // Timers stay out of SSR; the client picks up polling after hydration.
    if (!this.browser) return;
    afterRenderEffect(() => {
      const heading = this.paidHeading()?.nativeElement;
      if (!heading || !this.retryFocus) return;
      if (heading.ownerDocument.activeElement === this.retryFocus) heading.focus();
      this.retryFocus = undefined;
    });
    // A retry or a manual check can move the same invoice back to pending.
    // Start one window per transition, never one per response.
    effect((onCleanup) => {
      const id = this.pollingInvoice();
      if (!id) return;
      onCleanup(
        runPaymentPolling({
          tick: () => this.fetch(),
          isDone: () => this.pollingInvoice() !== id,
          onEnd: () => {
            if (this.pollingInvoice() === id) this.pollEnded.set(true);
          },
        }),
      );
    });
  }

  /** Keep the keyboard's place when the retry button is disabled and removed. */
  protected keepRetryFocus(event: MouseEvent, result: HTMLElement): void {
    if (
      event.detail !== 0 ||
      !(event.target instanceof HTMLButtonElement) ||
      event.target !== result.ownerDocument.activeElement
    )
      return;
    this.retryFocus = result;
    result.focus({ preventScroll: true });
  }

  fetch(): void {
    const id = this.invoiceId();
    if (!id || this.refreshing()) return;
    this.refreshing.set(true);
    this.request = this.orders
      .invoicePaymentStatus(id)
      .pipe(
        finalize(() => this.refreshing.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (status) => {
          if (id !== this.invoiceId()) return;
          const current = status?.invoice_id === id ? status : null;
          this.status.set(current);
          this.state.set(current ? 'ready' : 'error');
        },
        error: () => {
          if (id === this.invoiceId() && !this.status()) this.state.set('error');
        },
      });
  }
}

function numericId(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}
