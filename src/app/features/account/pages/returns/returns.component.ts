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
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  LucideAngularModule,
  Minus,
  Plus,
  RotateCcw,
  TriangleAlert,
} from 'lucide-angular';
import { EMPTY, Subscription, catchError, finalize, map, switchMap } from 'rxjs';

import { EngagementApi } from '@core/api/engagement.api';
import { Pagination } from '@core/models/paginated.model';
import { OrdersApi } from '@core/api/orders.api';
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
import { addMoney } from '@domain/money';
import {
  EmptyStateComponent,
  PhotoComponent,
  SkeletonComponent,
  StatusBadgeComponent,
} from '@shared/components';
import { provideLucideIcons } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { AccountStore } from '../../account.store';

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
 * Three-step return wizard: eligible lines → reason + note + photos →
 * refund method (store credit carries the bonus) + drop-off toggle; then the
 * history table linking to `returns/:id`.
 */
@Component({
  selector: 'app-account-returns',
  imports: [
    FormsModule,
    RouterLink,
    DatePipe,
    TranslatePipe,
    MoneyPipe,
    PhotoComponent,
    SkeletonComponent,
    EmptyStateComponent,
    StatusBadgeComponent,
    LucideAngularModule,
  ],
  providers: [
    provideLucideIcons({ ArrowLeft, ArrowRight, Camera, Minus, Plus, RotateCcw, TriangleAlert }),
  ],
  templateUrl: './returns.component.html',
  styleUrl: './returns.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReturnsComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly orders = inject(OrdersApi);
  private readonly engagement = inject(EngagementApi);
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
  readonly photos = signal<string[]>([]);
  readonly uploading = signal(false);
  readonly preview = signal<ReturnPreview | null>(null);
  readonly previewLoading = signal(false);
  readonly refundMethod = signal<RefundMethod>(RefundMethod.OriginalPayment);
  readonly dropOff = signal(true);
  readonly submitting = signal(false);

  readonly lines = computed(() => this.eligibility()?.lines ?? []);
  readonly selectedLines = computed(() =>
    this.picks()
      .filter((pick) => pick.selected && pick.quantity > 0)
      .map((pick) => ({ order_item_id: pick.orderItemId, quantity: pick.quantity })),
  );
  readonly selectedTotal = computed(() =>
    addMoney(
      ...this.picks()
        .filter((pick) => pick.selected)
        .map((pick) => {
          const line = this.lines().find((entry) => entry.order_item_id === pick.orderItemId);
          return line
            ? String(Number(line.unit_price.replace(/[^\d.-]/g, '')) * pick.quantity)
            : '0';
        }),
    ),
  );
  readonly windowDays = computed(() => {
    const expires = this.eligibility()?.expires_at;
    if (!expires) {
      return null;
    }
    return Math.max(0, Math.ceil((new Date(expires).getTime() - Date.now()) / 86_400_000));
  });
  readonly selectedReason = computed(
    () => this.eligibility()?.reasons.find((entry) => entry.code === this.reason()) ?? null,
  );
  readonly refundOptions = computed<RefundOption[]>(() => {
    const preview = this.preview();
    const base = preview?.refund_amount ?? this.selectedTotal();
    const fromApi = preview?.options ?? [];
    const pick = (method: RefundMethod): { amount: string; bonus: string | null } => {
      const option = fromApi.find((entry) => entry.refund_method === method);
      if (option) {
        return { amount: option.amount, bonus: option.bonus ?? null };
      }
      if (preview && preview.refund_method === method) {
        return { amount: preview.refund_amount, bonus: preview.bonus ?? null };
      }
      return { amount: base, bonus: null };
    };
    return [
      {
        method: RefundMethod.OriginalPayment,
        ...pick(RefundMethod.OriginalPayment),
        labelKey: 'account.refund.original',
        hintKey: 'account.refund.originalHint',
      },
      {
        method: RefundMethod.StoreCredit,
        ...pick(RefundMethod.StoreCredit),
        labelKey: 'account.refund.storeCredit',
        hintKey: 'account.refund.storeCreditHint',
      },
    ];
  });

  /* ---------- history ---------- */
  readonly history = signal<OrderReturn[]>([]);
  readonly historyLoading = signal(true);

  constructor() {
    this.loadCandidates();
    this.loadHistory();
    this.route.queryParamMap.pipe(
      map((params) => params.get('order')),
      switchMap((requested) => {
        if (!requested) return EMPTY;
        this.lookupFailed.set(false);
        const reference = /^\d+$/.test(requested) ? { order_id: requested } : { order_reference: requested };
        return this.store.request(this.orders.invoices({ ...reference, per_page: 1 })).pipe(
          map((page) => page.items.flatMap((invoice) => invoice.orders ?? []).find((order) =>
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
          const orders = result.items.flatMap((invoice) => invoice.orders ?? []);
          this.candidateOrders.set(orders);
          this.candidatesPage.set(result.pagination);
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
    this.eligibility.set(null);
    this.picks.set([]);
    this.reason.set(null);
    this.note.set('');
    this.photos.set([]);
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
          const eligibleLines = (eligibility?.lines ?? []).filter((line) => (line.returnable_quantity ?? line.quantity) > 0);
          this.picks.set(eligibleLines.map((line, index) => ({
            orderItemId: line.order_item_id,
            selected: index === 0,
            quantity: 1,
          })));
          if (eligibility?.reasons[0] && !this.reason()) {
            this.reason.set(eligibility.reasons[0].code);
          }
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
    if (!this.reason()) {
      this.toast.show('account.pickReason', { tone: 'danger' });
      return;
    }
    if (this.selectedReason()?.requires_photo && !this.photos().length) {
      this.toast.show('account.photoRequired', { tone: 'danger' });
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

  addPhotos(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) {
      return;
    }
    this.uploading.set(true);
    let pending = files.length;
    for (const file of files) {
      this.engagement
        .presignedUpload({
          filename: file.name,
          mime_type: file.type,
          size: file.size,
          purpose: 'return',
        })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (presigned) => {
            if (!presigned) {
              pending -= 1;
              this.uploading.set(pending > 0);
              return;
            }
            void fetch(presigned.upload_url, {
              method: 'PUT',
              body: file,
              headers: presigned.headers ?? { 'Content-Type': file.type },
            })
              .then((response) => {
                if (response.ok) {
                  this.photos.update((list) => [...list, presigned.file_url]);
                } else {
                  this.toast.show('account.uploadFailed', { tone: 'danger' });
                }
              })
              .catch(() => this.toast.show('account.uploadFailed', { tone: 'danger' }))
              .finally(() => {
                pending -= 1;
                this.uploading.set(pending > 0);
              });
          },
          error: () => {
            pending -= 1;
            this.uploading.set(pending > 0);
          },
        });
    }
  }

  removePhoto(url: string): void {
    this.photos.update((list) => list.filter((entry) => entry !== url));
  }

  submit(): void {
    const order = this.selectedOrder();
    if (!order || this.submitting()) {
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
          this.loadHistory();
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
      reason: this.reason() ?? '',
      note: this.note().trim() || undefined,
      refund_method: this.refundMethod(),
      photos: this.photos().length ? this.photos() : undefined,
      drop_off: this.dropOff(),
    };
  }

  private loadPreview(): void {
    const order = this.selectedOrder();
    if (!order) {
      return;
    }
    this.previewLoading.set(true);
    this.orders
      .returnPreview(order.id, this.payload())
      .pipe(
        finalize(() => this.previewLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ next: (preview) => this.preview.set(preview ?? null), error: () => undefined });
  }

  private loadHistory(): void {
    this.historyLoading.set(true);
    this.orders
      .returns({ per_page: 20 })
      .pipe(
        finalize(() => this.historyLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ next: (page) => this.history.set(page.items), error: () => undefined });
  }
}
