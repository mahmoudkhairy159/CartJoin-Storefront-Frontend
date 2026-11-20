import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { BuyerOrderChangeRequest } from '@core/api/orders.api';

@Component({
  selector: 'app-buyer-order-change-status',
  imports: [DatePipe, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let record = request();
    <p>
      {{ 'account.orderChanges.requestedUnits' | translate: { quantity: record.quantity } }}
      · <time [attr.datetime]="record.created_at">{{ record.created_at | date: 'd MMM yyyy' }}</time>
    </p>
    <p><strong>{{ 'account.orderChanges.reason' | translate }}</strong> {{ record.reason }}</p>
    <dl class="buyer-change-statuses">
      <div><dt>{{ 'account.orderChanges.decisionLabel' | translate }}</dt>
        <dd>{{ 'account.orderChanges.decision.' + record.decision | translate }}</dd></div>
      @if (record.amendment; as amendment) {
        <div><dt>{{ 'account.orderChanges.executionLabel' | translate }}</dt>
          <dd>{{ 'account.orderChanges.execution.' + amendment.status | translate }}</dd></div>
        <div><dt>{{ 'account.orderChanges.refundLabel' | translate }}</dt>
          <dd>{{ 'account.orderChanges.refund.' + amendment.refund_status | translate }}</dd></div>
      }
    </dl>
    @if (record.review_reason) {
      <p>{{ 'account.orderChanges.reviewMessage' | translate }} {{ record.review_reason }}</p>
    }
  `,
  styles: `
    :host { display: block; }
    p, dl { margin-block: 0.45rem; }
    .buyer-change-statuses { display: flex; flex-wrap: wrap; gap: 0.5rem 1.4rem; }
    dt { color: var(--muted); font-size: var(--cj-text-sm); }
    dd { margin: 0; font-weight: 600; }
  `,
})
export class BuyerOrderChangeStatusComponent {
  readonly request = input.required<BuyerOrderChangeRequest>();
}
