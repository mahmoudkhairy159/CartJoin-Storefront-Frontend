import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Copy, LucideAngularModule, Sparkles } from 'lucide-angular';
import { EMPTY, forkJoin, map, of, switchMap } from 'rxjs';

import { OrdersApi } from '@core/api/orders.api';
import { ToastService } from '@core/notifications/toast.service';
import { Invoice, Order, Shipment, ShipmentEvent } from '@domain/models/commerce.model';
import { provideLucideIcons } from '@shared/icons';
import { EmptyStateComponent, PhotoComponent, SkeletonComponent } from '@shared/components';
import { RevealDirective } from '@shared/effects';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { ParcelMapComponent } from './parcel-map.component';
import { ShipmentTimelineComponent } from './shipment-timeline.component';
import { TimelineStep, buildTimeline, isDelivered, timelineProgress } from './shipment-timeline';

/**
 * `/track/:orderNo` — "On its way." Finds the order through the customer's
 * invoices (or `?invoice=` when known), loads `shipments/orders/{order}` and
 * the carrier feed from `shipments/{id}/track`.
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
    RevealDirective,
    ParcelMapComponent,
    ShipmentTimelineComponent,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ Copy, Sparkles })],
  templateUrl: './tracking.component.html',
  styleUrl: './tracking.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TrackingComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(OrdersApi);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly orderNo = signal(this.route.snapshot.paramMap.get('orderNo') ?? '');
  readonly loading = signal(true);
  readonly notFound = signal(false);
  readonly invoice = signal<Invoice | null>(null);
  readonly order = signal<Order | null>(null);
  readonly shipment = signal<Shipment | null>(null);
  readonly events = signal<ShipmentEvent[]>([]);

  readonly steps = computed<TimelineStep[]>(() => buildTimeline(this.shipment(), this.events()));
  readonly progress = computed(() => timelineProgress(this.steps()));
  readonly delivered = computed(() => isDelivered(this.shipment()));
  readonly currency = computed(() => this.invoice()?.currency ?? 'EGP');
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
  readonly origin = computed(() => this.shipment()?.origin_label ?? this.order()?.vendor?.name ?? null);

  constructor() {
    const invoiceParam = this.route.snapshot.queryParamMap.get('invoice');
    const orderNo = this.orderNo();
    const invoice$ = invoiceParam
      ? this.api.invoice(invoiceParam).pipe(map((invoice) => (invoice ? [invoice] : [])))
      : this.api.invoices({ search: orderNo, per_page: 50 }).pipe(map((page) => page.items));

    invoice$
      .pipe(
        switchMap((invoices) => {
          const match = findOrder(invoices, orderNo);
          if (!match) {
            this.notFound.set(true);
            this.loading.set(false);
            return EMPTY;
          }
          this.invoice.set(match.invoice);
          this.order.set(match.order);
          return this.api.shipmentsForOrder(match.order.id);
        }),
        switchMap((shipments) => {
          const shipment = shipments[0] ?? this.order()?.shipment ?? null;
          this.shipment.set(shipment);
          if (!shipment) {
            return of(null);
          }
          return forkJoin({ shipment: of(shipment), tracking: this.api.track(shipment.id) });
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => {
          if (result) {
            const tracking = result.tracking;
            const merged: Shipment = { ...result.shipment, ...(tracking?.shipment ?? {}) };
            if (tracking?.estimated_delivery_at) {
              merged.estimated_delivery_at = tracking.estimated_delivery_at;
            }
            this.shipment.set(merged);
            this.events.set(tracking?.events ?? result.shipment.events ?? []);
          }
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          if (!this.order()) {
            this.notFound.set(true);
          }
        },
      });
  }

  copyTracking(): void {
    const number = this.shipment()?.tracking_number;
    if (!number) {
      return;
    }
    void navigator.clipboard?.writeText(number).then(() => this.toast.show('tracking.numberCopied'));
  }

  todo(key: string): void {
    // TODO(backend): delivery instructions / reschedule need carrier endpoints.
    this.toast.show(key);
  }
}

function findOrder(invoices: Invoice[], orderNo: string): { invoice: Invoice; order: Order } | null {
  const needle = orderNo.toLowerCase();
  for (const invoice of invoices) {
    const order = (invoice.orders ?? []).find(
      (candidate) => candidate.order_number.toLowerCase() === needle || String(candidate.id) === orderNo,
    );
    if (order) {
      return { invoice, order };
    }
  }
  return null;
}
