import { AppImageComponent } from '@cartjoin/dashboard-core/image';
import { CmsEditorialContentDirective } from './cms-editorial-content.directive';
import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { I18nService } from '@core/i18n/i18n.service';
import { IconComponent } from '@shared/icons';

import { ContentBlock } from '@domain/models/storefront.model';
import { LightboxService } from '@shared/components/lightbox/lightbox.service';
import { cmsHttpUrl, storefrontPath } from './cms-paths';

@Component({
  selector: 'app-cms-block',
  imports: [AppImageComponent, CmsEditorialContentDirective, RouterLink, IconComponent, TranslatePipe],
  host: {
    '[attr.lang]': 'block().content_locale',
    '[attr.dir]': "block().content_locale === 'ar' ? 'rtl' : block().content_locale === 'en' ? 'ltr' : null",
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (imageUrl(); as image) {
      @if (previewMedia()) {
        <button class="image-preview" type="button" aria-haspopup="dialog"
          [attr.aria-label]="('designCatalog.enlargeImage' | translate) + (block().image_alt ? ' · ' + block().image_alt : '')"
          [title]="'designCatalog.enlargeImage' | translate"
          (click)="lightbox.open(image, block().image_alt ?? block().title ?? '')">
          <img appImage [appImagePriority]="leading() && format() === 'image_cta'" [appImagePlaceholder]="true" [src]="image" [alt]="block().image_alt ?? ''" />
        </button>
      } @else {
        <img appImage [appImagePriority]="leading() && format() === 'image_cta'" [appImagePlaceholder]="true" [src]="image" [alt]="block().image_alt ?? ''" />
      }
    }
    @if (block().title) {
      <h2 class="display">{{ block().title }}</h2>
    }
    @if (richBody(); as html) {
      <div class="block-copy" [appCmsEditorialContent]="html"></div>
    } @else if (textBody(); as text) {
      <p class="block-copy plain">{{ text }}</p>
    }
    @if (cta(); as url) {
      <a class="btn ghost cms-cta" [href]="url" rel="noopener noreferrer">{{ block().cta_label }}<app-icon name="arrow-right" /></a>
    }
    @if (products().length) {
      <ul class="products">
        @for (product of products(); track product.id) {
          <li>
            <a [routerLink]="product.route">
              @if (product.image; as image) {
                <img appImage [appImagePlaceholder]="true" [src]="image" alt="" />
              }
              {{ product.title }}
            </a>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host {
      display: block;
      min-inline-size: 0;
      color: var(--text);
    }
    img {
      display: block;
      inline-size: 100%;
      max-inline-size: 100%;
      aspect-ratio: 16 / 9;
      object-fit: contain;
      border-radius: var(--radius-md);
      background: var(--sunken);
      margin-block-end: var(--cj-space-4);
    }
    .image-preview {
      display: block;
      inline-size: 100%;
      margin-block-end: var(--cj-space-4);
      padding: 0;
      border: 0;
      border-radius: var(--radius-md);
      background: none;
      cursor: zoom-in;
    }
    .image-preview img {
      margin: 0;
    }
    h2 {
      font-size: clamp(var(--cj-text-2xl), 3vw, var(--cj-text-3xl));
      color: var(--ink);
    }
    .block-copy {
      margin-block-start: var(--cj-space-3);
      font-size: var(--cj-text-base);
      line-height: var(--cj-leading-relaxed);
      overflow-wrap: anywhere;
    }
    .plain {
      white-space: pre-wrap;
    }
    :host ::ng-deep .block-copy img {
      max-inline-size: 100%;
      block-size: auto;
    }
    :host ::ng-deep .block-copy table {
      max-inline-size: 100%;
    }
    :host ::ng-deep .block-copy a {
      color: var(--accent-text);
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .cms-cta {
      min-block-size: var(--cj-size-touch);
      margin-block-start: var(--cj-space-4);
    }
    .products {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr));
      gap: var(--cj-space-3);
      list-style: none;
      margin: var(--cj-space-4) 0 0;
      padding: 0;
    }
    .products a {
      display: flex;
      flex-direction: column;
      gap: var(--cj-space-2);
      min-block-size: var(--cj-size-touch);
      font-size: var(--cj-text-sm);
      color: var(--ink);
    }
    .products a:hover {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .products img {
      inline-size: 100%;
      aspect-ratio: 1;
      object-fit: cover;
      margin: 0;
    }
  `,
})
export class CmsBlockComponent {
  private readonly origin = inject(DOCUMENT).location.origin;
  private readonly router = inject(Router);
  private readonly language = inject(I18nService).language;
  protected readonly lightbox = inject(LightboxService);

  readonly block = input.required<ContentBlock>();
  readonly leading = input(false);
  readonly previewMedia = input(true);
  readonly format = computed(() => {
    const block = this.block();
    return block.format ?? (
      block.type === 1 ? 'html' : block.type === 3 ? 'markdown' :
      block.type === 4 ? 'image_cta' : block.type === 5 ? 'product_list' : 'text'
    );
  });
  readonly imageUrl = computed(() => cmsHttpUrl(this.block().image_url, this.origin)?.href);
  readonly cta = computed(() => this.format() === 'image_cta' && this.block().cta_label
    ? cmsHttpUrl(this.block().link_url, this.origin)?.href
    : null);

  readonly products = computed(() => {
    if (this.format() !== 'product_list') {
      return [];
    }
    return (this.block().products ?? []).slice(0, 12).flatMap((product) => {
      const url = storefrontPath(product.href, this.origin);
      if (!url || !/^\/product\/[^/]+\/?$/u.test(url.pathname)) {
        return [];
      }
      if (this.language() === 'ar') {
        url.searchParams.set('lang', 'ar');
      }
      return [{
        id: product.id,
        title: product.title,
        route: this.router.parseUrl(url.pathname + url.search),
        image: cmsHttpUrl(product.image_url, this.origin)?.href,
      }];
    });
  });

  readonly richBody = computed(() => {
    const format = this.format();
    return format === 'html' || format === 'markdown' ? this.block().rendered_html : null;
  });
  readonly textBody = computed(() => this.block().body ?? (this.block().title ? null : this.block().content));
}
