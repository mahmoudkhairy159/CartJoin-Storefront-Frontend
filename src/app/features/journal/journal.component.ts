import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { catchError, of, switchMap, tap } from 'rxjs';

import { StorefrontApi } from '@core/api/storefront.api';
import { I18nService } from '@core/i18n/i18n.service';
import { ContentBlock } from '@domain/models/storefront.model';
import { CmsBlockComponent } from '../cms/cms-block.component';

@Component({
  selector: 'app-journal',
  imports: [CmsBlockComponent, TranslatePipe],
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
    toObservable(this.language).pipe(
      tap(() => {
        this.loading.set(true);
        this.blocks.set([]);
      }),
      switchMap(() => this.storefront.journalBlocks().pipe(catchError(() => of([])))),
      takeUntilDestroyed(),
    ).subscribe((blocks) => {
      this.blocks.set(blocks);
      this.loading.set(false);
    });
  }
}
