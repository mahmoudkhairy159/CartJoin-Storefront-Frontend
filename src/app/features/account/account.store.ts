import { Injectable, computed, inject, linkedSignal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, catchError, defer, filter, finalize, takeUntil, throwError } from 'rxjs';

import { offsetPageParams } from '@cartjoin/dashboard-core/pagination';
import { EngagementApi } from '@core/api/engagement.api';
import { MoneyApi } from '@core/api/money.api';
import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { Paginated } from '@core/models/paginated.model';
import { TenantService } from '@core/tenant/tenant.service';
import { OrderStatus, orderStep } from '@domain/enums/order-status.enum';
import { Invoice } from '@domain/models/commerce.model';
import { LoyaltyAccount, WalletAccount } from '@domain/models/money-loyalty.model';

interface AccountData {
  invoices: Invoice[];
  wallet: { page: Paginated<WalletAccount> | null; primary: WalletAccount | null };
  loyalty: LoyaltyAccount | null;
  unread: number;
}

type AccountCache = {
  [Key in keyof AccountData]: {
    value: AccountData[Key];
    loaded: boolean;
    loading: boolean;
  };
};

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
  private unreadRevision = 0;

  private readonly session = inject(SessionStore);
  private readonly tenant = inject(TenantService);

  readonly scope = computed(() => this.session.isAuthenticated()
    ? JSON.stringify([this.tenant.tenantId(), this.session.generation()])
    : null);
  private readonly scopeChanges = toObservable(this.scope);
  private readonly cache = linkedSignal({
    source: this.scope,
    computation: (): AccountCache => ({
      invoices: { value: [], loaded: false, loading: false },
      wallet: { value: { page: null, primary: null }, loaded: false, loading: false },
      loyalty: { value: null, loaded: false, loading: false },
      unread: { value: 0, loaded: false, loading: false },
    }),
  });

  readonly invoices = computed(() => this.cache().invoices.value);
  readonly invoicesLoaded = computed(() => this.cache().invoices.loaded);
  readonly invoicesLoading = computed(() => this.cache().invoices.loading);
  readonly walletPage = computed(() => this.cache().wallet.value.page);
  readonly wallets = computed(() => this.walletPage()?.items ?? []);
  readonly walletLoaded = computed(() => this.cache().wallet.loaded);
  readonly walletLoading = computed(() => this.cache().wallet.loading);
  readonly loyalty = computed(() => this.cache().loyalty.value);
  readonly loyaltyLoaded = computed(() => this.cache().loyalty.loaded);
  readonly loyaltyLoading = computed(() => this.cache().loyalty.loading);
  readonly unreadNotifications = computed(() => this.cache().unread.value);
  readonly notificationsLoaded = computed(() => this.cache().unread.loaded);

  readonly primaryWallet = computed(() => this.cache().wallet.value.primary);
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
      orders.find(({ order }) => orderStep(order.status) === 3) ??
      orders.find(({ order }) => isOpen(order.status)) ??
      null
    );
  });

  request<T>(source: Observable<T>): Observable<T> {
    return defer(() => {
      const scope = this.scope();
      if (scope === null) return EMPTY;
      return source.pipe(
        filter(() => this.scope() === scope),
        catchError((error: unknown) => this.scope() === scope ? throwError(() => error) : EMPTY),
        takeUntil(this.scopeChanges.pipe(filter((value) => value !== scope && this.scope() !== scope))),
      );
    });
  }

  loadInvoices(force = false): void {
    this.load('invoices', this.orders.invoices({ per_page: 25 }), (page) => page.items, force);
  }

  /** Replace an invoice after an account-scoped mutation. */
  patchInvoice(invoice: Invoice): void {
    if (this.scope() === null) return;
    const invoices = this.invoices();
    const index = invoices.findIndex((entry) => entry.id === invoice.id);
    if (index < 0) return;
    const next = [...invoices];
    next[index] = invoice;
    this.patch('invoices', { value: next });
  }

  loadWallet(force = false, page = this.walletPage()?.pagination.current_page ?? 1): void {
    this.load(
      'wallet',
      this.money.walletAccounts(offsetPageParams(page)),
      (result) => ({
        page: result,
        primary:
          result.pagination.current_page === 1 ? (result.items[0] ?? null) : this.primaryWallet(),
      }),
      force || page !== this.walletPage()?.pagination.current_page,
    );
  }

  loadLoyalty(force = false): void {
    this.load('loyalty', this.money.loyaltyAccount(), (account) => account ?? null, force);
  }

  loadUnread(force = false): void {
    const revision = this.unreadRevision;
    this.load(
      'unread',
      this.engagement.notificationUnreadCount(),
      (result) => this.unreadRevision === revision
        ? (result?.unread_count ?? this.unreadNotifications())
        : this.unreadNotifications(),
      force,
    );
  }

  setUnread(count: number): void {
    if (this.scope() === null) return;

    this.unreadRevision++;
    this.patch('unread', { value: Math.max(0, count), loaded: true });
  }

  private load<Key extends keyof AccountData, Result>(
    key: Key,
    source: Observable<Result>,
    select: (result: Result) => AccountData[Key],
    force: boolean,
  ): void {
    const scope = this.scope();
    const { loaded, loading } = this.cache()[key];
    if (scope === null || loading || (loaded && !force)) return;

    this.patch(key, { loading: true });
    this.request(source)
      .pipe(finalize(() => {
        if (scope === this.scope()) this.patch(key, { loading: false });
      }))
      .subscribe({
        next: (result) => this.patch(key, { value: select(result), loaded: true }),
        error: () => {
          if (scope === this.scope()) this.patch(key, { loaded: key !== 'wallet' && key !== 'unread' });
        },
      });
  }

  private patch<Key extends keyof AccountData>(key: Key, change: { value?: AccountData[Key]; loading?: boolean; loaded?: boolean }): void {
    this.cache.update((state) => ({ ...state, [key]: { ...state[key], ...change } }));
  }
}

function isOpen(status: OrderStatus | string): boolean {
  const step = orderStep(status);
  return (
    (step >= 0 && step < 4) ||
    status === OrderStatus.RefundRequested ||
    String(status) === 'refund_requested'
  );
}
