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
    '[class.has-media]': '!!image()',
    '[attr.data-kind]': 'kind()',
  },
  template: `
    <ng-template #content>
      @if (image(); as url) {
        <div class="media"><picture class="frame">
          @if (mobileImage(); as mobileUrl) {
            <source media="(max-width: 767.98px)" [attr.srcset]="mobileSrcset() ?? mobileUrl"
              [attr.sizes]="mobileSrcset() ? '85vw' : null" />
          }
          <img appImage [appImagePriority]="priority()" [appImagePlaceholder]="true"
            [src]="url"
            [appImageSources]="imageSources()"
            [appImageSizes]="lead() ? '(max-width: 767.98px) 85vw, 50vw' : '(max-width: 767.98px) 85vw, 33vw'"
            [alt]="imageAlt()"
            (appImageFailed)="retryOriginal($event)"
          />
        </picture></div>
      }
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
          @if (title(); as heading) {
            @if (headingLevel() === 1) {
              <h1 class="display title" [id]="titleId()">{{ heading }}</h1>
            } @else {
              <h2 class="display title" [id]="titleId()">{{ heading }}</h2>
            }
          }
        </div>
        <div class="copy">
          @if (banner().subtitle; as subtitle) {
            <p class="subtitle">{{ subtitle }}</p>
          }
          @if (banner().description; as description) {
            <p class="description">{{ description }}</p>
          }
          @if (destination()) {
            <span class="cta">
              <span class="label">{{ 'common.viewPromotion' | translate }}</span>
              <app-icon name="arrow-right" />
            </span>
          }
        </div>
      </div>
    </ng-template>

    @if (destination(); as url) {
      <a
        class="tile"
        [href]="url"
        [attr.target]="opensNewTab() ? '_blank' : null"
        [attr.rel]="opensNewTab() ? 'noopener noreferrer' : null"
        [attr.aria-labelledby]="labelledBy()"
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
   * `band`: the only promotion, one horizontal band. `lead`: the first of three
   * or more, larger headline and taller artwork. `tile`: everything else.
   */
  readonly kind = input<'band' | 'lead' | 'tile'>('tile');
  readonly lead = computed(() => this.kind() !== 'tile');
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
  /** Accessible name = the title, then the schedule line when there is one. */
  readonly labelledBy = computed(() => {
    const ids = [
      this.title() ? this.titleId() : null,
      this.timing() ? this.timingId() : null,
    ].filter(Boolean);
    return ids.length ? ids.join(' ') : null;
  });

  retryOriginal(event: Event): void {
    const image = event.target as HTMLImageElement | null;
    const source = image?.currentSrc;
    if (source && (this.banner().image_variants?.some(({ url }) => url === source)
      || this.banner().mobile_image_variants?.some(({ url }) => url === source))) {
      this.originalOnly.set(true);
    }
  }
}
