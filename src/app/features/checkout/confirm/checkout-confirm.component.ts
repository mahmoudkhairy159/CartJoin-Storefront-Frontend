import { DOCUMENT, DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ArrowRight, Download, ExternalLink, LucideAngularModule } from 'lucide-angular';

import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { InvoiceStatus } from '@domain/enums/order-status.enum';
import { Invoice } from '@domain/models/commerce.model';
import { SkeletonComponent } from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { CheckoutStore } from '../checkout.store';
import { downloadBlob } from '../../commerce-common/download';
import { provideLucideIcons } from '@shared/icons';
import { TestPaymentComponent } from '../../commerce-common/test-payment.component';
import { Payment } from '@domain/models/commerce.model';
import { GuestAccountComponent } from './guest-account.component';

/**
 * "Shukran, {name}." — one invoice, one order per vendor. When the gateway
 * returned a `redirect_url` the primary CTA hands the customer over to it
 * (`location.assign`) instead of firing the redirect blindly.
 */
@Component({
  selector: 'app-checkout-confirm',
  imports: [RouterLink, TranslatePipe, DatePipe, MoneyPipe, SkeletonComponent, LucideAngularModule, GuestAccountComponent, TestPaymentComponent],
  providers: [provideLucideIcons({ ArrowRight, Download, ExternalLink })],
  templateUrl: './checkout-confirm.component.html',
  styleUrl: './checkout-confirm.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CheckoutConfirmComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly orders = inject(OrdersApi);
  readonly session = inject(SessionStore);
  private readonly toast = inject(ToastService);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly checkout = inject(CheckoutStore);

  readonly invoice = signal<Invoice | null>(this.checkout.lastResult()?.invoice ?? null);
  readonly invoiceClosed = computed(() => this.invoice()?.status === InvoiceStatus.Cancelled);
  readonly paymentOutcome = signal<string | null>(null);
  readonly testPaymentId = signal<number | null>(this.checkout.lastResult()?.payment?.is_test ? this.checkout.lastResult()?.payment?.payment_id ?? null : null);
  readonly loading = signal(!this.invoice());
  readonly downloading = signal(false);
  readonly redirectUrl = signal<string | null>(readRedirect(this.router, this.checkout));
  readonly firstName = computed(() => (this.session.customer()?.name ?? '').split(' ')[0] ?? '');
  readonly orderCount = computed(
    () => this.invoice()?.orders?.length ?? this.invoice()?.orders_count ?? 0,
  );
  readonly vendorNames = computed(() =>
    (this.invoice()?.orders ?? [])
      .map((order) => order.vendor?.name)
      .filter((name): name is string => !!name)
      .join(' Â· '),
  );
  readonly paymentLabel = computed(() => {
    const invoice = this.invoice();
    return (
      invoice?.payment_method_label ??
      invoice?.payment?.provider_label ??
      invoice?.payment?.provider ??
      ''
    );
  });
  readonly proofExpiresAt = computed(() => {
    const result = this.checkout.lastResult();
    const invoice = this.invoice();
    if (this.invoiceClosed() || invoice?.paid_at) return null;
    return invoice && result?.invoice.id === invoice.id ? result?.payment?.proof_expires_at : null;
  });
  readonly pointsEarned = computed(() => this.invoice()?.points_earned ?? null);

  constructor() {
    const id = this.route.snapshot.paramMap.get('invoiceId');
    if (id && id !== 'latest') {
      if (String(this.checkout.lastResult()?.invoice?.id) !== id) this.testPaymentId.set(null);
      this.orders
        .invoice(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (invoice) => {
            if (invoice) {
              this.invoice.set(invoice);
              this.testPaymentId.set(invoice.payment?.test_actions_available ? invoice.payment.id : null);
            }
            this.loading.set(false);
          },
          error: () => this.loading.set(false),
        });
    } else {
      this.loading.set(false);
    }
  }

  paymentSimulated(payment: Payment): void {
    this.testPaymentId.set(null);
    this.paymentOutcome.set(payment.status === 'paid' ? 'testPayment.succeeded' : 'testPayment.failed');
    const invoice = this.invoice();
    if (!invoice) return;
    this.orders.invoice(invoice.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (updated) => { if (updated) this.invoice.set(updated); }, error: () => undefined,
    });
    this.toast.show(payment.status === 'paid' ? 'testPayment.succeeded' : 'testPayment.failed');
  }

  continueToPayment(): void {
    const url = this.redirectUrl();
    if (url) {
      this.document.location.assign(url);
    }
  }

  downloadPdf(): void {
    const invoice = this.invoice();
    if (!invoice || this.downloading()) {
      return;
    }
    this.downloading.set(true);
    this.orders
      .invoicePdf(invoice.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          downloadBlob(blob, `${invoice.invoice_number}.pdf`);
          this.downloading.set(false);
        },
        error: () => {
          this.downloading.set(false);
          this.toast.show('account.pdfUnavailable', { tone: 'danger' });
        },
      });
  }
}

function readRedirect(router: Router, checkout: CheckoutStore): string | null {
  const state = router.lastSuccessfulNavigation()?.extras.state as
    { redirectUrl?: string | null } | undefined;
  return state?.redirectUrl ?? checkout.lastResult()?.payment?.redirect_url ?? null;
}
