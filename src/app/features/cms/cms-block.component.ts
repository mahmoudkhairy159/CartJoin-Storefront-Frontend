import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { I18nService } from '@core/i18n/i18n.service';

import { ContentBlock } from '@domain/models/storefront.model';
import { cmsHttpUrl, storefrontPath } from './cms-paths';

@Component({
  selector: 'app-cms-block',
  imports: [RouterLink],
  host: {
    '[attr.lang]': 'block().content_locale',
    '[attr.dir]': "block().content_locale === 'ar' ? 'rtl' : block().content_locale === 'en' ? 'ltr' : null",
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (imageUrl(); as image) {
      <img [src]="image" [alt]="block().image_alt ?? ''" loading="lazy" decoding="async" />
    }
    @if (block().title) {
      <h2 class="display">{{ block().title }}</h2>
    }
    @if (richBody(); as html) {
      <div class="block-copy" [innerHTML]="html"></div>
    } @else if (textBody(); as text) {
      <p class="block-copy plain">{{ text }}</p>
    }
    @if (cta(); as url) {
      <a class="cms-cta" [href]="url" rel="noopener noreferrer">{{ block().cta_label }}</a>
    }
    @if (products().length) {
      <ul class="products">
        @for (product of products(); track product.id) {
          <li>
            <a [routerLink]="product.route">
              @if (product.image; as image) {
                <img [src]="image" alt="" loading="lazy" decoding="async" />
              }
              {{ product.title }}
            </a>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host { display: block; min-inline-size: 0; }
    img { max-inline-size: 100%; block-size: auto; border-radius: var(--radius-md); }
    h2 { font-size: clamp(24px, 3vw, 38px); }
    .block-copy { overflow-wrap: anywhere; }
    .plain { white-space: pre-wrap; }
    :host ::ng-deep .block-copy img { max-inline-size: 100%; block-size: auto; }
    :host ::ng-deep .block-copy table { max-inline-size: 100%; }
    .cms-cta { display: inline-block; margin-block-start: 10px; text-decoration: underline; }
    .products {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 135px), 1fr));
      gap: 12px;
      list-style: none;
      padding: 0;
    }
    .products img { display: block; inline-size: 100%; aspect-ratio: 1; object-fit: cover; }
  `,
})
export class CmsBlockComponent {
  private readonly origin = inject(DOCUMENT).location.origin;
  private readonly router = inject(Router);
  private readonly language = inject(I18nService).language;

  readonly block = input.required<ContentBlock>();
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
