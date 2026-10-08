import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ChevronRight, LucideAngularModule } from 'lucide-angular';
import { provideLucideIcons } from '@shared/icons';

import { CatalogApi } from '@core/api/catalog.api';
import { SessionStore } from '@core/auth/session.store';
import { Faq, FaqCategory } from '@domain/models/storefront.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { RevealDirective } from '@shared/effects';
import { SignInNudgeComponent } from '../catalog-common/sign-in-nudge.component';

/** `/faqs` — help centre: category rail + accordion. Both endpoints are auth-gated. */
@Component({
  selector: 'app-faqs',
  imports: [
    RouterLink,
    TranslatePipe,
    SkeletonComponent,
    EmptyStateComponent,
    SignInNudgeComponent,
    RevealDirective,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ ChevronRight })],
  templateUrl: './faqs.component.html',
  styleUrl: './faqs.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FaqsComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly isAuthenticated = this.session.isAuthenticated;
  readonly categories = signal<FaqCategory[]>([]);
  readonly faqs = signal<Faq[]>([]);
  readonly activeCategory = signal<number | null>(null);
  readonly loading = signal(false);
  readonly faqsLoading = signal(false);

  /** When the API ignores `category_id` the list is filtered client-side as well. */
  readonly visible = computed(() => {
    const id = this.activeCategory();
    const list = this.faqs();
    if (id === null) {
      return list;
    }
    const scoped = list.filter((f) => f.category_id === undefined || f.category_id === id);
    return scoped;
  });

  constructor() {
    if (this.session.isAuthenticated()) {
      this.loading.set(true);
      this.catalog
        .faqCategories()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (categories) => {
            this.categories.set(categories);
            this.loading.set(false);
            this.select(categories[0]?.id ?? null);
          },
          error: () => {
            this.loading.set(false);
            this.select(null);
          },
        });
    }
  }

  select(id: number | null): void {
    this.activeCategory.set(id);
    this.faqsLoading.set(true);
    this.catalog
      .faqs(id ?? undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (faqs) => {
          this.faqs.set(faqs);
          this.faqsLoading.set(false);
        },
        error: () => {
          this.faqs.set([]);
          this.faqsLoading.set(false);
        },
      });
  }
}
