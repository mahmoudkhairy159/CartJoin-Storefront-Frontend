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
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LucideAngularModule, Star } from 'lucide-angular';
import { finalize } from 'rxjs';

import { EngagementApi } from '@core/api/engagement.api';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { ToastService } from '@core/notifications/toast.service';
import { FeatureAccessStore, REVIEW_CREATE } from '@core/state/feature-access.store';
import { orderStep } from '@domain/enums/order-status.enum';
import { InvoiceItem, Order } from '@domain/models/commerce.model';
import { Review } from '@domain/models/engagement.model';
import { EmptyStateComponent, PhotoComponent, SkeletonComponent } from '@shared/components';
import { provideLucideIcons } from '@shared/icons';
import { FieldErrorComponent } from '../../../commerce-common/field-error.component';
import { touchAll } from '../../../commerce-common/form.utils';
import { AccountStore } from '../../account.store';

interface Awaiting {
  item: InvoiceItem;
  order: Order;
  deliveredAt: string | null;
}

interface Posted extends Awaiting {
  review: Review;
}

/**
 * There is no "my reviews" endpoint: the page lists delivered items awaiting a
 * review and posts to `products/{product}/reviews {order_item_id, rating, …}`.
 */
@Component({
  selector: 'app-account-reviews',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    DatePipe,
    TranslatePipe,
    PhotoComponent,
    SkeletonComponent,
    EmptyStateComponent,
    FieldErrorComponent,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ Star })],
  templateUrl: './reviews.component.html',
  styleUrl: './reviews.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReviewsComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(EngagementApi);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly featureAccess = inject(FeatureAccessStore);

  readonly store = inject(AccountStore);
  readonly stars = [1, 2, 3, 4, 5];
  readonly posted = signal<Posted[]>([]);
  readonly reviewedIds = signal<Set<number>>(new Set());
  readonly active = signal<Awaiting | null>(null);
  readonly submitting = signal(false);
  readonly hover = signal(0);
  readonly reviewRestriction = computed(() => this.featureAccess.messageKey(REVIEW_CREATE));

  readonly form = this.fb.group({
    rating: [0, [Validators.required, Validators.min(1), Validators.max(5)]],
    title: [''],
    body: ['', [Validators.required, Validators.minLength(10)]],
  });

  readonly awaiting = computed<Awaiting[]>(() => {
    const done = this.reviewedIds();
    return this.store
      .invoices()
      .flatMap((invoice) =>
        // The API sends enum names as strings ('delivered'); orderStep()
        // normalises both int codes and names.
        (invoice.orders ?? []).filter((order) => orderStep(order.status) === 4),
      )
      .flatMap((order) =>
        (order.items ?? [])
          .filter((item) => !item.reviewed && !done.has(item.order_item_id ?? item.id))
          .map((item) => ({ item, order, deliveredAt: order.delivered_at ?? null })),
      );
  });

  constructor() {
    this.store.loadInvoices();
  }

  start(entry: Awaiting): void {
    if (!this.featureAccess.isAvailable(REVIEW_CREATE)) {
      return;
    }
    this.active.set(entry);
    this.form.reset({ rating: 0, title: '', body: '' });
  }

  cancel(): void {
    this.active.set(null);
  }

  rate(value: number): void {
    this.form.controls.rating.setValue(value);
    this.form.controls.rating.markAsTouched();
  }

  submit(): void {
    const entry = this.active();
    const scope = this.featureAccess.scope();
    if (!entry || !scope || this.submitting() || !this.featureAccess.isAvailable(REVIEW_CREATE)) {
      return;
    }
    if (this.form.invalid) {
      touchAll(this.form);
      return;
    }
    const productId = entry.item.product_id;
    if (!productId) {
      this.toast.show('account.reviewUnavailable', { tone: 'danger' });
      return;
    }
    const value = this.form.getRawValue();
    this.submitting.set(true);
    this.api
      .postReview(productId, {
        order_item_id: entry.item.order_item_id ?? entry.item.id,
        rating: value.rating,
        title: value.title.trim() || undefined,
        body: value.body.trim(),
      })
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (review) => {
          if (scope !== this.featureAccess.scope()) {
            return;
          }
          const key = entry.item.order_item_id ?? entry.item.id;
          this.reviewedIds.update((set) => new Set([...set, key]));
          if (review) {
            this.posted.update((list) => [{ ...entry, review }, ...list]);
          }
          this.active.set(null);
          this.toast.show('account.reviewPosted', { tone: 'success' });
        },
        error: (error: unknown) => {
          if (this.featureAccess.refreshAfterDenial(error, REVIEW_CREATE, scope)) {
            return;
          }
          const unmapped = mapLaravelErrorsToForm(error, this.form);
          if (unmapped[0]) {
            this.toast.show(unmapped[0], { translate: false, tone: 'danger' });
          }
        },
      });
  }
}
