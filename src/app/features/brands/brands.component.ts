import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { CatalogApi } from '@core/api/catalog.api';
import { SessionStore } from '@core/auth/session.store';
import { gradientFor, photoUrl } from '@core/placeholders';
import { Brand } from '@domain/models/catalog.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { RevealDirective } from '@shared/effects';
import { pad2 } from '../catalog-common/product-view';
import { SignInNudgeComponent } from '../catalog-common/sign-in-nudge.component';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

/** `/brands` — catalogue labels as an editorial tile grid with an A–Z filter. `GET brands` needs a session. */
@Component({
  selector: 'app-brands',
  imports: [RouterLink, TranslatePipe, SkeletonComponent, EmptyStateComponent, SignInNudgeComponent, RevealDirective],
  templateUrl: './brands.component.html',
  styleUrl: './brands.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BrandsComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly isAuthenticated = this.session.isAuthenticated;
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

  readonly pad2 = pad2;

  constructor() {
    if (this.session.isAuthenticated()) {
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
  }

  pick(letter: string): void {
    if (!this.present().has(letter)) {
      return;
    }
    this.letter.set(this.letter() === letter ? null : letter);
  }

  image(brand: Brand, index: number): string {
    return photoUrl(brand.image_url, 'products', brand.id ?? index);
  }

  gradient(brand: Brand, index: number): string {
    return gradientFor(brand.id ?? index);
  }
}

function initialLetter(name: string): string {
  return name.trim().charAt(0).toUpperCase();
}
