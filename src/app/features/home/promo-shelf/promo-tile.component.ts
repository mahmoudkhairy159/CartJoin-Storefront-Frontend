import { AppImageComponent, imageSrcset } from '@cartjoin/dashboard-core/image';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { I18nService } from '@core/i18n/i18n.service';
import { Banner } from '@domain/models/storefront.model';
import { storefrontBannerUrl } from '@shared/components';
import { IconComponent } from '@shared/icons';
import { promoTiming, promoWhen } from './promo-timing';

/**
 * One campaign on the home promotion shelf. Every tile has the same anatomy:
 * optional artwork, a quiet schedule line from the real dates, the copy and
 * one text action. The whole tile is a single link to the banner URL.
 */
@Component({
  selector: 'app-promo-tile',
  imports: [AppImageComponent, NgTemplateOutlet, TranslatePipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.lead]': `kind() === 'lead'`,
    '[class.band]': `kind() === 'band'`,
    '[class.window]': `kind() === 'window'`,
    '[class.supporting]': 'compact()',
    '[class.has-media]': '!!image()',
    '[attr.hidden]': 'hasContent() ? null : ""',
    '[attr.data-kind]': 'kind()',
  },
  template: `
    <ng-template #titleMarkup>
      @if (title(); as heading) {
        @if (headingLevel() === 1) {
          <h1 class="display title" [id]="titleId()" dir="auto">{{ heading }}</h1>
        } @else {
          <h2 class="display title" [id]="titleId()" dir="auto">{{ heading }}</h2>
        }
      }
    </ng-template>

    <ng-template #action>
      @if (destination()) {
        <span class="cta" [id]="actionId()">
          <span class="label">{{
            (hasWindowCaption() ? 'home.shopTheDrop' : 'common.viewPromotion') | translate
          }}</span>
          <app-icon [name]="hasWindowCaption() ? 'arrow-up-right' : 'arrow-right'" />
        </span>
      }
    </ng-template>

    <ng-template #content>
      @if (image(); as url) {
        <div class="media"><picture class="frame">
          @if (mobileImage(); as mobileUrl) {
            <source media="(max-width: 767.98px)" [attr.srcset]="mobileSrcset() ?? mobileUrl"
              [attr.sizes]="mobileSrcset() ? mobileSize() : null" />
          }
          <img appImage [appImagePriority]="priority()" [appImagePlaceholder]="true"
            [src]="url"
            [appImageSources]="imageSources()"
            [appImageSizes]="imageSizes()"
            [alt]="imageAlt()"
            (appImageFailed)="retryOriginal($event)"
          />
        </picture></div>
      }
      @if (hasWindowCaption()) {
        <div class="window-caption">
          <div class="caption-copy">
            <ng-container [ngTemplateOutlet]="titleMarkup" />
            @if (summary(); as caption) {
              <p class="subtitle" dir="auto">{{ caption }}</p>
            }
          </div>
          <ng-container [ngTemplateOutlet]="action" />
        </div>
      } @else {
        <div class="body">
          <div class="head">
            @if (timing(); as t) {
              <p class="timing" [id]="timingId()">
                <span class="dot" aria-hidden="true"></span>
                <time [attr.datetime]="isoAt()">{{
                  (t.kind === 'starts' ? 'promoShelf.starts' : 'promoShelf.ends') | translate: { when: when() }
                }}</time>
              </p>
            }
            <ng-container [ngTemplateOutlet]="titleMarkup" />
          </div>
          <div class="copy">
            @if (banner().subtitle?.trim(); as subtitle) {
              <p class="subtitle" dir="auto">{{ subtitle }}</p>
            }
            @if ((!compact() || !banner().subtitle?.trim()) && banner().description?.trim(); as description) {
              <p class="description" dir="auto">{{ description }}</p>
            }
            <ng-container [ngTemplateOutlet]="action" />
          </div>
        </div>
      }
    </ng-template>

    @if (destination(); as url) {
      <a
        class="tile"
        [href]="url"
        [attr.target]="opensNewTab() ? '_blank' : null"
        [attr.rel]="opensNewTab() ? 'noopener noreferrer' : null"
        [attr.aria-labelledby]="labelledBy()"
        [attr.aria-description]="(hasWindowCaption() || compact()) && banner().subtitle?.trim() ? banner().description?.trim() || null : null"
      >
        <ng-container [ngTemplateOutlet]="content" />
      </a>
    } @else {
      <div class="tile">
        <ng-container [ngTemplateOutlet]="content" />
      </div>
    }
  `,
  styleUrl: './promo-tile.component.scss',
})
export class PromoTileComponent {
  private readonly i18n = inject(I18nService);

