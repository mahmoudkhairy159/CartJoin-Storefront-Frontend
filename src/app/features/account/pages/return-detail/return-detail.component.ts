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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { OrdersApi } from '@core/api/orders.api';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { RefundMethod, ReturnStatus } from '@domain/enums/order-status.enum';
import { OrderReturn, ReturnShipmentPayload } from '@domain/models/commerce.model';
import { EmptyStateComponent, LightboxService, SkeletonComponent } from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { FieldErrorComponent } from '../../../commerce-common/field-error.component';
import { touchAll } from '../../../commerce-common/form.utils';
import { IconComponent } from '@shared/icons';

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
    IconComponent,
  ],
  templateUrl: './return-detail.component.html',
  styleUrl: './return-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReturnDetailComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(OrdersApi);
  private readonly preferences = inject(PreferencesStore);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly toast = inject(ToastService);
  private readonly lightbox = inject(LightboxService);
  private readonly destroyRef = inject(DestroyRef);

  readonly track = TRACK;
  readonly carriers = CARRIERS;
  private shipmentRequest?: { returnId: number; payload: ReturnShipmentPayload; key: string };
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
        return this.reverseShipments().some((shipment) => shipment.tracking_number) || value.shipment?.tracking_number ? 3 : this.returnLabel() ? 2 : 1;
      case ReturnStatus.Rejected:
      case ReturnStatus.Cancelled:
      case ReturnStatus.Expired:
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
  readonly reverseShipments = computed(() => this.entry()?.shipments ?? []);
  readonly returnLabel = computed(() =>
    this.reverseShipments().find((shipment) => shipment.label_url)?.label_url ?? this.entry()?.shipment?.label_url,
  );
  readonly needsShipment = computed(() => {
    const value = this.entry();
    if (!value || value.status !== ReturnStatus.Approved) return false;
    return value.can_attach_shipment ?? (!value.shipment?.tracking_number
      && !this.reverseShipments().some((shipment) => shipment.tracking_number));
  });
  readonly isStoreCredit = computed(() => {
    const entry = this.entry();
    return (entry?.refund_method ?? entry?.requested_refund_method) === RefundMethod.StoreCredit;
  });
  readonly itemsLine = computed(() =>
    (this.entry()?.items ?? []).filter((item) => item.product_name)
      .map((item) => `${item.product_name} ×${item.quantity_requested ?? item.quantity}`).join(', '),
  );

  constructor() {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    effect((onCleanup) => {
      this.preferences.language();
      const request = this.api.getReturn(id).subscribe({
        next: (value) => {
          this.entry.set(value ?? null);
          this.notFound.set(!value);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.notFound.set(true);
        },
      });
      onCleanup(() => request.unsubscribe());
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
    const raw = this.form.getRawValue();
    const payload = { carrier: raw.carrier, tracking_number: raw.tracking_number.trim() };
    const previous = this.shipmentRequest;
    if (previous?.returnId !== value.id || previous.payload.carrier !== payload.carrier
      || previous.payload.tracking_number !== payload.tracking_number) {
      this.shipmentRequest = { returnId: value.id, payload, key: crypto.randomUUID() };
    }
    const request = this.shipmentRequest;
    if (!request) return;
    this.submitting.set(true);
    this.api
      .returnShipment(value.id, payload, request.key)
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (shipment) => {
          if (!shipment) return;
          this.entry.update((entry) => entry?.id === value.id
            ? { ...entry, shipments: [...(entry.shipments ?? []).filter((item) => item.id !== shipment.id), shipment] }
            : entry);
          this.shipmentRequest = undefined;
          this.form.controls.tracking_number.reset();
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
    const url = this.returnLabel();
    if (url) {
      this.lightbox.open(url);
    }
  }
}
