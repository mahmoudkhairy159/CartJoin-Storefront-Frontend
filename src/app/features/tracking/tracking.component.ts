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
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { EMPTY, Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';

import { OrdersApi, PhysicalProgress } from '@core/api/orders.api';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { Invoice, Order, Shipment, ShipmentEvent } from '@domain/models/commerce.model';
import { orderStep } from '@domain/enums/order-status.enum';
import { EmptyStateComponent, PhotoComponent, SkeletonComponent } from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { ParcelMapComponent } from './parcel-map.component';
import { ShipmentTimelineComponent } from './shipment-timeline.component';
import { TimelineStep, buildTimeline, timelineProgress } from './shipment-timeline';
import { IconComponent } from '@shared/icons';

/**
 * `/track/:orderNo` — "On its way." Finds the order through the customer's
 * invoices (or `?invoice=` when known), loads `shipments/orders/{order}` and
 * the carrier feed for the selected parcel.
 */
@Component({
  selector: 'app-tracking',
  imports: [
    RouterLink,
    DatePipe,
    TranslatePipe,
    MoneyPipe,
    PhotoComponent,
    SkeletonComponent,
    EmptyStateComponent,
    ParcelMapComponent,
    ShipmentTimelineComponent,
    IconComponent,
  ],
  templateUrl: './tracking.component.html',
  styleUrl: './tracking.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TrackingComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(OrdersApi);
  private readonly preferences = inject(PreferencesStore);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly orderNo = signal(this.route.snapshot.paramMap.get('orderNo') ?? '');
  readonly loading = signal(true);
  readonly notFound = signal(false);
  readonly invoice = signal<Invoice | null>(null);
  readonly order = signal<Order | null>(null);
  readonly shipments = signal<Shipment[]>([]);
  readonly fulfillment = signal<PhysicalProgress | null>(null);
  readonly selectedShipmentId = signal<number | null>(null);
  readonly parcelLoading = signal(false);
  readonly parcelTrackingFailed = signal(false);
  readonly shipment = signal<Shipment | null>(null);
  readonly events = signal<ShipmentEvent[]>([]);

  readonly steps = computed<TimelineStep[]>(() => buildTimeline(this.shipment(), this.events()));
  readonly progress = computed(() => timelineProgress(this.steps()));
  readonly delivered = computed(() => {
    const evidence = this.fulfillment();
    if (evidence?.packing_complete) {
      return !evidence.is_test && evidence.all_delivered;
    }
    return !!this.order() && orderStep(this.order()!.status) === 4;
  });
  readonly partiallyDelivered = computed(() => {
    const evidence = this.fulfillment();
    return (
      evidence !== null &&
      !evidence.is_test &&
      !evidence.all_delivered &&
      evidence.delivered_quantity > 0
    );
  });
  readonly deliveredAt = computed(
    () => this.fulfillment()?.delivered_at ?? this.order()?.delivered_at ?? null,
  );
  readonly currency = computed(() => this.invoice()?.currency);
  readonly items = computed(() => this.shipment()?.items ?? this.order()?.items ?? []);
  readonly eta = computed(() => this.shipment()?.estimated_delivery_at ?? null);
  readonly etaIsTomorrow = computed(() => {
    const eta = this.eta();
    if (!eta) {
      return false;
    }
    const target = new Date(eta);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return target.toDateString() === tomorrow.toDateString();
  });
  readonly etaIsToday = computed(() => {
    const eta = this.eta();
    return !!eta && new Date(eta).toDateString() === new Date().toDateString();
  });
  readonly currentLocation = computed(() => {
    const latest = [...this.events()].sort(
      (a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime(),
    )[0];
    return latest?.location ?? null;
  });
  readonly destination = computed(() => {
    const address = this.order()?.shipping_address;
    if (this.shipment()?.destination_label) {
      return this.shipment()?.destination_label ?? null;
    }
    return address ? [address.label, address.city].filter(Boolean).join(' · ') || null : null;
  });
  readonly origin = computed(
    () => this.shipment()?.origin_label ?? this.order()?.vendor?.name ?? null,
  );

  constructor() {
    const invoiceParam = this.route.snapshot.queryParamMap.get('invoice');
    const orderNo = this.orderNo();
    const reference = /^\d+$/.test(orderNo) ? { order_id: orderNo } : { order_reference: orderNo };
    const returnParam = this.route.snapshot.queryParamMap.get('return');
    const invoice$ = invoiceParam
      ? this.api.invoice(invoiceParam).pipe(map((invoice) => (invoice ? [invoice] : [])))
      : this.api.invoices({ ...reference, per_page: 1 }).pipe(map((page) => page.items));
    const order$: Observable<{ invoice: Invoice | null; order: Order } | null> = returnParam
      ? this.api.getReturn(returnParam).pipe(
          map((entry) => {
            const order = entry?.replacement_order;
            return order?.order_number === orderNo ? { invoice: null, order } : null;
          }),
        )
      : invoice$.pipe(map((invoices) => findOrder(invoices, orderNo)));

    toObservable(this.preferences.language)
      .pipe(
        switchMap(() => order$.pipe(
          switchMap((match) => {
            if (!match) {
              this.notFound.set(true);
              this.loading.set(false);
              return EMPTY;
            }
            this.notFound.set(false);
            this.invoice.set(match.invoice);
            this.order.set(match.order);
            return forkJoin({
              shipments: this.api.shipmentsForOrder(match.order.id),
              proof: this.api.fulfillmentProgress(match.order.id).pipe(catchError(() => of(undefined))),
            });
          }),
          catchError(() => {
            this.loading.set(false);
            if (!this.order()) this.notFound.set(true);
            return EMPTY;
          }),
        )),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ shipments, proof }) => {
          const parcels = shipments.filter((shipment) => !shipment.is_voided);
          const fallback = this.order()?.shipment;
          if (!parcels.length && fallback && !fallback.is_voided) parcels.push(fallback);
          this.shipments.set(parcels);
          this.fulfillment.set(proof ?? null);
          this.selectedShipmentId.update((id) =>
            parcels.some((parcel) => parcel.id === id) ? id : parcels[0]?.id ?? null,
          );
          this.loading.set(false);
        },
      });

    effect((onCleanup) => {
      this.preferences.language();
      const selectedId = this.selectedShipmentId();
      const selected = this.shipments().find((parcel) => parcel.id === selectedId);
      this.shipment.set(selected ?? null);
      this.events.set(selected?.events ?? []);
      this.parcelLoading.set(!!selected);
      this.parcelTrackingFailed.set(false);
      if (!selected) return;

      const request = this.api.shipmentTracking(selected.id).subscribe({
        next: (tracking) => {
          if (tracking) {
            this.shipment.set({
              ...selected,
              ...tracking.shipment,
              estimated_delivery_at:
                tracking.estimated_delivery_at ??
                tracking.shipment?.estimated_delivery_at ??
                selected.estimated_delivery_at,
            });
            this.events.set(tracking.events ?? tracking.shipment?.events ?? selected.events ?? []);
          }
          this.parcelLoading.set(false);
        },
        error: () => {
          this.parcelLoading.set(false);
          this.parcelTrackingFailed.set(true);
        },
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  copyTracking(): void {
    const number = this.shipment()?.tracking_number;
    if (!number) {
      return;
    }
    void navigator.clipboard
      ?.writeText(number)
      .then(() => this.toast.show('tracking.numberCopied'));
  }
}

function findOrder(
  invoices: Invoice[],
  orderNo: string,
): { invoice: Invoice; order: Order } | null {
  const needle = orderNo.toLowerCase();
  for (const invoice of invoices) {
    const order = (invoice.orders ?? []).find(
      (candidate) =>
        candidate.order_number.toLowerCase() === needle || String(candidate.id) === orderNo,
    );
    if (order) {
      return { invoice, order };
    }
  }
  return null;
}
