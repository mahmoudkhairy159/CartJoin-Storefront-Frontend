import { OrderFulfillmentProgressComponent } from '../../shared/order-fulfillment-progress.component';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { defaultIfEmpty, finalize } from 'rxjs';

import { OrdersApi } from '@core/api/orders.api';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { ToastService } from '@core/notifications/toast.service';
import {
  BadgeTone,
  InvoiceStatus,
  invoiceDocumentTitle,
  invoiceStatusKey,
} from '@domain/enums/order-status.enum';
import { CreditNote, Invoice, Payment } from '@domain/models/commerce.model';
import { addMoney } from '@domain/money';
import { paymentStatusKey } from '../payments/payments.component';
import {
  EmptyStateComponent,
  PhotoComponent,
  SkeletonComponent,
  StatusBadgeComponent,
} from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { InvoicePaymentActionComponent } from '../../../commerce-common/invoice-payment-action.component';
import { downloadBlob, shortRef } from '../../../commerce-common/download';
import { AccountStore } from '../../account.store';
import { BuyerOrderChangeRequestsComponent } from '../../shared/buyer-order-changes/buyer-order-change-requests.component';
import { InvoiceCardComponent } from '../../shared/invoice-card/invoice-card.component';
import { IconComponent } from '@shared/icons';

