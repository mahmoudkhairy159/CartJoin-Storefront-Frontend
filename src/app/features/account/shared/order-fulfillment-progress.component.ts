import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { OrdersApi, PhysicalProgress } from '@core/api/orders.api';
import { I18nService } from '@core/i18n/i18n.service';
import { SkeletonComponent } from '@shared/components/skeleton/skeleton.component';

const COPY = {
  en: { title: 'Delivery progress', loading: 'Loading parcel progress…', failed: 'Parcel progress is temporarily unavailable.', retry: 'Try again', required: 'Units still required', dispatched: 'Handed to carrier', delivered: 'Received by customer', pending: 'Awaiting physical confirmation', test: 'Test / preview evidence', unknown: 'Actual carrier handoff time is unknown.', parcel: 'Parcel', note: 'Delivery progress does not confirm payment collection.', unverified: 'Verified parcel coverage is not available yet. Check the order status or contact the store for help.' },
  ar: { title: 'تقدم التوصيل', loading: 'جارٍ تحميل تقدم الشحنات…', failed: 'تقدم الشحنات غير متاح مؤقتاً.', retry: 'إعادة المحاولة', required: 'الوحدات المطلوبة المتبقية', dispatched: 'تم التسليم للناقل', delivered: 'استلم العميل', pending: 'بانتظار التأكيد الفعلي', test: 'دليل اختبار أو معاينة', unknown: 'وقت التسليم الفعلي للناقل غير معروف.', parcel: 'الشحنة', note: 'تقدم التوصيل لا يؤكد تحصيل الدفع.', unverified: 'تغطية الشحنات الموثقة غير متاحة حالياً. راجع حالة الطلب أو تواصل مع المتجر للمساعدة.' },
} as const;

@Component({
  selector: 'app-order-fulfillment-progress',
  imports: [DatePipe, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="fulfillment" [attr.aria-label]="copy().title" [attr.aria-busy]="loading()">
      <h3>{{ copy().title }} · {{ orderNumber() }}</h3>
      @if (loading() && !progress()) { <app-skeleton kind="table-row" [columns]="3" [label]="copy().loading" /> }
      @if (failed()) { <p role="alert">{{ copy().failed }}</p><button class="btn sm" type="button" (click)="retry.update(increment)">{{ copy().retry }}</button> }
      @if (progress(); as record) {
        <dl><div><dt>{{ copy().required }}</dt><dd>{{ record.required_quantity }}</dd></div>
        <div><dt>{{ copy().dispatched }}</dt><dd dir="ltr">{{ record.packing_complete ? record.dispatched_quantity + ' / ' + record.required_quantity : '—' }}</dd></div>
        <div><dt>{{ copy().delivered }}</dt><dd dir="ltr">{{ record.packing_complete ? record.delivered_quantity + ' / ' + record.required_quantity : '—' }}</dd></div></dl>
        @if (!record.packing_complete) { <p role="status">{{ copy().unverified }}</p> }
        @if (record.is_test) { <p class="marker">{{ copy().test }}</p> }
        @if (!record.parcels.length) { <p>{{ copy().pending }}</p> }
        @if (record.all_dispatched && !record.dispatched_at) { <p>{{ copy().unknown }}</p> }
        <ul>@for (parcel of record.parcels; track parcel.shipment_id) {
          <li><strong>{{ copy().parcel }} #{{ parcel.shipment_id }} · {{ parcel.quantity }}</strong>
            <span>{{ parcel.delivered ? copy().delivered : parcel.dispatched ? copy().dispatched : copy().pending }}</span>
            @if (parcel.delivered_at) { <time [attr.datetime]="parcel.delivered_at">{{ parcel.delivered_at | date:'medium':undefined:i18n.language() }}</time> }
          </li>
        }</ul><p class="note">{{ copy().note }}</p>
      }
    </section>
  `,
  styles: `
    :host { display: block; margin-block: var(--cj-space-5); }
    .fulfillment { padding: var(--cj-space-5); background: var(--surface); border: 1px solid var(--hairline); border-radius: var(--radius-md); box-shadow: var(--shadow-1); }
    h3 { margin: 0 0 var(--cj-space-4); font-size: var(--cj-text-base); font-weight: 600; }
    dl { display: flex; flex-wrap: wrap; gap: var(--cj-space-5) var(--cj-space-10); margin: 0; }
    dt, .note, time { font-size: var(--cj-text-sm); color: var(--muted); }
    dd { margin: 6px 0 0; font-size: var(--cj-text-xl); font-weight: 600; color: var(--ink); font-variant-numeric: tabular-nums; }
    ul { padding: 0; list-style: none; }
    li { display: flex; flex-wrap: wrap; gap: var(--cj-space-2) var(--cj-space-4); padding-block: var(--cj-space-3); border-block-end: 1px solid var(--hairline); }
    .marker { display: inline-flex; padding: 2px var(--cj-space-2); border-radius: var(--radius-xs); background: var(--info-soft); color: var(--info); font-size: var(--cj-text-sm); font-weight: 500; }
    .note { margin-block-end: 0; }
  `,
})
export class OrderFulfillmentProgressComponent {
  private readonly api = inject(OrdersApi);
  readonly i18n = inject(I18nService);
  readonly orderId = input.required<number>();
  readonly orderNumber = input('');
  readonly copy = computed(() => COPY[this.i18n.language()]);
  readonly progress = linkedSignal({ source: this.orderId, computation: (): PhysicalProgress | null => null });
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly retry = signal(0);
  readonly increment = (value: number) => value + 1;
  constructor() {
    effect((onCleanup) => {
      const id = this.orderId(); this.retry();
      this.loading.set(true); this.failed.set(false);
      const request = this.api.fulfillmentProgress(id).subscribe({
        next: (result) => { this.progress.set(result ?? null); this.loading.set(false); this.failed.set(!result); },
        error: () => { this.loading.set(false); this.failed.set(true); },
      });
      onCleanup(() => request.unsubscribe());
    });
  }
}
