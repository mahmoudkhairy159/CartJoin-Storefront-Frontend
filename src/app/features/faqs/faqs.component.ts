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
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { SkeletonComponent } from '@cartjoin/dashboard-core/skeleton';
import { TranslatePipe } from '@ngx-translate/core';
import { StorefrontMetadataService } from '@core/seo/storefront-metadata.service';
import { Subscription, finalize, map } from 'rxjs';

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
  imports: [
    RouterLink,
    TranslatePipe,
    SkeletonComponent,
    EmptyStateComponent,
    IconComponent,
    PageNavComponent,
  ],
  templateUrl: './faqs.component.html',
  styleUrl: './faqs.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FaqsComponent {
  private readonly metadata = inject(StorefrontMetadataService);
  private readonly catalog = inject(CatalogApi);
  private readonly preferences = inject(PreferencesStore);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private categoriesRequest?: Subscription;
  private questionsRequest?: Subscription;
  private articleRequest?: Subscription;
  private voteRequest?: Subscription;
  private requestedCategoriesPage = 1;
  private requestedQuestionsPage = 1;

  readonly categoryPage = signal<Paginated<FaqCategory> | null>(null);
  readonly faqPage = signal<Paginated<Faq> | null>(null);
  readonly activeCategory = signal<number | null>(null);
  readonly loading = signal(false);
  readonly faqsLoading = signal(true);
  readonly categoriesFailed = signal(false);
  readonly questionsFailed = signal(false);
  readonly search = signal('');
  readonly articleId = toSignal(this.route.paramMap.pipe(map((params) => params.get('id'))), {
    initialValue: this.route.snapshot.paramMap.get('id'),
  });
  readonly article = signal<Faq | null>(null);
  readonly articleLoading = signal(false);
  readonly articleFailed = signal(false);
  readonly articleMissing = signal(false);
  readonly voting = signal(false);
  readonly voteFailed = signal(false);
  readonly categories = computed(() => this.categoryPage()?.items ?? []);
  readonly visible = computed(() => this.faqPage()?.items ?? []);

  constructor() {
    effect(() => {
      const article = this.article();
      if (article && this.articleId() === String(article.id) && !this.articleLoading()) {
        this.metadata.applyDirectory({ title: article.question, description: article.answer });
      }
    });
    effect(() => {
      this.preferences.language();
      const articleId = this.articleId();
      untracked(() => {
        if (articleId !== null) {
          this.loadArticle(articleId);
        } else {
          this.loadCategories(this.requestedCategoriesPage);
          this.loadQuestions(this.requestedQuestionsPage);
        }
      });
    });
  }

  loadCategories(page: number): void {
    this.categoriesRequest?.unsubscribe();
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
          const selected = this.activeCategory();
          if (selected !== null && !result.items.some((category) => category.id === selected)) {
            this.select(null);
          }
        },
        error: () => {
          this.categoriesFailed.set(true);
          this.loading.set(false);
        },
      });
  }

  applySearch(event: Event, value: string): void {
    event.preventDefault();
    const search = value.trim();
    if (this.search() === search) return;
    this.search.set(search);
    this.faqPage.set(null);
    this.loadQuestions(1);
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
      .faqs(page, this.activeCategory() ?? undefined, this.search() || undefined)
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

  loadArticle(reference = this.articleId()): void {
    this.articleRequest?.unsubscribe();
    this.voteRequest?.unsubscribe();
    this.article.set(null);
    this.articleFailed.set(false);
    this.voteFailed.set(false);
    const id = Number(reference);
    const valid = reference !== null && /^[1-9]\d*$/.test(reference) && Number.isSafeInteger(id);
    this.articleMissing.set(!valid);
    if (!valid) return;

    this.articleLoading.set(true);
    this.articleRequest = this.catalog
      .faq(id)
      .pipe(
        finalize(() => this.articleLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (article) => {
          this.article.set(article ?? null);
          this.articleMissing.set(!article);
        },
        error: (error: { status?: number; statusCode?: number }) => {
          const missing = (error.status ?? error.statusCode) === 404;
          this.articleMissing.set(missing);
          this.articleFailed.set(!missing);
        },
      });
  }

  vote(helpful: 0 | 1): void {
    const article = this.article();
    if (!article || this.voting()) return;

    this.voting.set(true);
    this.voteFailed.set(false);
    this.voteRequest = this.catalog
      .voteOnFaq(article.id, helpful)
      .pipe(
        finalize(() => this.voting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (helpfulness) => {
          if (helpfulness) this.article.set({ ...article, ...helpfulness });
          else this.voteFailed.set(true);
        },
        error: () => this.voteFailed.set(true),
      });
  }
}
