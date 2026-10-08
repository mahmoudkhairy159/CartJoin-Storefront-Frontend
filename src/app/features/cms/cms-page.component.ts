import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription } from 'rxjs';

import { StorefrontApi } from '@core/api/storefront.api';
import { CmsPage } from '@domain/models/storefront.model';
import { RevealDirective } from '@shared/effects';
import { NotFoundComponent } from '../not-found/not-found.component';

/**
 * `/page/:slug` — a tenant CMS page. `body` is HTML authored in the tenant
 * dashboard and is rendered through `[innerHTML]`, which runs Angular's
 * default sanitizer (scripts, event handlers and javascript: URLs are stripped).
 */
@Component({
  selector: 'app-cms-page',
  imports: [DatePipe, TranslatePipe, RevealDirective, NotFoundComponent],
  templateUrl: './cms-page.component.html',
  styleUrl: './cms-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CmsPageComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly storefront = inject(StorefrontApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly params = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  private request: Subscription | null = null;

  readonly page = signal<CmsPage | null>(null);
  readonly loading = signal(true);
  readonly notFound = signal(false);

  constructor() {
    effect(() => {
      const slug = this.params().get('slug');
      untracked(() => this.load(slug));
    });
  }

  private load(slug: string | null): void {
    this.request?.unsubscribe();
    this.page.set(null);
    this.notFound.set(false);
    if (!slug) {
      this.loading.set(false);
      this.notFound.set(true);
      return;
    }
    this.loading.set(true);
    this.request = this.storefront
      .page(slug)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.loading.set(false);
          if (!page) {
            this.notFound.set(true);
            return;
          }
          this.page.set(page);
        },
        error: () => {
          this.loading.set(false);
          this.notFound.set(true);
        },
      });
  }
}
