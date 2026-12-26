import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { EMPTY, Subscription, catchError, finalize, map, switchMap } from 'rxjs';

import { offsetPageParams } from '@cartjoin/dashboard-core/pagination';
import { Paginated, Pagination } from '@core/models/paginated.model';
import { OrdersApi } from '@core/api/orders.api';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { ToastService } from '@core/notifications/toast.service';
import { RefundMethod, ReturnStatus } from '@domain/enums/order-status.enum';
import { BadgeTone } from '@domain/enums/order-status.enum';
import {
  Order,
  OrderReturn,
  ReturnEligibility,
  ReturnPreview,
  ReturnRequestPayload,
} from '@domain/models/commerce.model';
import {
  EmptyStateComponent,
  PhotoComponent,
  SkeletonComponent,
  StatusBadgeComponent,
} from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';
import { AccountStore } from '../../account.store';
import { IconComponent } from '@shared/icons';

interface LinePick {
  orderItemId: number;
  selected: boolean;
  quantity: number;
}

interface RefundOption {
  method: RefundMethod;
  amount: string;
  bonus: string | null;
  labelKey: string;
  hintKey: string;
}

/**
 * Three-step return wizard: eligible lines → reason and note →
 * refund method; then the
 * history table linking to `returns/:id`.
 */
