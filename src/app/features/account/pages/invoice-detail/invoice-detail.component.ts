import { OrderFulfillmentProgressComponent } from '../../shared/order-fulfillment-progress.component';
import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FileDown, Link, LucideAngularModule } from 'lucide-angular';

import { OrdersApi } from '@core/api/orders.api';
import { ToastService } from '@core/notifications/toast.service';
import { InvoiceStatus } from '@domain/enums/order-status.enum';
import { CreditNote, Invoice } from '@domain/models/commerce.model';
import { addMoney } from '@domain/money';
import {
  EmptyStateComponent,
  PhotoComponent,
  SkeletonComponent,
  StatusBadgeComponent,
} from '@shared/components';
import { provideLucideIcons } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { InvoicePaymentActionComponent } from '../../../commerce-common/invoice-payment-action.component';
import { downloadBlob, shortRef } from '../../../commerce-common/download';
import { AccountStore } from '../../account.store';
import { InvoiceCardComponent } from '../../shared/invoice-card/invoice-card.component';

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
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ FileDown, Link })],
  templateUrl: './invoice-detail.component.html',
  styleUrl: './invoice-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvoiceDetailComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(OrdersApi);
  private readonly toast = inject(ToastService);
  private readonly store = inject(AccountStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly invoice = signal<Invoice | null>(null);
  readonly loading = signal(true);
  readonly notFound = signal(false);
  readonly downloading = signal(false);
  readonly creditNotes = signal<CreditNote[]>([]);

  readonly currency = computed(() => this.invoice()?.currency ?? 'EGP');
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
  readonly paymentLabel = computed(() => {
    const invoice = this.invoice();
    return (
      invoice?.payment_method_label ??
      invoice?.payment?.provider_label ??
      invoice?.payment?.provider ??
      '—'
    );
  });
  readonly shortKey = computed(() => shortRef(this.invoice()?.idempotency_key));

  constructor() {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    this.store.request(this.api.invoice(id))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (invoice) => {
          this.invoice.set(invoice ?? null);
          this.notFound.set(!invoice);
          this.loading.set(false);
          if (invoice?.credit_notes) {
            this.creditNotes.set(invoice.credit_notes);
          } else if (invoice) {
            this.loadCreditNotes(invoice);
          }
        },
        error: () => {
          this.loading.set(false);
          this.notFound.set(true);
        },
      });
  }

  onChanged(invoice: Invoice): void {
    this.invoice.set(invoice);
    this.store.patchInvoice(invoice);
  }

  downloadPdf(): void {
    const invoice = this.invoice();
    if (!invoice || this.downloading()) {
      return;
    }
    this.downloading.set(true);
    this.api
      .invoicePdf(invoice.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          if (blob) {
            downloadBlob(blob, `${invoice.invoice_number}.pdf`);
          } else {
            this.toast.show('account.pdfPending');
          }
          this.downloading.set(false);
        },
        error: () => {
          this.downloading.set(false);
          this.toast.show('account.pdfUnavailable', { tone: 'danger' });
        },
      });
  }

  share(): void {
    void navigator.clipboard
      ?.writeText(location.href)
      .then(() => this.toast.show('account.linkCopied'));
  }

  private loadCreditNotes(invoice: Invoice): void {
    this.api
      .creditNotes({ invoice_id: invoice.id })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) =>
          this.creditNotes.set(
            page.items.filter(
              (note) => !note.invoice_number || note.invoice_number === invoice.invoice_number,
            ),
          ),
        error: () => undefined,
      });
  }
}
