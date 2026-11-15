import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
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
import { finalize, map } from 'rxjs';

import { EngagementApi } from '@core/api/engagement.api';
import { OrdersApi } from '@core/api/orders.api';
import { ToastService } from '@core/notifications/toast.service';
import { OrderStatus, RefundMethod, ReturnStatus } from '@domain/enums/order-status.enum';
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
  readonly requestedOrder = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('order'))),
    { initialValue: null },
  );
  readonly deliveredOrders = computed<Order[]>(() =>
    this.store
      .invoices()
      .flatMap((invoice) =>
        (invoice.orders ?? []).filter((order) => order.status === OrderStatus.Delivered),
      ),
  );
  readonly selectedOrderId = signal<number | null>(null);
  readonly selectedOrder = computed(
    () => this.deliveredOrders().find((order) => order.id === this.selectedOrderId()) ?? null,
  );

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
      {
        method: RefundMethod.Exchange,
        ...pick(RefundMethod.Exchange),
        labelKey: 'account.refund.exchange',
        hintKey: 'account.refund.exchangeHint',
      },
    ];
  });

  /* ---------- history ---------- */
  readonly history = signal<OrderReturn[]>([]);
  readonly historyLoading = signal(true);

  constructor() {
    this.store.loadInvoices();
    this.loadHistory();

    effect(() => {
      const requested = this.requestedOrder();
      const orders = this.deliveredOrders();
      if (this.selectedOrderId() !== null || !orders.length) {
        return;
      }
      const match = requested
        ? orders.find((order) => String(order.id) === requested || order.order_number === requested)
        : undefined;
      this.pickOrder((match ?? orders[0])!.id);
    });
  }

  pickOrder(orderId: number): void {
    this.selectedOrderId.set(orderId);
    this.step.set(1);
    this.eligibility.set(null);
    this.picks.set([]);
    this.reason.set(null);
    this.preview.set(null);
    this.eligibilityLoading.set(true);
    this.orders
      .returnEligibility(orderId)
      .pipe(
        finalize(() => this.eligibilityLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (eligibility) => {
          this.eligibility.set(eligibility ?? null);
          this.picks.set(
            (eligibility?.lines ?? []).map((line, index) => ({
              orderItemId: line.order_item_id,
              selected: index === 0,
              quantity: Math.min(1, line.returnable_quantity ?? line.quantity),
            })),
          );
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
