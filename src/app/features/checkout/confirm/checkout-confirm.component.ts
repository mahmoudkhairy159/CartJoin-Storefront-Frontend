import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { InvoiceStatus, invoiceDocumentTitle } from '@domain/enums/order-status.enum';
import { Invoice } from '@domain/models/commerce.model';
import { SkeletonComponent } from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { CheckoutStore } from '../checkout.store';
import { downloadBlob } from '../../commerce-common/download';
import { Payment } from '@domain/models/commerce.model';
import { InvoicePaymentActionComponent } from '../../commerce-common/invoice-payment-action.component';
import { GuestAccountComponent } from './guest-account.component';
import { IconComponent } from '@shared/icons';

/**
 * "Shukran, {name}." — one invoice, one order per vendor. When the gateway
 * can be resumed from the invoice after a pause or provider error.
 */
@Component({
  selector: 'app-checkout-confirm',
  imports: [RouterLink, TranslatePipe, MoneyPipe, SkeletonComponent, IconComponent, GuestAccountComponent, InvoicePaymentActionComponent],
  templateUrl: './checkout-confirm.component.html',
  styleUrl: './checkout-confirm.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CheckoutConfirmComponent {
  readonly invoiceDocumentTitle = invoiceDocumentTitle;
  private readonly route = inject(ActivatedRoute);
  private readonly orders = inject(OrdersApi);
  readonly session = inject(SessionStore);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly checkout = inject(CheckoutStore);

  private readonly invoiceId = this.route.snapshot.paramMap.get('invoiceId');
  readonly claimed = signal(false);
  readonly retained = signal(false);
  readonly invoice = linkedSignal({
    source: this.checkout.owner,
    computation: (): Invoice | null => null,
  });
  readonly invoiceClosed = computed(() => this.invoice()?.status === InvoiceStatus.Cancelled);
  readonly invoicePaid = computed(() => {
    const invoice = this.invoice();
    return (invoice?.document_status ?? invoice?.status) === InvoiceStatus.Paid;
  });
  readonly paymentOutcome = signal<string | null>(null);
  readonly loading = signal(!this.invoice());
  readonly downloading = signal(false);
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
  readonly pointsEarned = computed(() => this.invoice()?.points_earned ?? null);

  constructor() {
    const id = this.invoiceId;
    const owner = this.checkout.owner();
    if (id && /^[1-9]\d*$/.test(id) && (owner.signedIn || owner.guestToken)) {
      this.orders
        .invoice(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (invoice) => {
            if (owner === this.checkout.owner() && String(invoice?.id) === id && invoice) {
              this.invoice.set(invoice);
            }
            this.loading.set(false);
          },
          error: () => {
            this.loading.set(false);
          },
        });
    } else {
      this.loading.set(false);
    }
  }

  afterClaim(retained: boolean): void {
    this.invoice.set(null);
    this.claimed.set(true);
    this.retained.set(retained);
    this.checkout.reset();
  }

  paymentSimulated(payment: Payment): void {
    this.paymentOutcome.set(payment.status === 'paid' ? 'testPayment.succeeded' : 'testPayment.failed');
    const invoice = this.invoice();
    if (!invoice) return;
    const owner = this.checkout.owner();
    this.orders.invoice(invoice.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (updated) => {
        if (updated?.id === invoice.id && owner === this.checkout.owner()) this.invoice.set(updated);
      },
      error: () => undefined,
    });
    this.toast.show(payment.status === 'paid' ? 'testPayment.succeeded' : 'testPayment.failed');
  }

  downloadPdf(): void {
    const invoice = this.invoice();
    if (!invoice || this.downloading()) {
      return;
    }
    const owner = this.checkout.owner();
    this.downloading.set(true);
    this.orders
      .invoicePdf(invoice.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          this.downloading.set(false);
          if (owner !== this.checkout.owner()) return;
          if (blob) {
            downloadBlob(blob, `${invoice.invoice_number}.pdf`);
          } else {
            this.toast.show('account.pdfPending');
          }
        },
        error: () => {
          this.downloading.set(false);
          this.toast.show('account.pdfUnavailable', { tone: 'danger' });
        },
      });
  }
}
