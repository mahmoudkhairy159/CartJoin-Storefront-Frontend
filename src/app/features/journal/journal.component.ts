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
import { ContentBlock } from '@domain/models/storefront.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';

interface JournalCard {
  key: string;
  title: string | null;
  body: string | null;
  image: string | null;
}

/**
 * `/journal` — the tenant's own `cms/content-blocks`. A tenant with no blocks
 * sees an empty state; there is no seeded copy or stock photography.
 */
@Component({
  selector: 'app-journal',
  imports: [TranslatePipe, RouterLink, EmptyStateComponent, SkeletonComponent],
  templateUrl: './journal.component.html',
  styleUrl: './journal.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class JournalComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly blocks = signal<ContentBlock[]>([]);
  readonly loading = signal(true);

  readonly cards = computed<JournalCard[]>(() =>
    this.blocks()
      .filter((b) => b.title?.trim() || b.body?.trim())
      .slice(0, 12)
      .map((block) => ({
        key: block.key,
        title: block.title?.trim() || null,
        body: block.body?.trim() || null,
        image: block.image_url || null,
      })),
  );

  constructor() {
    this.catalog
      .contentBlocks()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blocks) => {
          this.blocks.set(blocks);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }
}
