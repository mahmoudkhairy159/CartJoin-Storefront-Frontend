import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { catchError, of, switchMap, tap } from 'rxjs';

import { StorefrontApi } from '@core/api/storefront.api';
import { I18nService } from '@core/i18n/i18n.service';
import { ContentBlock } from '@domain/models/storefront.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { CmsBlockComponent } from '../cms/cms-block.component';

/**
 * `/journal` — the tenant's published journal CMS blocks, reloaded when the
 * language changes. A tenant with no blocks sees an empty state; there is no
 * seeded copy or stock photography.
 */
@Component({
  selector: 'app-journal',
  imports: [CmsBlockComponent, TranslatePipe, RouterLink, EmptyStateComponent, SkeletonComponent],
  templateUrl: './journal.component.html',
  styleUrl: './journal.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class JournalComponent {
  private readonly storefront = inject(StorefrontApi);
  private readonly language = inject(I18nService).language;

  readonly blocks = signal<ContentBlock[]>([]);
  readonly loading = signal(true);

  constructor() {
    toObservable(this.language)
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.blocks.set([]);
        }),
        switchMap(() => this.storefront.journalBlocks().pipe(catchError(() => of([])))),
        takeUntilDestroyed(),
      )
      .subscribe((blocks) => {
        this.blocks.set(blocks);
        this.loading.set(false);
      });
  }
}
