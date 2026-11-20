import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Download, LucideAngularModule } from 'lucide-angular';

import { ApiClient } from '@core/api/api-client.service';
import { finalize } from 'rxjs';
import { OrdersApi } from '@core/api/orders.api';
import { ToastService } from '@core/notifications/toast.service';
import { gradientFor } from '@core/placeholders';
import { CartStore } from '@core/state/cart.store';
import { isPurchaseAvailabilityDenial } from '@core/state/purchase-availability.store';
import {
  InvoiceStatus,
  OrderStatus,
  ShippingStatus,
  invoiceDocumentTitle,
  orderStatusTone,
  orderStep,
} from '@domain/enums/order-status.enum';
import { Invoice, InvoiceItem, Order } from '@domain/models/commerce.model';
import { PhotoComponent, StatusBadgeComponent } from '@shared/components';
import { provideLucideIcons } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { AccountStore } from '../../account.store';
import { downloadBlob } from '../../../commerce-common/download';

const TRACK_STEPS = ['pending', 'confirmed', 'processing', 'shipped', 'delivered'] as const;

/**
 * `.inv` — one invoice with its per-vendor order rows, each carrying the
 * five-step `.track` timeline and the contextual actions (track / cancel /
 * return / review / buy again).
 */
@Component({
  selector: 'app-invoice-card',
  imports: [
    RouterLink,
    DatePipe,
    TranslatePipe,
    MoneyPipe,
    PhotoComponent,
    StatusBadgeComponent,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ Download })],
  templateUrl: './invoice-card.component.html',
  styleUrl: './invoice-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvoiceCardComponent {
  readonly invoiceDocumentTitle = invoiceDocumentTitle;
  private readonly api = inject(OrdersApi);
  private readonly account = inject(AccountStore);
  private readonly cart = inject(CartStore);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly invoice = input.required<Invoice>();
  /** Hide the invoice header when the card sits under an invoice-detail heading. */
  readonly compact = input(false);
  readonly changed = output<Invoice>();

  readonly steps = TRACK_STEPS;
  readonly gradientFor = gradientFor;
  readonly orderStep = orderStep;
  readonly orderStatusTone = orderStatusTone;
  readonly downloading = signal(false);
  private readonly client = inject(ApiClient);
  readonly repeating = signal(false);
  readonly purchasesPaused = this.cart.purchasesPaused;
  readonly cancelling = signal<number | null>(null);

  readonly currency = computed(() => this.invoice().currency);
  readonly orders = computed(() => this.invoice().orders ?? []);
  readonly vendorCount = computed(
    () => new Set(this.orders().map((order) => order.vendor?.id ?? order.id)).size,
  );
  readonly invoiceTone = computed(() => {
    switch (this.invoice().status) {
      case InvoiceStatus.Paid:
      case InvoiceStatus.Credited:
        return 'ok' as const;
      case InvoiceStatus.Cancelled:
        return 'bad' as const;
      case InvoiceStatus.PartiallyPaid:
      case InvoiceStatus.PartiallyCredited:
        return 'info' as const;
      default:
        return 'pending' as const;
    }
  });

  itemsOf(order: Order): InvoiceItem[] {
    if (order.items?.length) {
      return order.items;
    }
    return (this.invoice().items ?? []).filter((item) => item.order_id === order.id);
  }

  canTrack(order: Order): boolean {
    return (
      !!order.shipment ||
      orderStep(order.status) >= 1 ||
      [OrderStatus.RefundRequested, OrderStatus.Refunded].includes(order.status as OrderStatus) ||
      ['refund_requested', 'refunded'].includes(String(order.status))
    );
  }

  canCancel(order: Order): boolean {
    return order.can_cancel ?? (orderStep(order.status) >= 0 && orderStep(order.status) < 3);
  }

  isDelivered(order: Order): boolean {
    return orderStep(order.status) === 4;
  }

  canReturn(order: Order): boolean {
    const shipping = order.shipping_status;
    return (
      order.can_return ??
      (this.isDelivered(order) ||
        shipping === ShippingStatus.Shipped ||
        shipping === ShippingStatus.Delivered ||
        ['shipped', 'delivered'].includes(String(shipping)))
    );
  }

  downloadPdf(): void {
    if (this.downloading()) {
      return;
    }
    this.downloading.set(true);
    const invoice = this.invoice();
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

  cancel(order: Order): void {
    if (this.cancelling() !== null) {
      return;
    }
    this.cancelling.set(order.id);
    this.account
      .request(this.api.cancelOrder(this.invoice().id, order.id))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.cancelling.set(null);
          const patched: Invoice = {
            ...this.invoice(),
            orders: this.orders().map((entry) =>
              entry.id === order.id
                ? { ...entry, ...(updated ?? {}), status: OrderStatus.Cancelled, can_cancel: false }
                : entry,
            ),
          };
          this.changed.emit(patched);
          this.toast.show('account.orderCancelled');
        },
        error: () => this.cancelling.set(null),
      });
  }

  buyAgain(order: Order): void {
    if (this.repeating() || this.purchasesPaused()) return;
    this.repeating.set(true);
    this.cart
      .append(() => this.client.put(`cart/from-orders/${order.id}`))
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.repeating.set(false)),
      )
      .subscribe({
        next: () => {
          this.cart.refresh();
          this.toast.show('account.addedAgain', { tone: 'success' });
        },
        error: (error: unknown) => {
          if (!isPurchaseAvailabilityDenial(error)) {
            this.toast.show('account.buyAgainUnavailable', { tone: 'danger' });
          }
        },
      });
  }
}
