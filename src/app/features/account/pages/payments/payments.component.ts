import { DOCUMENT, DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Signal,
  TemplateRef,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ArrowRight, ImageUp, LucideAngularModule, Upload } from 'lucide-angular';
import { Observable, defaultIfEmpty, finalize, forkJoin, map, of } from 'rxjs';

import { TestPaymentComponent } from '../../../commerce-common/test-payment.component';
import { OrdersApi } from '@core/api/orders.api';
import { Paginated } from '@core/models/paginated.model';
import { ToastService } from '@core/notifications/toast.service';
import {
  BadgeTone,
  PaymentStatus,
  RefundDestination,
  RefundFundingRail,
  RefundStatus,
} from '@domain/enums/order-status.enum';
import { Payment, Refund } from '@domain/models/commerce.model';
import {
  DrawerService,
  EmptyStateComponent,
  SkeletonComponent,
  StatusBadgeComponent,
} from '@shared/components';
import { provideLucideIcons } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { AccountStore } from '../../account.store';

type HistoryState<T> =
  { status: 'loading' | 'error'; page: null } | { status: 'ready'; page: Paginated<T> };
type LookupState<T> =
  { status: 'loading' | 'error' | 'unavailable' } | { status: 'ready'; item: T };
type RefundRail = 'wallet' | 'giftCard' | 'original' | 'unknown';