  readonly banner = input.required<Banner>();
  /**
   * `window`: campaign alongside the store statement. `band`: the only promotion.
   * `lead`: first of three or more, larger headline and artwork. `tile`: other slots.
   */
  readonly kind = input<'band' | 'lead' | 'tile' | 'window'>('tile');
  readonly compact = input(false);
  readonly mobileSize = computed(() => this.kind() === 'window' ? '94vw' : '85vw');
  readonly imageSizes = computed(() =>
    `(max-width: 767.98px) ${this.mobileSize()}, ${this.kind() === 'tile' ? '33vw' : '50vw'}`,
  );
  /** 1 when this tile's title is the page heading (hero campaign leading the home page). */
  readonly headingLevel = input<1 | 2>(2);
  /** Only the first tile's artwork loads eagerly. */
  readonly priority = input(false);
  /** Current time on the server clock (ms), for the schedule line. */
  readonly now = input.required<number>();

  readonly title = computed(() => this.banner().title?.trim() || '');
  readonly imageAlt = computed(() => this.banner().alt_text?.trim() || this.title());
  readonly desktopImage = computed(() => storefrontBannerUrl(this.banner().image_url));
  readonly mobileImage = computed(() => storefrontBannerUrl(this.banner().mobile_image_url));
  private readonly originalOnly = linkedSignal({ source: this.banner, computation: () => false });
  private readonly artworkUnavailable = linkedSignal({ source: this.banner, computation: () => false });
  readonly image = computed(() => this.artworkUnavailable() ? null : this.desktopImage() ?? this.mobileImage());
  readonly hasWindowCaption = computed(() => this.kind() === 'window' && !!this.image());
  readonly summary = computed(() => this.banner().subtitle?.trim() || this.banner().description?.trim());
  readonly imageSources = computed(() => this.originalOnly() ? undefined : (this.desktopImage()
    ? this.banner().image_variants
    : this.banner().mobile_image_variants));
  readonly mobileSrcset = computed(() => this.originalOnly()
    ? null
    : imageSrcset(this.banner().mobile_image_variants));
  readonly destination = computed(() =>
    storefrontBannerUrl(this.banner().link_url ?? this.banner().url),
  );
  readonly hasContent = computed(() => !!(
    this.image() || this.title() || this.banner().subtitle?.trim() ||
    this.banner().description?.trim() || this.destination()
  ));
  readonly opensNewTab = computed(() => this.banner().link_target === '_blank');

  readonly timing = computed(() => promoTiming(this.banner(), this.now()));
  readonly when = computed(() => {
    const timing = this.timing();
    return timing ? promoWhen(timing, this.i18n.language(), this.now()) : '';
  });
  readonly isoAt = computed(() => {
    const timing = this.timing();
    return timing ? new Date(timing.at).toISOString() : null;
  });

  readonly titleId = computed(() => `promo-${this.banner().id}-title`);
  readonly timingId = computed(() => `promo-${this.banner().id}-timing`);
  readonly actionId = computed(() => `promo-${this.banner().id}-action`);
  readonly labelledBy = computed(() => {
    const ids = [
      this.title() ? this.titleId() : null,
      this.timing() && !this.hasWindowCaption() ? this.timingId() : null,
      this.hasWindowCaption() && this.destination() ? this.actionId() : null,
    ].filter(Boolean);
    return ids.length ? ids.join(' ') : null;
  });

  retryOriginal(event: Event): void {
    const image = event.target as HTMLImageElement | null;
    const source = image?.currentSrc;
    if (!this.originalOnly() && source && (this.banner().image_variants?.some(({ url }) => url === source)
      || this.banner().mobile_image_variants?.some(({ url }) => url === source))) {
      this.originalOnly.set(true);
    } else {
      this.artworkUnavailable.set(true);
    }
  }
}
