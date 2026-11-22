import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { CatalogApi } from '@core/api/catalog.api';
import { Pagination } from '@core/models/paginated.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { Brand } from '@domain/models/catalog.model';
import { EmptyStateComponent, PhotoComponent, SkeletonComponent } from '@shared/components';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';

const LATIN_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const ARABIC_LETTERS = 'اأإآبتثجحخدذرزسشصضطظعغفقكلمنهوي'.split('');

/** `/brands` — brand logo tiles with an A–Z filter. `GET brands` is a public browsing surface. */
@Component({
  selector: 'app-brands',
  imports: [RouterLink, TranslatePipe, EmptyStateComponent, PhotoComponent, PageNavComponent, SkeletonComponent],
  templateUrl: './brands.component.html',
  styleUrl: './brands.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BrandsComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly preferences = inject(PreferencesStore);

  readonly letters = computed(() =>
    this.preferences.language() === 'ar' ? ARABIC_LETTERS : LATIN_LETTERS,
  );
  readonly brands = signal<Brand[]>([]);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly letter = signal<string | null>(null);
  readonly page = signal(1);
  readonly pagination = signal<Pagination | null>(null);
  private readonly retryCount = signal(0);

  constructor() {
    effect((cleanup) => {
      this.retryCount();
      const letters = this.letters();
      const letter = this.letter();
      const initial = letter && letters.includes(letter) ? letter : undefined;
      this.loading.set(true);
      this.failed.set(false);
      const request = this.catalog.brands({ page: this.page(), sort: 'name', name_initial: initial }).subscribe({
        next: (result) => {
          this.brands.set(result.items);
          this.pagination.set(result.pagination);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
      cleanup(() => request.unsubscribe());
    });
  }

  pick(letter: string | null): void {
    this.letter.set(this.letter() === letter ? null : letter);
    this.page.set(1);
  }

  retry(): void {
    this.retryCount.update((count) => count + 1);
  }

  /** The brand's own image only — never a product placeholder. */
  image(brand: Brand): string | null {
    return brand.image_url || null;
  }
}
