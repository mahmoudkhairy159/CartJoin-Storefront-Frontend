import { ChangeDetectionStrategy, Component, effect, inject, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { BuyerOrderChangePage, OrdersApi } from '@core/api/orders.api';
import { SkeletonComponent } from '@shared/components/skeleton/skeleton.component';
import { AccountStore } from '../../account.store';
import { BuyerOrderChangeStatusComponent } from './buyer-order-change-status.component';

@Component({
  selector: 'app-buyer-order-change-history',
  imports: [RouterLink, TranslatePipe, BuyerOrderChangeStatusComponent, SkeletonComponent],
  styleUrl: './buyer-order-changes.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="buyer-changes" aria-labelledby="buyer-order-change-history-title" [attr.aria-busy]="loading()">
      <div class="buyer-changes-header">
        <h2 id="buyer-order-change-history-title">{{ 'account.orderChanges.history' | translate }}</h2>
        <button type="button" class="btn sm ghost" [disabled]="loading()" (click)="refresh()">{{ 'account.orderChanges.refresh' | translate }}</button>
      </div>
      @if (loading() && !result()) {
        <app-skeleton kind="table-row" [columns]="3" [count]="2" [label]="'account.orderChanges.loading' | translate" />
      } @else if (failed() && !result()) {
        <p role="alert">{{ 'account.orderChanges.loadFailed' | translate }}</p>
      } @else if (result(); as history) {
        @for (request of history.items; track request.id) {
          <article>
            <h3><a [routerLink]="['/account/invoices', request.invoice_id]" [fragment]="'order-change-requests-' + request.order_id">
              <bdi>{{ request.order_number }}</bdi>
            </a></h3>
            <app-buyer-order-change-status [request]="request" />
          </article>
        } @empty {
          <p>{{ 'account.orderChanges.noRequests' | translate }}</p>
        }
        @if (history.pagination.last_page > 1) {
          <nav class="pages" aria-labelledby="buyer-order-change-history-title">
            <button type="button" class="btn sm ghost" [disabled]="loading() || page() <= 1" (click)="page.set(page() - 1)">{{ 'account.previousOrderPage' | translate }}</button>
            <span>{{ 'account.orderPage' | translate: { page: page(), total: history.pagination.last_page } }}</span>
            <button type="button" class="btn sm ghost" [disabled]="loading() || page() >= history.pagination.last_page" (click)="page.set(page() + 1)">{{ 'account.nextOrderPage' | translate }}</button>
          </nav>
        }
      }
    </section>
  `,
})
export class BuyerOrderChangeHistoryComponent {
  private readonly api = inject(OrdersApi);
  private readonly account = inject(AccountStore);
  private readonly reload = signal(0);

  readonly page = linkedSignal({ source: this.account.scope, computation: () => 1 });
  readonly result = linkedSignal({ source: this.account.scope, computation: (): BuyerOrderChangePage | null => null });
  readonly failed = linkedSignal({ source: this.account.scope, computation: () => false });
  readonly loading = linkedSignal({ source: this.account.scope, computation: () => true });

  constructor() {
    effect((onCleanup) => {
      const buyer = this.account.scope();
      const page = this.page();
      this.reload();
      this.loading.set(buyer !== null);
      this.failed.set(false);
      if (buyer === null) return;

      const subscription = this.account.request(this.api.changeRequestHistory(page)).subscribe({
        next: (result) => {
          if (this.account.scope() !== buyer || this.page() !== page) return;
          this.result.set(result ?? null);
          this.loading.set(false);
          this.failed.set(!result);
        },
        error: () => {
          if (this.account.scope() !== buyer || this.page() !== page) return;
          this.loading.set(false);
          this.failed.set(true);
        },
      });
      onCleanup(() => subscription.unsubscribe());
    });
  }

  refresh(): void {
    this.reload.update((value) => value + 1);
  }
}
