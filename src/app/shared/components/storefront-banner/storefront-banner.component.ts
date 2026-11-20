import { AppImageComponent, imageSrcset } from '@cartjoin/dashboard-core/image';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Banner } from '@domain/models/storefront.model';

@Component({
  selector: 'app-storefront-banner',
  imports: [AppImageComponent, NgTemplateOutlet, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #content>
      @if (image(); as url) {
        <picture>
          @if (mobileImage(); as mobileUrl) {
            <source media="(max-width: 767.98px)" [attr.srcset]="mobileSrcset() ?? mobileUrl"
              [attr.sizes]="mobileSrcset() ? '100vw' : null" />
          }
          <img appImage [appImagePriority]="primary()" [appImagePlaceholder]="true"
            [src]="url"
            [appImageSources]="imageSources()"
            appImageSizes="(max-width: 1000px) 100vw, 1280px"
            [alt]="imageAlt()"
            (appImageFailed)="retryOriginal($event)"
          />
        </picture>
      }
      @if (title() || banner().subtitle || banner().description || destination()) {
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
            <p>{{ description }}</p>
          }
          @if (destination()) {
            <span class="banner-action">{{ 'common.viewPromotion' | translate }}</span>
          }
        </div>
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
    :host {
      display: block;
      min-width: 0;
    }

    .banner {
      display: block;
      height: 100%;
      overflow: hidden;
      border: 1px solid var(--hairline);
      border-radius: var(--radius-md);
      background: var(--surface);
      color: var(--ink);
      text-decoration: none;
    }

    a.banner:hover .banner-action {
      text-decoration: underline;
      text-underline-offset: 0.2em;
    }

    a.banner:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }

    a.banner {
      transition: transform var(--dur-fast) var(--ease), box-shadow var(--dur-fast) var(--ease);
    }

    @media (hover: hover) and (prefers-reduced-motion: no-preference) {
      a.banner:hover {
        transform: translateY(-2px);
        box-shadow: var(--shadow-1);
      }
    }

    picture,
    img {
      display: block;
      inline-size: 100%;
    }

    img {
      aspect-ratio: 2 / 1;
      object-fit: contain;
    }

    .banner-primary img {
      aspect-ratio: 3 / 1;
    }

    .banner-copy {
      display: grid;
      gap: 8px;
      padding: clamp(16px, 2vw, 32px);
      overflow-wrap: anywhere;
    }

    .banner-primary.banner-text-only .banner-copy {
      padding-block: clamp(32px, 6vw, 96px);
    }

    h1,
    h2,
    p {
      margin: 0;
    }

    h1 {
      font-size: clamp(var(--cj-text-4xl), 5vw, var(--cj-text-6xl));
      text-wrap: balance;
    }

    h2 {
      font-size: clamp(var(--cj-text-2xl), 2.5vw, var(--cj-text-3xl));
      text-wrap: balance;
    }

    p {
      color: var(--text);
      text-wrap: pretty;
    }

    .banner-subtitle {
      font-weight: 600;
    }

    .banner-action {
      margin-block-start: 4px;
      color: var(--accent-text);
      font-weight: 600;
    }

    @media (max-width: 767.98px) {
      .banner-primary img {
        aspect-ratio: 4 / 3;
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
function storefrontBannerUrl(raw: string | null | undefined): string | null {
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
