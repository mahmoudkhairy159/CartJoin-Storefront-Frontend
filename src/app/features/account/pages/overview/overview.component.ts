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
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { of, switchMap } from 'rxjs';

import { EngagementApi } from '@core/api/engagement.api';
import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { Product } from '@domain/models/catalog.model';
import { Invoice, Order, Shipment, ShipmentEvent } from '@domain/models/commerce.model';
import { ProductCardComponent, SkeletonComponent } from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { recommendedToProduct } from '../../../commerce-common/product-adapters';
import { ParcelMapComponent } from '../../../tracking/parcel-map.component';
import { ShipmentTimelineComponent } from '../../../tracking/shipment-timeline.component';
import { buildTimeline, timelineProgress } from '../../../tracking/shipment-timeline';
import { AccountStore } from '../../account.store';
import { InvoiceCardComponent } from '../../shared/invoice-card/invoice-card.component';

/** Time-aware greeting, count-up KPIs, parcel radar, latest invoice, picks. */
@Component({
  selector: 'app-account-overview',
  imports: [
    RouterLink,
    DatePipe,
    TranslatePipe,
    MoneyPipe,
    SkeletonComponent,
    ProductCardComponent,
    ParcelMapComponent,
    ShipmentTimelineComponent,
    InvoiceCardComponent,
  ],
  templateUrl: './overview.component.html',
  styleUrl: './overview.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OverviewComponent {
  private readonly orders = inject(OrdersApi);
  private readonly engagement = inject(EngagementApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly radarLoadedFor = signal<number | null>(null);

  readonly session = inject(SessionStore);
  readonly store = inject(AccountStore);

  readonly firstName = computed(() => (this.session.customer()?.name ?? '').split(' ')[0] ?? '');
  readonly greetingKey = computed(() => {
    const hour = new Date().getHours();
    return hour < 12
      ? 'account.goodMorning'
      : hour < 18
        ? 'account.goodAfternoon'
        : 'account.goodEvening';
  });
  readonly wallet = this.store.primaryWallet;
  readonly loyalty = this.store.loyalty;
  readonly expiringSoon = computed(() => {
    const buckets = (this.loyalty()?.expiring ?? []).filter((bucket) => bucket.points > 0);
    return (
      [...buckets].sort(
        (a, b) => new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime(),
      )[0] ?? null
    );
  });
  readonly openOrders = this.store.openOrders;
  readonly shippedCount = computed(
    () => this.openOrders().filter((order) => order.status === 4).length,
  );
  readonly processingCount = computed(() => this.openOrders().length - this.shippedCount());

  readonly radar = this.store.shippedOrder;
  readonly radarShipment = signal<Shipment | null>(null);
  readonly radarEvents = signal<ShipmentEvent[]>([]);
  readonly radarLoading = signal(false);
  readonly radarSteps = computed(() => buildTimeline(this.radarShipment(), this.radarEvents()));
  readonly radarProgress = computed(() => timelineProgress(this.radarSteps()));
  readonly radarEta = computed(() => this.radarShipment()?.estimated_delivery_at ?? null);
  readonly radarEtaLabel = computed<'today' | 'tomorrow' | 'date' | null>(() => {
    const eta = this.radarEta();
    if (!eta) {
      return null;
    }
    const target = new Date(eta).toDateString();
    const now = new Date();
    if (target === now.toDateString()) {
      return 'today';
    }
    now.setDate(now.getDate() + 1);
    return target === now.toDateString() ? 'tomorrow' : 'date';
  });

  readonly picks = signal<Product[]>([]);
  readonly picksLoading = signal(true);

  constructor() {
    this.store.loadWallet();
    this.store.loadLoyalty();
    this.store.loadInvoices();

    effect(() => {
      const hit = this.radar();
      if (!hit || this.radarLoadedFor() === hit.order.id) {
        return;
      }
      this.radarLoadedFor.set(hit.order.id);
      this.loadRadar(hit.order);
    });

    this.engagement
      .personalized(4)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (entries) => {
          this.picks.set(entries.map(recommendedToProduct));
          this.picksLoading.set(false);
        },
        error: () => this.picksLoading.set(false),
      });
  }

  onInvoiceChanged(invoice: Invoice): void {
    this.store.patchInvoice(invoice);
  }

  private loadRadar(order: Order): void {
    this.radarLoading.set(true);
    this.orders
      .shipmentsForOrder(order.id)
      .pipe(
        switchMap((shipments) => {
          const shipment = shipments[0] ?? order.shipment ?? null;
          this.radarShipment.set(shipment);
          return shipment ? this.orders.track(shipment.id) : of(undefined);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (tracking) => {
          if (tracking) {
            const current = this.radarShipment();
            if (current) {
              this.radarShipment.set({
                ...current,
                ...(tracking.shipment ?? {}),
                estimated_delivery_at:
                  tracking.estimated_delivery_at ?? current.estimated_delivery_at,
              });
            }
            this.radarEvents.set(tracking.events ?? current?.events ?? []);
          }
          this.radarLoading.set(false);
        },
        error: () => this.radarLoading.set(false),
      });
  }
}
