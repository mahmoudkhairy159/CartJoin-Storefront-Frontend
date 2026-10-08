import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';

import { CatalogApi } from '@core/api/catalog.api';
import { PLACEHOLDER, gradientFor } from '@core/placeholders';
import { ContentBlock } from '@domain/models/storefront.model';
import { RevealDirective } from '@shared/effects';

interface JournalCard {
  key: string;
  eyebrow: string | null;
  eyebrowKey: string | null;
  title: string | null;
  titleKey: string | null;
  body: string | null;
  image: string;
  gradient: string;
}

const FALLBACK: readonly { key: string; image: string; gradient: string }[] = [
  { key: 'glazing', image: PLACEHOLDER.story2, gradient: gradientFor(1) },
  { key: 'tanning', image: PLACEHOLDER.story, gradient: gradientFor(0) },
  { key: 'siwa', image: PLACEHOLDER.story3, gradient: gradientFor(2) },
];

/** `/journal` — three editorial cards from `cms/content-blocks`, with a static fallback while a tenant has none. */
@Component({
  selector: 'app-journal',
  imports: [TranslatePipe, RevealDirective],
  templateUrl: './journal.component.html',
  styleUrl: './journal.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class JournalComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly blocks = signal<ContentBlock[]>([]);
  readonly loading = signal(true);

  readonly cards = computed<JournalCard[]>(() => {
    const blocks = this.blocks().filter((b) => b.title || b.body);
    if (blocks.length) {
      return blocks.slice(0, 6).map((block, i) => ({
        key: block.key,
        eyebrow: block.key.replace(/[-_]/g, ' '),
        eyebrowKey: null,
        title: block.title ?? null,
        titleKey: null,
        body: block.body ?? null,
        image: block.image_url || FALLBACK[i % FALLBACK.length]!.image,
        gradient: gradientFor(i),
      }));
    }
    return FALLBACK.map((f) => ({
      key: f.key,
      eyebrow: null,
      eyebrowKey: `journal.fallback.${f.key}.by`,
      title: null,
      titleKey: `journal.fallback.${f.key}.title`,
      body: null,
      image: f.image,
      gradient: f.gradient,
    }));
  });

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
