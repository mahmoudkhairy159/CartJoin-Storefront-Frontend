import { ChangeDetectionStrategy, Component, DestroyRef, inject, linkedSignal, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { EMPTY, Subject, catchError, combineLatest, debounceTime, startWith, switchMap } from 'rxjs';

import { OrdersApi } from '@core/api/orders.api';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { Paginated } from '@core/models/paginated.model';
import { Invoice } from '@domain/models/commerce.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { AccountStore } from '../../account.store';
import { BuyerOrderChangeHistoryComponent } from '../../shared/buyer-order-changes/buyer-order-change-history.component';
import { InvoiceCardComponent } from '../../shared/invoice-card/invoice-card.component';

const FILTERS = ['all', 'open', 'delivered', 'cancelled'] as const;
type Filter = typeof FILTERS[number];

@Component({
  selector: 'app-account-orders',
  imports: [RouterLink, TranslatePipe, SkeletonComponent, EmptyStateComponent, InvoiceCardComponent, BuyerOrderChangeHistoryComponent],
  templateUrl: './orders.component.html',
  styleUrl: './orders.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrdersComponent {
  private readonly api = inject(OrdersApi);
  private readonly store = inject(AccountStore);
  private readonly preferences = inject(PreferencesStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly search = new Subject<string>();
  private readonly refresh = new Subject<void>();

  readonly filters = FILTERS;
  readonly filter = signal<Filter>('all');
  readonly query = signal('');
  readonly exactReference = signal('');
  readonly result = linkedSignal({ source: this.store.scope, computation: (): Paginated<Invoice> | null => null });
  readonly loading = linkedSignal({ source: this.store.scope, computation: () => true });
  readonly failed = linkedSignal({ source: this.store.scope, computation: () => false });

  constructor() {
    this.search.pipe(debounceTime(250), takeUntilDestroyed(this.destroyRef))
      .subscribe((query) => {
        if (query.trim() !== this.route.snapshot.queryParamMap.get('search') || this.exactReference()) {
          this.navigate({ search: query.trim() || null, order: null, page: null }, true);
        }
      });

    combineLatest([
      this.route.queryParamMap,
      this.refresh.pipe(startWith(undefined)),
      toObservable(this.store.scope),
      toObservable(this.preferences.language),
    ]).pipe(
      switchMap(([params, , scope]) => {
        const state = FILTERS.find((filter) => filter === params.get('state')) ?? 'all';
        const query = (params.get('search') ?? '').slice(0, 100);
        const exactReference = (params.get('order') ?? '').slice(0, 100);
        const page = Number(params.get('page'));
        this.filter.set(state);
        this.query.set(query);
        this.exactReference.set(exactReference);
        this.failed.set(false);
        this.loading.set(scope !== null);
        if (scope === null) return EMPTY;

        return this.store.request(this.api.invoices({
          search: query.trim(),
          order_reference: exactReference,
          order_state: state === 'all' ? undefined : state,
          per_page: 15,
          page: Number.isSafeInteger(page) && page > 0 ? page : 1,
        })).pipe(catchError(() => {
          this.loading.set(false);
          this.failed.set(true);
          return EMPTY;
        }));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((result) => {
      this.loading.set(false);
      if (result.pagination.current_page > result.pagination.last_page) {
        this.changePage(result.pagination.last_page);
      } else {
        this.result.set(result);
      }
    });
  }

  onChanged(invoice: Invoice): void {
    this.store.patchInvoice(invoice);
    this.retry();
  }

  onSearch(event: Event): void {
    const query = (event.target as HTMLInputElement).value;
    this.query.set(query);
    this.search.next(query);
  }

  setFilter(filter: Filter): void {
    this.navigate({ state: filter === 'all' ? null : filter, page: null });
  }

  changePage(page: number): void {
    this.navigate({ page: page > 1 ? page : null });
  }

  clearReference(): void {
    this.navigate({ order: null, page: null });
  }

  retry(): void {
    this.refresh.next();
  }

  private navigate(queryParams: Params, replaceUrl = false): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
      replaceUrl,
    });
  }
}
