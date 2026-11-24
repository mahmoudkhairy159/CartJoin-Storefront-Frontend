import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Observable, finalize, forkJoin } from 'rxjs';
import { EngagementApi } from '@core/api/engagement.api';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { Paginated } from '@core/models/paginated.model';
import { ToastService } from '@core/notifications/toast.service';
import { FeatureAccessStore, REVIEW_CREATE } from '@core/state/feature-access.store';
import { EligibleReviewItem, Review } from '@domain/models/engagement.model';
import { PhotoComponent, SkeletonComponent } from '@shared/components';
import { IconComponent } from '@shared/icons';
import { FieldErrorComponent } from '../../../commerce-common/field-error.component';
import { touchAll } from '../../../commerce-common/form.utils';

const REVIEW_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_REVIEW_PHOTO_BYTES = 5 * 1024 * 1024;

@Component({
  selector: 'app-account-reviews',
  imports: [
    ReactiveFormsModule, RouterLink, DatePipe, NgTemplateOutlet, TranslatePipe,
    PhotoComponent, SkeletonComponent, FieldErrorComponent, IconComponent,
  ],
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

  readonly stars = [1, 2, 3, 4, 5];
  readonly awaiting = signal<Paginated<EligibleReviewItem> | null>(null);
  readonly posted = signal<Paginated<Review> | null>(null);
  readonly active = signal<EligibleReviewItem | null>(null);
  readonly editing = signal<Review | null>(null);
  readonly confirmingDelete = signal<number | null>(null);
  readonly loading = signal(false);
  readonly loadFailed = signal(false);
  readonly submitting = signal(false);
  readonly hover = signal(0);
  readonly draggingReviewId = signal<number | null>(null);
  readonly photoAccept = REVIEW_PHOTO_TYPES.join(',');
  readonly reviewRestriction = computed(() => this.featureAccess.messageKey(REVIEW_CREATE));

  readonly form = this.fb.group({
    rating: [0, [Validators.required, Validators.min(1), Validators.max(5)]],
    title: ['', Validators.maxLength(200)],
    body: ['', Validators.maxLength(5000)],
  });

  constructor() {
    this.load();
  }

  load(eligiblePage = 1, historyPage = 1): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.loadFailed.set(false);
    forkJoin({ awaiting: this.api.eligibleReviews(eligiblePage), posted: this.api.myReviews(historyPage) })
      .pipe(finalize(() => this.loading.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ awaiting, posted }) => {
          this.awaiting.set(awaiting);
          this.posted.set(posted);
        },
        error: () => this.loadFailed.set(true),
      });
  }

  start(item: EligibleReviewItem): void {
    if (!this.featureAccess.isAvailable(REVIEW_CREATE)) return;
    this.cancel();
    this.active.set(item);
    this.form.reset({ rating: 0, title: '', body: '' });
  }

  pageTo(history: boolean, page: number): void {
    this.cancel();
    this.load(
      history ? this.awaiting()?.pagination.current_page : page,
      history ? page : this.posted()?.pagination.current_page,
    );
  }

  edit(review: Review): void {
    this.cancel();
    this.editing.set(review);
    this.form.reset({ rating: review.rating, title: review.title ?? '', body: review.body ?? '' });
  }

  cancel(): void {
    this.active.set(null);
    this.editing.set(null);
    this.confirmingDelete.set(null);
    this.hover.set(0);
    this.draggingReviewId.set(null);
  }

  rate(value: number): void {
    this.form.controls.rating.setValue(value);
    this.form.controls.rating.markAsTouched();
  }

  submit(): void {
    const item = this.active();
    const review = this.editing();
    if (this.form.invalid) {
      touchAll(this.form);
      return;
    }
    const { rating, title, body } = this.form.getRawValue();
    const payload = { rating, title: title.trim(), body: body.trim() };
    if (review?.product_id) {
      this.save(this.api.editReview(review.product_id, review.id, {
        ...payload, expected_revision: review.revision,
      }), 'account.reviewUpdated');
    } else if (item && this.featureAccess.isAvailable(REVIEW_CREATE)) {
      this.save(this.api.postReview(item.product_id, { ...payload, order_item_id: item.id }),
        'account.reviewPosted', true);
    }
  }

  remove(review: Review): void {
    if (review.product_id && this.confirmingDelete() === review.id) {
      this.save(this.api.deleteReview(review.product_id, review.id), 'account.reviewDeleted');
    }
  }

  upload(review: Review, event: Event): void {
    const input = event.target as HTMLInputElement;
    this.uploadPhoto(review, input.files);
    input.value = '';
  }

  dragPhotoOver(reviewId: number, event: DragEvent): void {
    const transfer = event.dataTransfer;
    if (!transfer?.types.includes('Files')) return;

    event.preventDefault();
    const disabled = this.submitting() || this.loading();
    transfer.dropEffect = disabled ? 'none' : 'copy';
    this.draggingReviewId.set(disabled ? null : reviewId);
  }

  dragPhotoLeave(reviewId: number): void {
    if (this.draggingReviewId() === reviewId) {
      this.draggingReviewId.set(null);
    }
  }

  dropPhoto(review: Review, event: DragEvent): void {
    event.preventDefault();
    this.dragPhotoLeave(review.id);
    this.uploadPhoto(review, event.dataTransfer?.files);
  }

  removePhoto(review: Review, imageId: number): void {
    if (review.product_id) {
      this.save(this.api.removeReviewPhoto(review.product_id, review.id, imageId), 'account.reviewPhotoRemoved');
    }
  }

  private uploadPhoto(review: Review, files: FileList | null | undefined): void {
    const file = files?.[0];
    if (!review.product_id || !file || this.submitting() || this.loading()) return;

    const supportedType = file.type
      ? REVIEW_PHOTO_TYPES.includes(file.type)
      : /\.(jpe?g|png|webp)$/i.test(file.name);
    if (files.length !== 1 || !supportedType || !file.size || file.size > MAX_REVIEW_PHOTO_BYTES) {
      this.toast.show('account.invalidReviewPhoto', { tone: 'danger' });
      return;
    }

    this.save(this.api.uploadReviewPhoto(review.product_id, review.id, file), 'account.reviewPhotoAdded');
  }

  private save(request: Observable<unknown>, success: string, isCreate = false): void {
    if (this.submitting() || this.loading()) return;
    this.submitting.set(true);
    const scope = this.featureAccess.scope();
    request
      .pipe(finalize(() => this.submitting.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.cancel();
          this.load();
          this.toast.show(success, { tone: 'success' });
        },
        error: (error: unknown) => {
          if (isCreate && scope && this.featureAccess.refreshAfterDenial(error, REVIEW_CREATE, scope)) return;
          const unmapped = mapLaravelErrorsToForm(error, this.form);
          this.toast.show(unmapped[0] ?? 'account.reviewUnavailable', {
            translate: !unmapped[0], tone: 'danger',
          });
        },
      });
  }
}