@Component({
  selector: 'app-account-returns',
  imports: [
    FormsModule,
    RouterLink,
    TranslatePipe,
    MoneyPipe,
    PhotoComponent,
    SkeletonComponent,
    EmptyStateComponent,
    StatusBadgeComponent,
    IconComponent,
    PageNavComponent,
  ],
  templateUrl: './returns.component.html',
  styleUrl: './returns.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReturnsComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly orders = inject(OrdersApi);
  private readonly preferences = inject(PreferencesStore);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly store = inject(AccountStore);
  readonly RefundMethod = RefundMethod;

  /* ---------- order selection ---------- */
  readonly candidateOrders = signal<Order[]>([]);
  readonly candidatesPage = signal<Pagination | null>(null);
  readonly candidatesLoading = signal(true);
  readonly candidatesFailed = signal(false);
  readonly lookupFailed = signal(false);
  readonly selectedOrder = signal<Order | null>(null);
  readonly selectedOrderId = computed(() => this.selectedOrder()?.id ?? null);
  readonly deliveredOrders = computed(() => {
    const selected = this.selectedOrder();
    const candidates = this.candidateOrders();
    return selected && !candidates.some((order) => order.id === selected.id)
      ? [selected, ...candidates] : candidates;
  });
  private candidateRequest?: Subscription;
  private eligibilityRequest?: Subscription;

  /* ---------- wizard ---------- */
  readonly step = signal<1 | 2 | 3>(1);
  readonly eligibility = signal<ReturnEligibility | null>(null);
  readonly eligibilityLoading = signal(false);
  readonly picks = signal<LinePick[]>([]);
  readonly reason = signal<string | null>(null);
  readonly note = signal('');
  readonly preview = signal<ReturnPreview | null>(null);
  readonly previewLoading = signal(false);
  readonly refundMethod = signal<RefundMethod>(RefundMethod.OriginalPayment);
  readonly submitting = signal(false);

  readonly lines = computed(() => (this.eligibility()?.lines ?? []).map(line => {
    const item = this.selectedOrder()?.items?.find(item => (item.order_item_id ?? item.id) === line.order_item_id);
    return { ...line, product_name: item?.product_name ?? line.product_name ?? '#' + line.order_item_id,
      image: item?.image ?? line.image, unit_price: item?.unit_price ?? line.unit_price,
      quantity: line.returnable_quantity ?? item?.quantity ?? line.quantity ?? 0 };
  }));
  readonly selectedLines = computed(() =>
    this.picks()
      .filter((pick) => pick.selected && pick.quantity > 0)
      .map((pick) => ({ order_item_id: pick.orderItemId, quantity: pick.quantity })),
  );
  readonly deadline = computed(() => {
    const expires = this.eligibility()?.expires_at;
    if (!expires || !this.picks().length || !Number.isFinite(Date.parse(expires))) return null;
    const formatted = new Intl.DateTimeFormat(this.preferences.language(), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(new Date(expires));
    return { iso: expires, formatted };
  });
  readonly refundOptions = computed<RefundOption[]>(() => {
    const preview = this.preview();
    if (!preview?.refund || !preview.eligibility.eligible) return [];
    return (preview.available_refund_methods ?? []).filter(method => method === RefundMethod.StoreCredit || method === RefundMethod.OriginalPayment).map(method => ({
      method,
      amount: preview.refund!.requested_amount,
      bonus: null,
      labelKey: method === RefundMethod.StoreCredit ? 'account.refund.storeCredit' : 'account.refund.original',
      hintKey: method === RefundMethod.StoreCredit ? 'account.refund.storeCreditHint' : 'account.refund.originalHint',
    }));
  });
  readonly previewError = signal(false);
  private previewRequest = 0;

  /* ---------- history ---------- */
  readonly history = linkedSignal({ source: this.store.scope, computation: (): Paginated<OrderReturn> | null => null });
  readonly historyPage = linkedSignal({ source: this.store.scope, computation: () => 1 });
  readonly historyLoading = linkedSignal({ source: this.store.scope, computation: (scope) => scope !== null });
  readonly historyFailed = linkedSignal({ source: this.store.scope, computation: () => false });
  private readonly historyRevision = signal(0);

  constructor() {
    effect(() => {
      this.preferences.language();
      untracked(() => {
        this.loadCandidates(this.candidatesPage()?.current_page);
      });
    });
    effect((cleanup) => {
      if (this.store.scope() === null) return;
      this.preferences.language();
      this.historyRevision();
      const params = offsetPageParams(this.historyPage(), 20);
      this.historyLoading.set(true);
      this.historyFailed.set(false);
      const read = this.store.request(this.orders.returns(params)).subscribe({
        next: (page) => {
          this.history.set(page);
          this.historyLoading.set(false);
        },
        error: () => {
          this.historyFailed.set(true);
          this.historyLoading.set(false);
        },
      });
      cleanup(() => read.unsubscribe());
    });
    this.route.queryParamMap.pipe(
      map((params) => params.get('order')),
      switchMap((requested) => {
        if (!requested) return EMPTY;
        this.lookupFailed.set(false);
        const reference = /^\d+$/.test(requested) ? { order_id: requested } : { order_reference: requested };
        return this.store.request(this.orders.invoices({ ...reference, per_page: 1 })).pipe(
          map((page) => page.items.flatMap((invoice) => (invoice.orders ?? []).map(order => ({ ...order, currency: invoice.currency, items: order.items ?? invoice.items?.filter(item => item.order_id === order.id) }))).find((order) =>
            String(order.id) === requested || order.order_number === requested,
          )),
          catchError(() => {
            this.lookupFailed.set(true);
            return EMPTY;
          }),
        );
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((order) => {
      if (order) this.pickOrder(order.id, order);
      else this.lookupFailed.set(true);
    });
  }

  loadCandidates(page = 1): void {
    this.candidateRequest?.unsubscribe();
    this.candidatesLoading.set(true);
    this.candidatesFailed.set(false);
    this.candidateRequest = this.store.request(this.orders.invoices({ order_state: 'returnable', page, per_page: 15 }))
      .pipe(
        finalize(() => this.candidatesLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe({
        next: (result) => {
          const orders = result.items.flatMap((invoice) => (invoice.orders ?? []).map(order => ({ ...order, currency: invoice.currency, items: order.items ?? invoice.items?.filter(item => item.order_id === order.id) })));
          this.candidateOrders.set(orders);
          this.candidatesPage.set(result.pagination);
          const selected = orders.find((order) => order.id === this.selectedOrderId());
          if (selected) this.selectedOrder.set(selected);
          const first = orders[0];
          if (first && !this.selectedOrder() && !this.route.snapshot.queryParamMap.has('order')) {
            this.pickOrder(first.id, first);
          }
        },
        error: () => this.candidatesFailed.set(true),
      });
  }

  pickOrder(orderId: number, known?: Order): void {
    const order = known ?? this.deliveredOrders().find((entry) => entry.id === orderId);
    if (!order) return;
    this.lookupFailed.set(false);
    this.eligibilityRequest?.unsubscribe();
    this.selectedOrder.set(order);
    this.step.set(1);
    this.refundMethod.set(RefundMethod.OriginalPayment);
    this.eligibility.set(null);
    this.picks.set([]);
    this.reason.set(null);
    this.note.set('');
    this.preview.set(null);
    this.eligibilityLoading.set(true);
    this.eligibilityRequest = this.store.request(this.orders.returnEligibility(orderId))
      .pipe(
        finalize(() => this.eligibilityLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (eligibility) => {
          this.eligibility.set(eligibility ?? null);
          // The aggregate covers every line. An order-wide denial still
          // blocks the entire return, even when some units show stock.
          if (!eligibility || eligibility.reasons?.length) return;
          const eligibleLines = eligibility.lines.filter((line) =>
            (line.eligible ?? eligibility.eligible) &&
            (line.returnable_quantity ?? line.quantity ?? 0) > 0,
          );
          this.picks.set(eligibleLines.map((line, index) => ({
            orderItemId: line.order_item_id,
            selected: index === 0,
            quantity: 1,
          })));
        },
        error: () => this.eligibility.set(null),
      });
  }

  onOrderChange(event: Event): void {
    this.pickOrder(Number((event.target as HTMLSelectElement).value));
  }

  pickFor(orderItemId: number): LinePick | undefined {
    return this.picks().find((pick) => pick.orderItemId === orderItemId);
  }

  toggleLine(orderItemId: number): void {
    this.picks.update((picks) =>
      picks.map((pick) =>
        pick.orderItemId === orderItemId ? { ...pick, selected: !pick.selected } : pick,
      ),
    );
  }

  changeQty(orderItemId: number, delta: number, max: number): void {
    this.picks.update((picks) =>
      picks.map((pick) =>
        pick.orderItemId === orderItemId
          ? { ...pick, quantity: Math.min(max, Math.max(1, pick.quantity + delta)), selected: true }
          : pick,
      ),
    );
  }

  toReason(): void {
    if (!this.selectedLines().length) {
      this.toast.show('account.pickLines', { tone: 'danger' });
      return;
    }
    this.step.set(2);
  }

  toRefund(): void {
    if (!this.reason()?.trim()) {
      this.toast.show('account.pickReason', { tone: 'danger' });
      return;
    }
    this.step.set(3);
    this.loadPreview();
  }

  back(step: 1 | 2): void {
    this.step.set(step);
  }

  chooseRefund(method: RefundMethod): void {
    this.refundMethod.set(method);
    this.loadPreview();
  }

  submit(): void {
    const order = this.selectedOrder();
    if (!order || this.submitting() || this.previewLoading() || !this.refundOptions().some(o => o.method === this.refundMethod())) {
      return;
    }
    this.submitting.set(true);
    this.orders
      .createReturn(order.id, this.payload())
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (created) => {
          this.toast.show('account.returnCreated', { tone: 'success' });
          this.historyPage.set(1);
          this.retryHistory();
          this.step.set(1);
          if (created) {
            void this.router.navigate(['/account/returns', created.id]);
          }
        },
        error: (error: unknown) => {
          const message = (error as { error?: { message?: string } } | null)?.error?.message;
          if (message) {
            this.toast.show(message, { translate: false, tone: 'danger' });
          }
        },
      });
  }

  returnTone(status: ReturnStatus): BadgeTone {
    switch (status) {
      case ReturnStatus.Refunded:
      case ReturnStatus.Exchanged:
      case ReturnStatus.Restocked:
        return 'ok';
      case ReturnStatus.Rejected:
      case ReturnStatus.Cancelled:
      case ReturnStatus.Expired:
        return 'bad';
      case ReturnStatus.Received:
      case ReturnStatus.Approved:
        return 'info';
      default:
        return 'pending';
    }
  }

  private payload(): ReturnRequestPayload {
    return {
      lines: this.selectedLines(),
      reason: this.reason()?.trim() ?? '',
      notes: this.note().trim() || undefined,
      refund_method: this.refundMethod(),
    };
  }

  loadPreview(): void {
    const order = this.selectedOrder();
    if (!order) {
      return;
    }
    const current = ++this.previewRequest;
    this.previewError.set(false);
    this.preview.set(null);
    this.previewLoading.set(true);
    this.orders
      .returnPreview(order.id, this.payload())
      .pipe(
        finalize(() => { if (current === this.previewRequest) this.previewLoading.set(false); }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: preview => {
          if (current !== this.previewRequest || this.selectedOrder()?.id !== order.id) return;
          this.preview.set(preview ?? null);
          const methods = preview?.available_refund_methods ?? [];
          if (methods.length && !methods.includes(this.refundMethod())) this.chooseRefund(methods[0]!);
        },
        error: () => { if (current === this.previewRequest) this.previewError.set(true); },
      });
  }

  retryHistory(): void {
    this.historyRevision.update((revision) => revision + 1);
  }
}
