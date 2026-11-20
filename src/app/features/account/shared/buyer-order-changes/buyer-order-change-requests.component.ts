import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { BuyerOrderChangeInput, BuyerOrderChangeOrderPage, OrdersApi } from '@core/api/orders.api';
import { Order } from '@domain/models/commerce.model';
import { SkeletonComponent } from '@shared/components/skeleton/skeleton.component';
import { AccountStore } from '../../account.store';
import { BuyerOrderChangeStatusComponent } from './buyer-order-change-status.component';

@Component({
  selector: 'app-buyer-order-change-requests',
  imports: [TranslatePipe, BuyerOrderChangeStatusComponent, SkeletonComponent],
  templateUrl: './buyer-order-change-requests.component.html',
  styleUrl: './buyer-order-changes.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuyerOrderChangeRequestsComponent {
  private readonly api = inject(OrdersApi);
  private readonly account = inject(AccountStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly invoiceId = input.required<number>();
  readonly order = input.required<Order>();
  private readonly orderId = computed(() => this.order().id);
  private readonly scope = computed(() => ({ buyer: this.account.scope(), invoice: this.invoiceId(), order: this.orderId() }));
  private readonly reload = signal(0);
  private readonly retryInput = linkedSignal({ source: this.scope, computation: (): BuyerOrderChangeInput | null => null });

  readonly page = linkedSignal({ source: this.scope, computation: () => 1 });
  readonly result = linkedSignal({ source: this.scope, computation: (): BuyerOrderChangeOrderPage | null => null });
  readonly loading = linkedSignal({ source: this.scope, computation: () => true });
  readonly loadFailed = linkedSignal({ source: this.scope, computation: () => false });
  readonly busy = linkedSignal({ source: this.scope, computation: () => false });
  readonly feedback = linkedSignal({ source: this.scope, computation: (): string | null => null });
  readonly itemId = linkedSignal({ source: this.scope, computation: () => 0 });
  readonly quantity = linkedSignal({ source: this.scope, computation: () => 1 });
  readonly reason = linkedSignal({ source: this.scope, computation: () => '' });
  readonly maxQuantity = computed(() => this.result()?.eligible_items.find((item) => item.order_item_id === this.itemId())?.max_quantity ?? 0);
  readonly canSubmit = computed(() => !this.busy() && !this.loading() && !this.loadFailed() && Number.isInteger(this.quantity()) &&
    this.quantity() > 0 && this.quantity() <= this.maxQuantity() && this.reason().trim().length > 0 && this.reason().trim().length <= 500);

  constructor() {
    effect((onCleanup) => {
      const scope = this.scope();
      const page = this.page();
      this.reload();
      this.loading.set(scope.buyer !== null);
      this.loadFailed.set(false);
      if (scope.buyer === null) return;

      const subscription = this.account.request(this.api.changeRequests(scope.invoice, scope.order, page)).subscribe({
        next: (result) => {
          if (this.scope() !== scope || this.page() !== page) return;
          this.result.set(result ?? null);
          this.loading.set(false);
          this.loadFailed.set(!result);
        },
        error: () => {
          if (this.scope() !== scope || this.page() !== page) return;
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
      onCleanup(() => subscription.unsubscribe());
    });
  }

  itemName(id: number): string {
    return this.order().items?.find((item) => (item.order_item_id ?? item.id) === id)?.product_name ?? `#${id}`;
  }

  selectItem(id: number): void {
    this.itemId.set(id);
    this.quantity.set(1);
  }

  refresh(): void {
    this.reload.update((value) => value + 1);
  }

  submit(event: Event): void {
    event.preventDefault();
    const scope = this.scope();
    if (scope.buyer === null || !this.canSubmit()) return;

    const orderItem = this.itemId();
    const quantity = this.quantity();
    const reason = this.reason().trim();
    const saved = this.retryInput();
    const input: BuyerOrderChangeInput = saved?.order_item_id === orderItem && saved.quantity === quantity && saved.reason === reason
      ? saved
      : { version: 1, request_key: crypto.randomUUID(), order_item_id: orderItem, quantity, reason };
    this.retryInput.set(input);
    this.busy.set(true);
    this.feedback.set(null);

    this.account.request(this.api.submitChangeRequest(scope.invoice, scope.order, input)).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        if (this.scope() === scope) this.busy.set(false);
      }),
    ).subscribe({
      next: (request) => {
        if (this.scope() !== scope) return;
        if (!request) {
          this.feedback.set('account.orderChanges.submitFailed');
          return;
        }
        this.retryInput.set(null);
        this.selectItem(0);
        this.reason.set('');
        this.feedback.set('account.orderChanges.submitted');
        this.page.set(1);
        this.refresh();
      },
      error: (error: unknown) => {
        if (this.scope() !== scope) return;
        this.feedback.set(error instanceof HttpErrorResponse && (error.status === 409 || error.status === 422)
          ? 'account.orderChanges.noLongerEligible'
          : 'account.orderChanges.submitFailed');
      },
    });
  }
}
