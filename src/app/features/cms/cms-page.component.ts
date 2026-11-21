import { AppImageComponent } from '@cartjoin/dashboard-core/image';
import { DatePipe, DOCUMENT, NgTemplateOutlet } from '@angular/common';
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
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription, catchError, map, of, throwError } from 'rxjs';

import { StorefrontApi } from '@core/api/storefront.api';
import { AppLanguage, I18nService } from '@core/i18n/i18n.service';
import { CmsPage } from '@domain/models/storefront.model';
import { LightboxService } from '@shared/components/lightbox/lightbox.service';
import { NotFoundComponent } from '../not-found/not-found.component';
import { CmsBlockComponent } from './cms-block.component';
import { CmsEditorialContentDirective } from './cms-editorial-content.directive';
import { CmsEditorPreviewService } from './cms-editor-preview.service';
import { CmsMetadataService } from './cms-metadata.service';
import { cmsHttpUrl, cmsPagePath, cmsRedirectPath } from './cms-paths';

@Component({
  selector: 'app-cms-page',
  imports: [AppImageComponent, CmsBlockComponent, CmsEditorialContentDirective, DatePipe, NgTemplateOutlet, TranslatePipe, NotFoundComponent],
  providers: [CmsEditorPreviewService],
  templateUrl: './cms-page.component.html',
  styleUrl: './cms-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CmsPageComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly storefront = inject(StorefrontApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly metadata = inject(CmsMetadataService);
  private readonly i18n = inject(I18nService);
  protected readonly lightbox = inject(LightboxService);
  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private initialPage = this.takeInitialPage();
  private request: Subscription | null = null;
  private loadedSlug: string | null = null;
  private loadedLanguage: AppLanguage | null = null;

  readonly editor = this.route.snapshot.data?.['cmsEditor'] ? inject(CmsEditorPreviewService) : null;
  readonly page = signal<CmsPage | null>(null);
  readonly state = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  readonly preview = computed(() => this.params().has('token'));
  readonly language = this.i18n.language;
  readonly contentLanguage = computed(() => this.page()?.content_locale ?? this.language());
  readonly media = computed(() => (this.page()?.media ?? []).flatMap((item) => {
    const origin = this.document.location.origin;
    const url = cmsHttpUrl(item.url, origin);
    if (!url || !/^image\/(avif|webp|png|jpeg|gif)$/i.test(item.mime_type ?? '')) {
      return [];
    }
    const sources = (item.variants ?? []).flatMap((variant) => {
      const source = cmsHttpUrl(variant.url, origin);
      return source ? [{ url: source.href, width: variant.width }] : [];
    });
    return [{ ...item, src: url.href, sources }];
  }));
  readonly hasLeadingBlock = computed(() => {
    const page = this.page();
    return !!page && !(page.rendered_html ?? page.content ?? '').trim() && this.media().length === 0;
  });

  constructor() {
    const editor = this.editor;
    if (editor) {
      this.metadata.protectPreview();
      effect(() => {
        const payload = editor.payload();
        this.page.set(payload?.kind === 'pages' ? payload.page : null);
      });
      return;
    }
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((query) => {
      const locale = query.get('lang');
      if (locale === 'en' || locale === 'ar') {
        this.i18n.use(locale);
      }
    });
    effect(() => {
      const params = this.params();
      const language = this.language();
      untracked(() => this.load(params.get('slug'), params.get('token'), language));
    });
    this.destroyRef.onDestroy(() => this.metadata.clear());
  }

  private load(slug: string | null, token: string | null, language: AppLanguage): void {
    this.request?.unsubscribe();

    const current = this.page();
    if (slug && this.loadedSlug === slug && this.loadedLanguage !== language && current) {
      const alternate = cmsPagePath(current.localized_paths?.[language], this.document.location.origin);
      if (alternate && alternate.pathname !== this.document.location.pathname) {
        void this.router.navigateByUrl(alternate.pathname + alternate.search, { replaceUrl: true });
        return;
      }
    }

    this.loadedSlug = slug;
    this.loadedLanguage = language;
    this.page.set(null);
    this.state.set('loading');

    if (token) {
      this.metadata.protectPreview();
    }
    const initial = this.initialPage;
    this.initialPage = null;
    if (initial?.page && initial.path === this.document.location.pathname &&
        initial.language === language) {
      this.show(initial.page, Boolean(token));
      return;
    }

    if (!slug && !token) {
      this.state.set('missing');
      return;
    }
    const read = token
      ? this.storefront.previewPage(token).pipe(map((page) => ({ page })))
      : this.storefront.page(slug!).pipe(
          map((page) => ({ page })),
          catchError((error: { status?: number }) => {
            if (error.status !== 404) {
              return throwError(() => error);
            }
            return this.storefront.pageRedirect(slug!).pipe(
              map((redirect) => ({ redirect })),
              catchError(() => of({ page: undefined })),
            );
          }),
        );
    this.request = read.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        if ('page' in result && result.page) {
          this.show(result.page, Boolean(token));
          return;
        }
        if ('redirect' in result && result.redirect) {
          const destination = cmsRedirectPath(result.redirect.to, this.document.location.origin);
          if (destination && destination.pathname !== this.document.location.pathname) {
            this.document.location.replace(destination.href);
            return;
          }
        }
        this.state.set('missing');
      },
      error: (error: { status?: number }) => this.state.set(error.status === 404 ? 'missing' : 'error'),
    });
  }

  private show(page: CmsPage, preview: boolean): void {
    this.page.set(page);
    this.metadata.apply(page, preview);
    this.state.set('ready');
  }

  private takeInitialPage(): { path: string; language: string; page: CmsPage | null } | null {
    const payload = this.document.getElementById('storefront-cms-page');
    if (!payload) {
      return null;
    }
    const path = payload.dataset['path'];
    const language = payload.dataset['language'];
    payload.remove();
    if (!path || !language) {
      return null;
    }
    try {
      return { path, language, page: JSON.parse(payload.textContent || 'null') as CmsPage | null };
    } catch {
      return null;
    }
  }
}
