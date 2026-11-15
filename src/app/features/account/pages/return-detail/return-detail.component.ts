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
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ArrowRight, LucideAngularModule, Package, QrCode, Wallet } from 'lucide-angular';
import { finalize } from 'rxjs';

import { OrdersApi } from '@core/api/orders.api';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { ToastService } from '@core/notifications/toast.service';
import { RefundMethod, ReturnStatus } from '@domain/enums/order-status.enum';
import { OrderReturn } from '@domain/models/commerce.model';
import { EmptyStateComponent, LightboxService, SkeletonComponent } from '@shared/components';
import { provideLucideIcons } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { FieldErrorComponent } from '../../../commerce-common/field-error.component';
import { touchAll } from '../../../commerce-common/form.utils';

/** Seven-step return track: Pending → Approved → Label → Shipped → Received → Restocked → Refunded. */
const TRACK = [
  'pending',
  'approved',
  'label',
  'shipped',
  'received',
  'restocked',
  'refunded',
] as const;
const CARRIERS = ['Bosta', 'Aramex', 'DHL', 'Mylerz', 'Other'];

@Component({
  selector: 'app-return-detail',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    DatePipe,
    TranslatePipe,
    MoneyPipe,
    SkeletonComponent,
    EmptyStateComponent,
    FieldErrorComponent,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ ArrowRight, Package, QrCode, Wallet })],
  templateUrl: './return-detail.component.html',
  styleUrl: './return-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReturnDetailComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(OrdersApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly toast = inject(ToastService);
  private readonly lightbox = inject(LightboxService);
  private readonly destroyRef = inject(DestroyRef);

  readonly track = TRACK;
  readonly carriers = CARRIERS;
  readonly entry = signal<OrderReturn | null>(null);
  readonly loading = signal(true);
  readonly notFound = signal(false);
  readonly submitting = signal(false);

  readonly form = this.fb.group({
    carrier: ['Bosta', [Validators.required]],
    tracking_number: ['', [Validators.required, Validators.minLength(4)]],
  });

  readonly stepIndex = computed(() => {
    const value = this.entry();
    if (!value) {
      return 0;
    }
    switch (value.status) {
      case ReturnStatus.Pending:
        return 0;
      case ReturnStatus.Approved:
        return value.shipment?.tracking_number ? 3 : value.shipment?.label_url ? 2 : 1;
      case ReturnStatus.Rejected:
        return -1;
      case ReturnStatus.Received:
        return 4;
      case ReturnStatus.Restocked:
        return 5;
      case ReturnStatus.Refunded:
      case ReturnStatus.Exchanged:
        return 6;
      default:
        return 0;
    }
  });
  readonly needsShipment = computed(() => {
    const value = this.entry();
    return !!value && value.status === ReturnStatus.Approved && !value.shipment?.tracking_number;
  });
  readonly isStoreCredit = computed(() => this.entry()?.refund_method === RefundMethod.StoreCredit);
  readonly itemsLine = computed(() =>
    (this.entry()?.items ?? []).map((item) => `${item.product_name} ×${item.quantity}`).join(', '),
  );

  constructor() {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    this.api
      .getReturn(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (value) => {
          this.entry.set(value ?? null);
          this.notFound.set(!value);
          this.loading.set(false);
          if (value?.shipment?.carrier) {
            this.form.patchValue({
              carrier: value.shipment.carrier,
              tracking_number: value.shipment.tracking_number ?? '',
            });
          }
        },
        error: () => {
          this.loading.set(false);
          this.notFound.set(true);
        },
      });
  }

  confirmShipment(): void {
    const value = this.entry();
    if (!value || this.submitting()) {
      return;
    }
    if (this.form.invalid) {
      touchAll(this.form);
      return;
    }
    this.submitting.set(true);
    this.api
      .returnShipment(value.id, this.form.getRawValue())
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (updated) => {
          this.entry.set(
            updated ?? {
              ...value,
              shipment: { ...(value.shipment ?? {}), ...this.form.getRawValue() },
            },
          );
          this.toast.show('account.shipmentConfirmed', { tone: 'success' });
        },
        error: (error: unknown) => {
          const unmapped = mapLaravelErrorsToForm(error, this.form);
          if (unmapped[0]) {
            this.toast.show(unmapped[0], { translate: false, tone: 'danger' });
          }
        },
      });
  }

  showLabel(): void {
    const url = this.entry()?.shipment?.label_url;
    if (url) {
      this.lightbox.open(url);
    }
  }
}
