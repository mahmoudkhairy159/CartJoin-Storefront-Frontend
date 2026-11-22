import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { SkeletonComponent } from '@cartjoin/dashboard-core/skeleton';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { PreferencesStore } from '@core/preferences/preferences.store';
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
  private readonly preferences = inject(PreferencesStore);
  private readonly destroyRef = inject(DestroyRef);
  private categoriesRequest?: Subscription;
  private questionsRequest?: Subscription;
  private requestedCategoriesPage = 1;
  private requestedQuestionsPage = 1;

  readonly categoryPage = signal<Paginated<FaqCategory> | null>(null);
  readonly faqPage = signal<Paginated<Faq> | null>(null);
  readonly activeCategory = signal<number | null>(null);
  readonly loading = signal(false);
  readonly faqsLoading = signal(true);
  readonly categoriesFailed = signal(false);
  readonly questionsFailed = signal(false);
  readonly categories = computed(() => this.categoryPage()?.items ?? []);
  readonly visible = computed(() => this.faqPage()?.items ?? []);

  constructor() {
    effect(() => {
      this.preferences.language();
      untracked(() => {
        const questionsRequest = this.questionsRequest;
        this.loadCategories(this.requestedCategoriesPage);
        if (questionsRequest && this.questionsRequest === questionsRequest) {
          this.loadQuestions(this.requestedQuestionsPage);
        }
      });
    });
  }

  loadCategories(page: number): void {
    this.categoriesRequest?.unsubscribe();
    const initial = this.categoryPage() === null;
    this.requestedCategoriesPage = page;
    this.loading.set(true);
    this.categoriesFailed.set(false);
    this.categoriesRequest = this.catalog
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
          this.categoriesFailed.set(true);
          this.loading.set(false);
          if (initial && !this.questionsRequest) this.select(null);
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
    this.requestedQuestionsPage = page;
    this.faqsLoading.set(true);
    this.questionsFailed.set(false);
    this.questionsRequest = this.catalog
      .faqs(page, this.activeCategory() ?? undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.faqPage.set(result);
          this.faqsLoading.set(false);
        },
        error: () => {
          this.questionsFailed.set(true);
          this.faqsLoading.set(false);
        },
      });
  }

  retryCategories(): void {
    this.loadCategories(this.requestedCategoriesPage);
  }

  retryQuestions(): void {
    this.loadQuestions(this.requestedQuestionsPage);
  }
}