/** One invoice: KPIs, PDF, its orders, the items table and credit notes. */
@Component({
  selector: 'app-invoice-detail',
  imports: [
    OrderFulfillmentProgressComponent,
    RouterLink,
    DatePipe,
    TranslatePipe,
    MoneyPipe,
    PhotoComponent,
    SkeletonComponent,
    EmptyStateComponent,
    StatusBadgeComponent,
    InvoiceCardComponent,
    InvoicePaymentActionComponent,
    BuyerOrderChangeRequestsComponent,
    IconComponent,
  ],
  templateUrl: './invoice-detail.component.html',
  styleUrl: './invoice-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvoiceDetailComponent {
  readonly invoiceDocumentTitle = invoiceDocumentTitle;
  readonly paymentStatusKey = paymentStatusKey;
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(OrdersApi);
  private readonly toast = inject(ToastService);
  private readonly store = inject(AccountStore);
  private readonly preferences = inject(PreferencesStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private readonly scope = computed(() => ({
    buyer: this.store.scope(),
    id: this.params().get('id'),
  }));
  private readonly reload = signal(0);
  private readonly notesReload = signal(0);

  readonly invoice = linkedSignal({ source: this.scope, computation: (): Invoice | null => null });
  readonly loading = linkedSignal({ source: this.scope, computation: () => true });
  readonly notFound = linkedSignal({ source: this.scope, computation: () => false });
  readonly failed = linkedSignal({ source: this.scope, computation: () => false });
  readonly downloading = linkedSignal({ source: this.scope, computation: () => false });
  readonly creditNotes = linkedSignal({
    source: this.invoice,
    computation: (invoice): CreditNote[] => invoice?.credit_notes ?? [],
  });
  readonly notesLoading = linkedSignal({ source: this.invoice, computation: () => false });
  readonly notesFailed = linkedSignal({ source: this.invoice, computation: () => false });

  readonly currency = computed(() => this.invoice()?.currency);
  readonly items = computed(() => {
    const invoice = this.invoice();
    if (!invoice) {
      return [];
    }
    // Order items carry the product name + snapshot image; bare invoice
    // items are the fallback (older invoices without the order breakdown).
    const orderItems = (invoice.orders ?? []).flatMap((order) =>
      (order.items ?? []).map((item) => ({ ...item, vendor: item.vendor ?? order.vendor ?? null })),
    );
    if (orderItems.length) {
      return orderItems;
    }
    return invoice.items ?? [];
  });
  readonly discounts = computed(() => {
    const invoice = this.invoice();
    return addMoney(invoice?.discount_total);
  });
  readonly tone = computed(() => {
    switch (this.invoice()?.status) {
      case InvoiceStatus.Paid:
      case InvoiceStatus.Credited:
        return 'ok' as const;
      case InvoiceStatus.Cancelled:
        return 'bad' as const;
      default:
        return 'pending' as const;
    }
  });
  /** A DRAFT invoice has not been issued yet — read it as "pending payment". */
  readonly isDraft = computed(() => invoiceStatusKey(this.invoice()?.status ?? '') === 'draft');
  /** The invoice's own payment ledger, exactly as the response carries it. */
  readonly payments = computed<Payment[]>(() => {
    const invoice = this.invoice();
    if (invoice?.payments?.length) {
      return invoice.payments;
    }
    return invoice?.payment ? [invoice.payment] : [];
  });
  paymentTone(status: Payment['status']): BadgeTone {
    switch (paymentStatusKey(status)) {
      case 'paid':
        return 'ok';
      case 'failed':
      case 'expired':
        return 'bad';
      case 'refunded':
      case 'partial_refund':
        return 'info';
      default:
        return 'pending';
    }
  }
  readonly paymentLabel = computed(() => {
    const invoice = this.invoice();
    const payment = this.payments()[0];
    return invoice?.payment_method_label ?? payment?.provider_label ?? payment?.provider ?? '—';
  });
  readonly shortKey = computed(() => shortRef(this.invoice()?.idempotency_key));

  constructor() {
    effect((onCleanup) => {
      const scope = this.scope();
      this.preferences.language();
      this.reload();
      this.loading.set(true);
      this.notFound.set(false);
      this.failed.set(false);
      if (scope.buyer === null || scope.id === null) return;

      const request = this.store
        .request(this.api.invoice(scope.id).pipe(defaultIfEmpty(undefined)))
        .subscribe({
          next: (invoice) => {
            if (this.scope() !== scope) return;
            this.invoice.set(invoice ?? null);
            this.failed.set(!invoice);
            this.loading.set(false);
          },
          error: (error: unknown) => {
            if (this.scope() !== scope) return;
            const missing = error instanceof HttpErrorResponse && error.status === 404;
            this.loading.set(false);
            this.notFound.set(missing);
            this.failed.set(!missing);
          },
        });
      onCleanup(() => request.unsubscribe());
    });

    effect((onCleanup) => {
      const invoice = this.invoice();
      this.notesReload();
      if (!invoice || invoice.credit_notes) return;
      this.notesLoading.set(true);
      this.notesFailed.set(false);

      const request = this.store
        .request(this.api.creditNotes({ invoiceId: invoice.id }).pipe(defaultIfEmpty(null)))
        .subscribe({
          next: (page) => {
            if (this.invoice() !== invoice) return;
            if (page) {
              this.creditNotes.set(page.items.filter((note) => note.invoice_id === invoice.id));
            }
            this.notesFailed.set(page === null);
            this.notesLoading.set(false);
          },
          error: () => {
            if (this.invoice() !== invoice) return;
            this.notesLoading.set(false);
            this.notesFailed.set(true);
          },
        });
      onCleanup(() => request.unsubscribe());
    });
  }

  retry(): void {
    this.reload.update((reload) => reload + 1);
  }

  retryCreditNotes(): void {
    this.notesReload.update((reload) => reload + 1);
  }

  onChanged(invoice: Invoice): void {
    if (invoice.id !== this.invoice()?.id) return;
    this.invoice.set(invoice);
    this.store.patchInvoice(invoice);
  }

  downloadPdf(): void {
    const scope = this.scope();
    const invoice = this.invoice();
    if (!invoice || this.downloading()) {
      return;
    }
    this.downloading.set(true);
    this.store
      .request(this.api.invoicePdf(invoice.id))
      .pipe(
        finalize(() => {
          if (this.scope() === scope) this.downloading.set(false);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (blob) => {
          if (this.scope() !== scope) return;
          if (blob) {
            downloadBlob(blob, `${invoice.invoice_number}.pdf`);
          } else {
            this.toast.show('account.pdfPending');
          }
        },
        error: () => {
          if (this.scope() === scope) this.toast.show('account.pdfUnavailable', { tone: 'danger' });
        },
      });
  }

  share(): void {
    void navigator.clipboard
      ?.writeText(location.href)
      .then(() => this.toast.show('account.linkCopied'));
  }
}
