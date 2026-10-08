import { Injectable, computed, inject, signal } from '@angular/core';
import { finalize } from 'rxjs';

import { EngagementApi } from '@core/api/engagement.api';
import { MoneyApi } from '@core/api/money.api';
import { OrdersApi } from '@core/api/orders.api';
import { OrderStatus } from '@domain/enums/order-status.enum';
import { Invoice } from '@domain/models/commerce.model';
import { LoyaltyAccount, WalletAccount } from '@domain/models/money-loyalty.model';

/**
 * Small cache shared by the account shell and its pages so the nav badges,
 * the overview KPIs and the individual pages do not each refetch the same
 * resources. Every `load*` is idempotent; `refresh*` forces a new request.
 */
@Injectable({ providedIn: 'root' })
export class AccountStore {
  private readonly orders = inject(OrdersApi);
  private readonly money = inject(MoneyApi);
  private readonly engagement = inject(EngagementApi);

  readonly invoices = signal<Invoice[]>([]);
  readonly invoicesLoaded = signal(false);
  readonly invoicesLoading = signal(false);

  readonly wallets = signal<WalletAccount[]>([]);
  readonly walletLoaded = signal(false);
  readonly walletLoading = signal(false);

  readonly loyalty = signal<LoyaltyAccount | null>(null);
  readonly loyaltyLoaded = signal(false);
  readonly loyaltyLoading = signal(false);

  readonly unreadNotifications = signal(0);
  readonly notificationsLoaded = signal(false);

  readonly primaryWallet = computed(() => this.wallets().find((w) => w.status === 'active') ?? this.wallets()[0] ?? null);
  readonly openOrders = computed(() =>
    this.invoices()
      .flatMap((invoice) => invoice.orders ?? [])
      .filter((order) => isOpen(order.status)),
  );
  readonly latestInvoice = computed(() => this.invoices()[0] ?? null);
  readonly shippedOrder = computed(() => {
    const orders = this.invoices().flatMap((invoice) =>
      (invoice.orders ?? []).map((order) => ({ invoice, order })),
    );
    return (
      orders.find(({ order }) => order.status === OrderStatus.Shipped) ??
      orders.find(({ order }) => isOpen(order.status)) ??
      null
    );
  });

  loadInvoices(force = false): void {
    if (this.invoicesLoading() || (this.invoicesLoaded() && !force)) {
      return;
    }
    this.invoicesLoading.set(true);
    this.orders
      .invoices({ per_page: 25 })
      .pipe(finalize(() => this.invoicesLoading.set(false)))
      .subscribe({
        next: (page) => {
          this.invoices.set(page.items);
          this.invoicesLoaded.set(true);
        },
        error: () => this.invoicesLoaded.set(true),
      });
  }

  /** Replace one invoice in the cache after a mutation (cancel, pay). */
  patchInvoice(invoice: Invoice): void {
    this.invoices.update((list) => {
      const index = list.findIndex((entry) => entry.id === invoice.id);
      if (index < 0) {
        return [invoice, ...list];
      }
      const next = [...list];
      next[index] = invoice;
      return next;
    });
  }

  loadWallet(force = false): void {
    if (this.walletLoading() || (this.walletLoaded() && !force)) {
      return;
    }
    this.walletLoading.set(true);
    this.money
      .walletAccounts()
      .pipe(finalize(() => this.walletLoading.set(false)))
      .subscribe({
        next: (accounts) => {
          this.wallets.set(accounts);
          this.walletLoaded.set(true);
        },
        error: () => this.walletLoaded.set(true),
      });
  }

  loadLoyalty(force = false): void {
    if (this.loyaltyLoading() || (this.loyaltyLoaded() && !force)) {
      return;
    }
    this.loyaltyLoading.set(true);
    this.money
      .loyaltyAccount()
      .pipe(finalize(() => this.loyaltyLoading.set(false)))
      .subscribe({
        next: (account) => {
          this.loyalty.set(account ?? null);
          this.loyaltyLoaded.set(true);
        },
        error: () => this.loyaltyLoaded.set(true),
      });
  }

  loadUnread(force = false): void {
    if (this.notificationsLoaded() && !force) {
      return;
    }
    this.engagement.notifications({ per_page: 1, unread: 1 }).subscribe({
      next: (page) => {
        this.unreadNotifications.set(page.pagination.total);
        this.notificationsLoaded.set(true);
      },
      error: () => this.notificationsLoaded.set(true),
    });
  }

  setUnread(count: number): void {
    this.unreadNotifications.set(Math.max(0, count));
  }
}

function isOpen(status: OrderStatus): boolean {
  return status !== OrderStatus.Delivered && status !== OrderStatus.Cancelled && status !== OrderStatus.Refunded;
}
