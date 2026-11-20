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
import { TranslatePipe } from '@ngx-translate/core';

import { CatalogApi } from '@core/api/catalog.api';
import { Brand } from '@domain/models/catalog.model';
import { EmptyStateComponent, PhotoComponent, SkeletonComponent } from '@shared/components';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

/** `/brands` — brand logo tiles with an A–Z filter. `GET brands` is a public browsing surface. */
@Component({
  selector: 'app-brands',
  imports: [RouterLink, TranslatePipe, SkeletonComponent, EmptyStateComponent, PhotoComponent],
  templateUrl: './brands.component.html',
  styleUrl: './brands.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BrandsComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly letters = LETTERS;
  readonly brands = signal<Brand[]>([]);
  readonly loading = signal(false);
  readonly letter = signal<string | null>(null);

  readonly sorted = computed(() => [...this.brands()].sort((a, b) => a.name.localeCompare(b.name)));
  readonly present = computed(() => new Set(this.sorted().map((b) => initialLetter(b.name))));
  readonly visible = computed(() => {
    const letter = this.letter();
    return letter ? this.sorted().filter((b) => initialLetter(b.name) === letter) : this.sorted();
  });

  constructor() {
    this.loading.set(true);
    this.catalog
      .brands()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.brands.set(page.items);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  pick(letter: string): void {
    if (!this.present().has(letter)) {
      return;
    }
    this.letter.set(this.letter() === letter ? null : letter);
  }

  /** The brand's own image only — never a product placeholder. */
  image(brand: Brand): string | null {
    return brand.image_url || null;
  }
}

function initialLetter(name: string): string {
  return name.trim().charAt(0).toUpperCase();
}
