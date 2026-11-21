import { AppImageComponent, imageSrcset } from '@cartjoin/dashboard-core/image';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Banner } from '@domain/models/storefront.model';
import { IconComponent } from '@shared/icons';

@Component({
  selector: 'app-storefront-banner',
  imports: [AppImageComponent, NgTemplateOutlet, TranslatePipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #content>
      @if (title() || banner().subtitle || banner().description || destination()) {
        <div class="banner-body">
          <div class="banner-copy">
            @if (title(); as heading) {
              @if (primary()) {
                <h1 class="display">{{ heading }}</h1>
              } @else {
                <h2 class="display">{{ heading }}</h2>
              }
            }
            @if (banner().subtitle; as subtitle) {
              <p class="banner-subtitle">{{ subtitle }}</p>
            }
            @if (banner().description; as description) {
              <p class="banner-description">{{ description }}</p>
            }
          </div>
          @if (destination()) {
            <span class="btn banner-cta" [class.ghost]="!primary()">
              {{ 'common.viewPromotion' | translate }}
              <app-icon name="arrow-right" />
            </span>
          }
        </div>
      }
      @if (image(); as url) {
        <picture class="banner-media">
          @if (mobileImage(); as mobileUrl) {
            <source media="(max-width: 767.98px)" [attr.srcset]="mobileSrcset() ?? mobileUrl"
              [attr.sizes]="mobileSrcset() ? '100vw' : null" />
          }
          <img appImage [appImagePriority]="primary()" [appImagePlaceholder]="true"
            [src]="url"
            [appImageSources]="imageSources()"
            appImageSizes="(max-width: 767.98px) 100vw, 640px"
            [alt]="imageAlt()"
            (appImageFailed)="retryOriginal($event)"
          />
        </picture>
      }
    </ng-template>

    @if (destination(); as url) {
      <a
        class="banner"
        [class.banner-primary]="primary()"
        [class.banner-text-only]="!image()"
        [href]="url"
        [attr.target]="opensNewTab() ? '_blank' : null"
        [attr.rel]="opensNewTab() ? 'noopener noreferrer' : null"
      >
        <ng-container [ngTemplateOutlet]="content" />
      </a>
    } @else {
      <div class="banner" [class.banner-primary]="primary()" [class.banner-text-only]="!image()">
        <ng-container [ngTemplateOutlet]="content" />
      </div>
    }
  `,
  styles: `
    /* Promotion card: hairline frame on the surface step. With artwork the
       copy sits on the inline-start and the tenant's own image fills the
       inline-end; without artwork the card stays compact (copy + action on
       one band), never an empty half. Layout follows the card's own width
       (container query), so it works full-bleed and in the promo grid. */
    :host {
      display: block;
      min-width: 0;
      container-type: inline-size;
    }

    .banner {
      --banner-pad: var(--cj-space-2);
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0;
      height: 100%;
      overflow: hidden;
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      background: var(--surface);
      color: var(--ink);
      text-decoration: none;
      transition: border-color var(--dur-fast) var(--ease);
    }

    a.banner:hover {
      border-color: var(--control);
    }

    a.banner:hover .banner-cta {
      background: var(--accent-hover);
      border-color: var(--accent-hover);
    }

    a.banner:hover .banner-cta.ghost {
      background: var(--surface);
      border-color: var(--control);
    }

    a.banner:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }

    .banner-body {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      justify-content: center;
      gap: var(--cj-space-6);
      padding: var(--cj-space-6);
      min-width: 0;
    }

    .banner-copy {
      display: grid;
      gap: var(--cj-space-3);
      max-inline-size: 60ch;
      overflow-wrap: anywhere;
    }

    h1,
    h2,
    p {
      margin: 0;
    }

    h1,
    h2 {
      color: var(--ink);
      line-height: var(--cj-leading-tight);
      text-wrap: balance;
    }

    h1 {
      font-size: clamp(var(--cj-text-4xl), 1.75rem + 2.4cqi, var(--cj-text-5xl));
    }

    h2 {
      font-size: clamp(var(--cj-text-2xl), 1.25rem + 2cqi, var(--cj-text-4xl));
    }

    .banner-subtitle {
      font-size: var(--cj-text-lg);
      line-height: var(--cj-leading-snug);
      color: var(--muted);
      text-wrap: pretty;
    }

    .banner-description {
      font-size: var(--cj-text-base);
      line-height: var(--cj-leading-relaxed);
      color: var(--text);
      text-wrap: pretty;
    }

    .banner-cta {
      min-height: var(--cj-size-touch);
      pointer-events: none;
    }

    .banner-primary .banner-cta {
      min-height: var(--cj-size-control-lg);
    }

    .banner-media {
      display: block;
      order: -1;
      padding: var(--banner-pad) var(--banner-pad) 0;
      min-width: 0;
    }

    img {
      display: block;
      inline-size: 100%;
      block-size: 100%;
      aspect-ratio: 16 / 9;
      object-fit: cover;
      /* nested radius: outer card radius minus the inset, never under 4px */
      border-radius: max(var(--radius-xs), calc(var(--radius-md) - var(--banner-pad)));
      background: var(--sunken);
    }

    /* Split: copy inline-start, artwork inline-end. */
    @container (min-width: 40rem) {
      .banner:not(.banner-text-only) {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        align-items: stretch;
      }
      .banner-media {
        order: 0;
        padding: var(--banner-pad);
        padding-inline-start: 0;
      }
      .banner-body {
        padding: var(--cj-space-8);
      }
      img {
        aspect-ratio: 4 / 3;
      }
      .banner-primary img {
        aspect-ratio: 3 / 2;
      }
    }

    /* Wide card without artwork: copy and action share one compact band. */
    @container (min-width: 48rem) {
      .banner-text-only .banner-body {
        flex-direction: row;
        align-items: flex-end;
        justify-content: space-between;
        gap: var(--cj-space-10);
        padding: var(--cj-space-8) var(--cj-space-10);
      }
      .banner-text-only .banner-cta {
        flex: none;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .banner {
        transition: none;
      }
    }
  `,
})
export class StorefrontBannerComponent {
  readonly banner = input.required<Banner>();
  readonly primary = input(false);

  readonly title = computed(() => this.banner().title?.trim() || '');
  readonly imageAlt = computed(() => this.banner().alt_text?.trim() || this.title());
  readonly desktopImage = computed(() => storefrontBannerUrl(this.banner().image_url));
  readonly mobileImage = computed(() => storefrontBannerUrl(this.banner().mobile_image_url));
  readonly image = computed(() => this.desktopImage() ?? this.mobileImage());
  private readonly originalOnly = linkedSignal({ source: this.banner, computation: () => false });
  readonly imageSources = computed(() => this.originalOnly() ? undefined : (this.desktopImage()
    ? this.banner().image_variants
    : this.banner().mobile_image_variants));
  readonly mobileSrcset = computed(() => this.originalOnly()
    ? null
    : imageSrcset(this.banner().mobile_image_variants));
  readonly destination = computed(() =>
    storefrontBannerUrl(this.banner().link_url ?? this.banner().url),
  );
  readonly opensNewTab = computed(() => this.banner().link_target === '_blank');

  retryOriginal(event: Event): void {
    const image = event.target as HTMLImageElement | null;
    const source = image?.currentSrc;
    if (source && (this.banner().image_variants?.some(({ url }) => url === source)
      || this.banner().mobile_image_variants?.some(({ url }) => url === source))) {
      this.originalOnly.set(true);
    }
  }
}

/** A banner may link within its store or to an ordinary HTTP(S) destination. */
export function storefrontBannerUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value || /[\u0000-\u001f\u007f\s\\]/.test(value)) {
    return null;
  }
  if (/^\/(?!\/)/.test(value)) {
    return value;
  }
  if (!/^https?:\/\//i.test(value) || !URL.canParse(value)) {
    return null;
  }

  const url = new URL(value);
  return url.username || url.password ? null : url.href;
}
