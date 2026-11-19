import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Banner } from '@domain/models/storefront.model';

@Component({
  selector: 'app-storefront-banner',
  imports: [NgTemplateOutlet, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #content>
      @if (image(); as url) {
        <picture>
          @if (mobileImage(); as mobileUrl) {
            <source media="(max-width: 760px)" [srcset]="mobileUrl" />
          }
          <img
            [src]="url"
            [alt]="imageAlt()"
            [attr.loading]="primary() ? 'eager' : 'lazy'"
            [attr.fetchpriority]="primary() ? 'high' : null"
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
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      background: var(--paper-2);
      color: var(--ink);
      text-decoration: none;
    }

    a.banner:hover .banner-action {
      text-decoration: underline;
      text-underline-offset: 0.2em;
    }

    a.banner:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 3px;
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
      gap: 0.5rem;
      padding: clamp(1rem, 2vw, 2rem);
      overflow-wrap: anywhere;
    }

    .banner-primary.banner-text-only .banner-copy {
      padding-block: clamp(2rem, 6vw, 6rem);
    }

    h1,
    h2,
    p {
      margin: 0;
    }

    h1 {
      font-size: clamp(2rem, 5vw, 4.5rem);
    }

    h2 {
      font-size: clamp(1.4rem, 2.5vw, 2rem);
    }

    p {
      color: var(--ink-2);
    }

    .banner-subtitle {
      font-weight: 600;
    }

    .banner-action {
      margin-block-start: 0.25rem;
      color: var(--accent);
      font-weight: 600;
    }

    @media (max-width: 760px) {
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
  readonly destination = computed(() =>
    storefrontBannerUrl(this.banner().link_url ?? this.banner().url),
  );
  readonly opensNewTab = computed(() => this.banner().link_target === '_blank');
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
