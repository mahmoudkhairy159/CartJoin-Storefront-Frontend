import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { SkeletonComponent } from '@cartjoin/dashboard-core/skeleton';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { Paginated } from '@core/models/paginated.model';
import { Faq, FaqCategory } from '@domain/models/storefront.model';
import { EmptyStateComponent } from '@shared/components';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';
import { IconComponent } from '@shared/icons';

/** `/faqs` — help centre: category rail + accordion. Both endpoints are public browsing surfaces. */
@Component({
  selector: 'app-faqs',
  imports: [RouterLink, TranslatePipe, SkeletonComponent, EmptyStateComponent, IconComponent, PageNavComponent],
  templateUrl: './faqs.component.html',
  styleUrl: './faqs.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FaqsComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly destroyRef = inject(DestroyRef);
  private questionsRequest?: Subscription;

  readonly categoryPage = signal<Paginated<FaqCategory> | null>(null);
  readonly faqPage = signal<Paginated<Faq> | null>(null);
  readonly activeCategory = signal<number | null>(null);
  readonly loading = signal(false);
  readonly faqsLoading = signal(true);
  readonly categories = computed(() => this.categoryPage()?.items ?? []);
  readonly visible = computed(() => this.faqPage()?.items ?? []);

  constructor() {
    this.loadCategories(1);
  }

  loadCategories(page: number): void {
    const initial = this.categoryPage() === null;
    this.loading.set(true);
    this.catalog
      .faqCategories(page)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.categoryPage.set(result);
          this.loading.set(false);
          if (initial || !result.items.some((category) => category.id === this.activeCategory())) {
            this.select(result.items[0]?.id ?? null);
          }
        },
        error: () => {
          this.loading.set(false);
          if (initial) this.select(null);
        },
      });
  }

  select(id: number | null): void {
    if (id === this.activeCategory() && this.faqPage()) return;
    this.activeCategory.set(id);
    this.faqPage.set(null);
    this.loadQuestions(1);
  }

  loadQuestions(page: number): void {
    this.questionsRequest?.unsubscribe();
    this.faqsLoading.set(true);
    this.questionsRequest = this.catalog
      .faqs(page, this.activeCategory() ?? undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.faqPage.set(result);
          this.faqsLoading.set(false);
        },
        error: () => {
          this.faqsLoading.set(false);
        },
      });
  }
}
