import { DOCUMENT, DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  TemplateRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { ArrowRight, ImageUp, LucideAngularModule, Upload } from 'lucide-angular';
import { finalize } from 'rxjs';

import { TestPaymentComponent } from '../../../commerce-common/test-payment.component';
import { OrdersApi } from '@core/api/orders.api';
import { ToastService } from '@core/notifications/toast.service';
import { BadgeTone, PaymentStatus } from '@domain/enums/order-status.enum';
import { CreditNote, Payment } from '@domain/models/commerce.model';
import {
  DrawerService,
  EmptyStateComponent,
  SkeletonComponent,
  StatusBadgeComponent,
} from '@shared/components';
import { provideLucideIcons } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';

/** Payments table with the proof-upload drawer (bank transfer) and retry (gateway). */
@Component({
  selector: 'app-account-payments',
  imports: [
    DatePipe,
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
  private readonly drawer = inject(DrawerService);
  private readonly toast = inject(ToastService);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly proofTemplate = viewChild.required<TemplateRef<unknown>>('proofDrawer');

  readonly payments = signal<Payment[]>([]);
  readonly loading = signal(true);
  readonly creditNotes = signal<CreditNote[]>([]);
  readonly retrying = signal<number | null>(null);

  /* proof drawer state */
  readonly proofFor = signal<Payment | null>(null);
  readonly proofFile = signal<File | null>(null);
  readonly proofNote = signal('');
  readonly dragging = signal(false);
  readonly uploading = signal(false);

  constructor() {
    this.api
      .payments({ per_page: 25 })
      .pipe(
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ next: (page) => this.payments.set(page.items), error: () => undefined });

    this.api
      .creditNotes({ per_page: 10 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (page) => this.creditNotes.set(page.items), error: () => undefined });
  }

  tone(status: PaymentStatus | string): BadgeTone {
    switch (paymentStatusKey(status)) {
      case 'paid':
        return 'ok';
      case 'failed':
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
      !payment.has_proof && !payment.proof_url &&
      (!payment.proof_expires_at || Date.parse(payment.proof_expires_at) > Date.now()) &&
      ['pending', 'awaiting_confirmation'].includes(paymentStatusKey(payment.status))
    );
  }

  canRetry(payment: Payment): boolean {
    return payment.retry_available === true && paymentStatusKey(payment.status) === 'failed' && !!(payment.retry_order_id ?? payment.order_id);
  }

  openProof(payment: Payment): void {
    this.proofFor.set(payment);
    this.proofFile.set(null);
    this.proofNote.set('');
    this.drawer.open(this.proofTemplate());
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
    const payment = this.proofFor();
    const file = this.proofFile();
    if (!payment || !file || this.uploading() || !this.needsProof(payment)) {
      return;
    }
    this.uploading.set(true);
    this.api
      .uploadProof(payment.id, file, this.proofNote().trim() || undefined)
      .pipe(
        finalize(() => this.uploading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (updated) => {
          this.payments.update((list) =>
            list.map((entry) =>
              entry.id === payment.id
                ? { ...entry, ...(updated ?? {}), proof_url: updated?.proof_url ?? 'pending' }
                : entry,
            ),
          );
          this.drawer.close();
          this.toast.show('account.proofUploaded', { tone: 'success' });
        },
        error: () => undefined,
      });
  }

  retry(payment: Payment): void {
    const orderId = payment.retry_order_id ?? payment.order_id;
    if (!orderId || this.retrying() !== null) {
      return;
    }
    this.retrying.set(payment.id);
    this.api
      .payOrder(orderId, payment.provider)
      .pipe(
        finalize(() => this.retrying.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => {
          if (result?.redirect_url) {
            this.document.location.assign(result.redirect_url);
            return;
          }
          this.api.payments({ per_page: 25 }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (page) => this.payments.set(page.items), error: () => undefined });
          this.toast.show('account.paymentRetried');
        },
        error: () => undefined,
      });
  }

  paymentSimulated(updated: Payment): void {
    this.payments.update((list) => list.map((payment) => payment.id === updated.id ? { ...payment, ...updated } : payment));
  }

  sizeLabel(file: File): string {
    return file.size > 1_048_576
      ? `${(file.size / 1_048_576).toFixed(1)} MB`
      : `${Math.ceil(file.size / 1024)} KB`;
  }
}

/** Payment currently emits string statuses; accept older numeric responses too. */
export function paymentStatusKey(status: PaymentStatus | string): string {
  return typeof status === 'string' ? status : ({
    [PaymentStatus.Pending]: 'pending', [PaymentStatus.AwaitingConfirmation]: 'awaiting_confirmation',
    [PaymentStatus.PendingApproval]: 'pending_approval', [PaymentStatus.Paid]: 'paid',
    [PaymentStatus.Failed]: 'failed', [PaymentStatus.Refunded]: 'refunded', [PaymentStatus.PartialRefund]: 'partial_refund',
  }[status] ?? '');
}
