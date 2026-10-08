import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { InvoiceStatus, OrderStatus } from '@domain/enums/order-status.enum';
import { Invoice } from '@domain/models/commerce.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { RevealDirective, RevealStaggerDirective } from '@shared/effects';
import { AccountStore } from '../../account.store';
import { InvoiceCardComponent } from '../../shared/invoice-card/invoice-card.component';

type Filter = 'all' | 'open' | 'delivered' | 'cancelled';

/** Invoices & orders: filter chips + search over invoice / order numbers. */
@Component({
  selector: 'app-account-orders',
  imports: [
    RouterLink,
    TranslatePipe,
    SkeletonComponent,
    EmptyStateComponent,
    RevealDirective,
    RevealStaggerDirective,
    InvoiceCardComponent,
  ],
  templateUrl: './orders.component.html',
  styleUrl: './orders.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrdersComponent {
  readonly store = inject(AccountStore);
  readonly filters: Filter[] = ['all', 'open', 'delivered', 'cancelled'];
  readonly filter = signal<Filter>('all');
  readonly query = signal('');

  readonly visible = computed(() => {
    const needle = this.query().trim().toLowerCase();
    return this.store
      .invoices()
      .filter((invoice) => matchesFilter(invoice, this.filter()))
      .filter((invoice) => !needle || matchesQuery(invoice, needle));
  });

  constructor() {
    this.store.loadInvoices(true);
  }

  onChanged(invoice: Invoice): void {
    this.store.patchInvoice(invoice);
  }

  onSearch(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }
}

function matchesFilter(invoice: Invoice, filter: Filter): boolean {
  const orders = invoice.orders ?? [];
  switch (filter) {
    case 'open':
      return orders.some(
        (order) =>
          order.status !== OrderStatus.Delivered &&
          order.status !== OrderStatus.Cancelled &&
          order.status !== OrderStatus.Refunded,
      ) || (orders.length === 0 && invoice.status !== InvoiceStatus.Cancelled);
    case 'delivered':
      return orders.some((order) => order.status === OrderStatus.Delivered);
    case 'cancelled':
      return invoice.status === InvoiceStatus.Cancelled || orders.some((order) => order.status === OrderStatus.Cancelled);
    default:
      return true;
  }
}

function matchesQuery(invoice: Invoice, needle: string): boolean {
  if (invoice.invoice_number.toLowerCase().includes(needle)) {
    return true;
  }
  return (invoice.orders ?? []).some(
    (order) =>
      order.order_number.toLowerCase().includes(needle) || (order.vendor?.name ?? '').toLowerCase().includes(needle),
  );
}