/** Buyer purchase history, with an exact bank transfer and credit note lookup. */
@Component({
  selector: 'app-account-payments',
  imports: [
    DatePipe,
    NgTemplateOutlet,
    RouterLink,
    TestPaymentComponent,
    TranslatePipe,
    MoneyPipe,
    SkeletonComponent,
    EmptyStateComponent,
    StatusBadgeComponent,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ ArrowRight, ImageUp, Upload })],
  templateUrl: './payments.component.html',
  styleUrl: './payments.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PaymentsComponent {
  private readonly api = inject(OrdersApi);
  private readonly account = inject(AccountStore);
  private readonly route = inject(ActivatedRoute);
  private readonly drawer = inject(DrawerService);
  private readonly toast = inject(ToastService);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly proofTemplate = viewChild<TemplateRef<unknown>>('proofDrawer');
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  readonly paymentHistory = this.history((page) => this.api.payments({ page, per_page: 25 }));
  readonly receipt = linkedSignal({
    source: this.account.scope,
    computation: (): Refund | null => null,
  });
  private receiptVersion = 0;
  readonly receiptError = signal(false);
  showReceipt(id: number): void {
    const version = ++this.receiptVersion;
    const scope = this.account.scope();
    this.receipt.set(null);
    this.receiptError.set(false);
    this.account
      .request(this.api.refund(id))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          if (version === this.receiptVersion && scope === this.account.scope())
            this.receipt.set(data ?? null);
        },
        error: () => {
          if (version === this.receiptVersion && scope === this.account.scope())
            this.receiptError.set(true);
        },
      });
  }

  readonly refundHistory = this.history((page) => this.api.refunds({ page, per_page: 15 }));
  readonly creditNoteHistory = this.history((page) => this.api.creditNotes({ page, per_page: 10 }));

  private readonly proofTarget = computed(() => {
    const params = this.query();
    if (!params.has('invoiceId') && !params.has('paymentId')) return null;

    return {
      invoiceId: numericId(params.get('invoiceId')),
      paymentId: numericId(params.get('paymentId')),
    };
  });
  private readonly creditNoteTarget = computed(() =>
    this.query().has('creditNoteId') ? { id: numericId(this.query().get('creditNoteId')) } : null,
  );
  readonly proofLookup = this.lookup(this.proofTarget, ({ invoiceId, paymentId }) => {
    if (!invoiceId || !paymentId) return of(null);

    return forkJoin({
      payment: this.api.payment(paymentId),
      action: this.api.invoicePaymentAction(invoiceId),
    }).pipe(
      map(({ payment, action }) => {
        if (!payment || !action) return undefined;

        return payment.id === paymentId &&
          payment.invoice_id === invoiceId &&
          this.needsProof(payment) &&
          action.payment_id === paymentId &&
          action.state === 'awaiting_confirmation' &&
          action.provider === 'bank_transfer' &&
          action.proof_required &&
          deadlineOpen(action.proof_expires_at)
          ? payment
          : null;
      }),
    );
  });
  readonly creditNoteLookup = this.lookup(this.creditNoteTarget, ({ id }) =>
    id
      ? this.api.creditNote(id).pipe(map((note) => (note && note.id !== id ? null : note)))
      : of(null),
  );
  readonly retrying = linkedSignal({
    source: this.account.scope,
    computation: (): number | null => null,
  });

  /* proof drawer state */
  readonly proofFor = linkedSignal({
    source: this.account.scope,
    computation: (): Payment | null => null,
  });
  readonly proofFile = linkedSignal({
    source: this.proofFor,
    computation: (): File | null => null,
  });
  readonly proofNote = linkedSignal({ source: this.proofFor, computation: () => '' });
  readonly dragging = linkedSignal({ source: this.proofFor, computation: () => false });
  readonly uploading = linkedSignal({ source: this.account.scope, computation: () => false });
  readonly proofUploadFailed = linkedSignal({ source: this.proofFor, computation: () => false });

  constructor() {
    effect(() => {
      this.account.scope();
      this.proofTarget();
      untracked(() => this.closeProofDrawer());
    });
    this.destroyRef.onDestroy(() => this.closeProofDrawer());
  }

  tone(status: PaymentStatus | string): BadgeTone {
    switch (paymentStatusKey(status)) {
      case 'paid':
        return 'ok';
      case 'failed':
      case 'expired':
        return 'bad';
      case 'refunded':
      case 'partial_refund':
        return 'info';
      default:
        return 'pending';
    }
  }

  needsProof(payment: Payment): boolean {
    return (
      payment.provider === 'bank_transfer' &&
      !payment.has_proof &&
      !payment.proof_url &&
      deadlineOpen(payment.proof_expires_at) &&
      paymentStatusKey(payment.status) === 'awaiting_confirmation'
    );
  }

  canRetry(payment: Payment): boolean {
    return (
      payment.retry_available === true &&
      paymentStatusKey(payment.status) === 'failed' &&
      !!(payment.retry_order_id ?? payment.order_id)
    );
  }

  openProof(payment: Payment): void {
    const template = this.proofTemplate();
    const lookup = this.proofLookup.state();
    const fromInvoice = lookup?.status === 'ready' && lookup.item === payment;
    const fromHistory = this.paymentHistory.state().page?.items.includes(payment);
    if (
      !template ||
      !this.account.scope() ||
      !this.needsProof(payment) ||
      (!fromInvoice && !fromHistory)
    )
      return;

    this.proofFor.set(payment);
    this.proofFile.set(null);
    this.proofNote.set('');
    this.proofUploadFailed.set(false);
    this.drawer.open(template);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      this.proofFile.set(file);
    }
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  onPick(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.proofFile.set(file);
    }
    input.value = '';
  }

  onNote(event: Event): void {
    this.proofNote.set((event.target as HTMLInputElement).value);
  }

  submitProof(): void {
    const scope = this.account.scope();
    const payment = this.proofFor();
    const file = this.proofFile();
    if (!scope || !payment || !file || this.uploading() || !this.needsProof(payment)) {
      return;
    }
    this.uploading.set(true);
    this.proofUploadFailed.set(false);
    this.account
      .request(this.api.uploadProof(payment.id, file, this.proofNote().trim() || undefined))
      .pipe(
        finalize(() => {
          if (scope === this.account.scope()) this.uploading.set(false);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (updated) => {
          if (!updated || updated.id !== payment.id) {
            this.proofUploadFailed.set(true);
            return;
          }
          this.paymentSimulated(updated);
          this.proofLookup.retry();
          this.closeProofDrawer();
          this.proofFor.set(null);
          this.toast.show('account.proofUploaded', { tone: 'success' });
        },
        error: () => this.proofUploadFailed.set(true),
      });
  }

  retry(payment: Payment): void {
    const scope = this.account.scope();
    const orderId = payment.retry_order_id ?? payment.order_id;
    if (
      !scope ||
      !orderId ||
      !this.canRetry(payment) ||
      this.retrying() !== null ||
      !this.paymentHistory.state().page?.items.includes(payment)
    ) {
      return;
    }
    this.retrying.set(payment.id);
    this.account
      .request(this.api.payOrder(orderId, payment.provider))
      .pipe(
        finalize(() => {
          if (scope === this.account.scope()) this.retrying.set(null);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => {
          if (result?.redirect_url) {
            this.document.location.assign(result.redirect_url);
            return;
          }
          this.paymentHistory.retry();
          this.toast.show('account.paymentRetried');
        },
        error: () => undefined,
      });
  }

  paymentSimulated(updated: Payment): void {
    this.paymentHistory.updateItems((list) =>
      list.map((payment) => (payment.id === updated.id ? { ...payment, ...updated } : payment)),
    );
  }

  refundRail(refund: Refund): RefundRail {
    if (
      refund.destination === RefundDestination.Wallet ||
      refund.funding_rail === RefundFundingRail.Wallet
    )
      return 'wallet';
    if (refund.funding_rail === RefundFundingRail.GiftCard) return 'giftCard';
    if (
      refund.destination === RefundDestination.OriginalPayment ||
      refund.funding_rail === RefundFundingRail.External
    )
      return 'original';
    return 'unknown';
  }

  refundStatus(refund: Refund): { tone: BadgeTone; label: string } {
    switch (refund.status) {
      case RefundStatus.Pending:
        return { tone: 'pending', label: 'account.refundHistory.status.pending' };
      case RefundStatus.ManualPending:
        return { tone: 'pending', label: 'account.refundHistory.status.manualPending' };
      case RefundStatus.Succeeded:
        return { tone: 'ok', label: 'account.refundHistory.settled.' + this.refundRail(refund) };
      case RefundStatus.Failed:
        return refund.replacement_refund_id
          ? { tone: 'info', label: 'account.refundHistory.status.replaced' }
          : { tone: 'bad', label: 'account.refundHistory.status.failed' };
      default:
        return { tone: 'info', label: 'account.refundHistory.status.unknown' };
    }
  }

  refundSource(refund: Refund): string | null {
    switch (refund.source_type) {
      case 'order_cancellation':
        return 'account.refundHistory.source.cancellation';
      case 'order_quantity_reduction':
        return 'account.refundHistory.source.quantityReduction';
      case 'return':
        return 'account.refundHistory.source.return';
      default:
        return null;
    }
  }

  sizeLabel(file: File): string {
    return file.size > 1_048_576
      ? `${(file.size / 1_048_576).toFixed(1)} MB`
      : `${Math.ceil(file.size / 1024)} KB`;
  }

  private closeProofDrawer(): void {
    const template = this.proofTemplate();
    if (template && this.drawer.template() === template) this.drawer.close();
  }

  private history<T>(fetch: (page: number) => Observable<Paginated<T>>) {
    const request = linkedSignal({
      source: this.account.scope,
      computation: (scope) => ({ scope, page: 1 }),
    });
    const state = linkedSignal({
      source: request,
      computation: (): HistoryState<T> => ({ status: 'loading', page: null }),
    });

    effect((onCleanup) => {
      const current = request();
      if (!current.scope) return;

      const subscription = this.account
        .request(fetch(current.page).pipe(defaultIfEmpty(null)))
        .subscribe({
          next: (page) => {
            if (request() !== current) return;
            if (!page) {
              state.set({ status: 'error', page: null });
            } else if (page.pagination.last_page < current.page) {
              request.set({ ...current, page: page.pagination.last_page });
            } else {
              state.set({ status: 'ready', page });
            }
          },
          error: () => {
            if (request() === current) state.set({ status: 'error', page: null });
          },
        });
      onCleanup(() => subscription.unsubscribe());
    });

    return {
      state: state.asReadonly(),
      goTo: (page: number) => request.update((current) => ({ ...current, page })),
      retry: () => request.update((current) => ({ ...current })),
      updateItems: (update: (items: T[]) => T[]) =>
        state.update((current) =>
          current.page
            ? { status: 'ready', page: { ...current.page, items: update(current.page.items) } }
            : current,
        ),
    };
  }

  private lookup<T, Target>(
    target: Signal<Target | null>,
    fetch: (target: Target) => Observable<T | null | undefined>,
  ) {
    const request = linkedSignal(() => ({ scope: this.account.scope(), target: target() }));
    const state = linkedSignal({
      source: request,
      computation: ({ target }): LookupState<T> | null =>
        target === null ? null : { status: 'loading' },
    });

    effect((onCleanup) => {
      const current = request();
      if (!current.scope || current.target === null) return;

      const subscription = this.account
        .request(fetch(current.target).pipe(defaultIfEmpty(undefined)))
        .subscribe({
          next: (item) => {
            if (request() !== current) return;
            state.set(
              item === undefined
                ? { status: 'error' }
                : item === null
                  ? { status: 'unavailable' }
                  : { status: 'ready', item },
            );
          },
          error: (error: unknown) => {
            if (request() !== current) return;
            const unavailable =
              error instanceof HttpErrorResponse && (error.status === 404 || error.status === 403);
            state.set({ status: unavailable ? 'unavailable' : 'error' });
          },
        });
      onCleanup(() => subscription.unsubscribe());
    });

    return {
      state: state.asReadonly(),
      retry: () => request.update((current) => ({ ...current })),
    };
  }
}

function numericId(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

function deadlineOpen(deadline: string | null | undefined): boolean {
  return !deadline || Date.parse(deadline) > Date.now();
}

/** Payment currently emits string statuses; accept older numeric responses too. */
export function paymentStatusKey(status: PaymentStatus | string): string {
  return typeof status === 'string'
    ? status
    : ({
        [PaymentStatus.Pending]: 'pending',
        [PaymentStatus.AwaitingConfirmation]: 'awaiting_confirmation',
        [PaymentStatus.PendingApproval]: 'pending_approval',
        [PaymentStatus.Paid]: 'paid',
        [PaymentStatus.Failed]: 'failed',
        [PaymentStatus.Refunded]: 'refunded',
        [PaymentStatus.PartialRefund]: 'partial_refund',
        [PaymentStatus.Expired]: 'expired',
      }[status] ?? '');
}
