import { AppImageComponent, type ImageSource } from '@cartjoin/dashboard-core/image';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';

import { IconComponent } from '@shared/icons';

/**
 * Product (or other catalogue) media as a real `<img>`, with an optional
 * second-image crossfade on hover. When there is no URL, or the image fails
 * to load, the slot keeps its size and shows the neutral `.media-fallback`.
 */
@Component({
  selector: 'app-photo',
  imports: [AppImageComponent, IconComponent],
  template: `
    <div class="photo" [class.contain]="fit() === 'contain'" [style.aspect-ratio]="ratio()">
      @if (showImage()) {
        <img appImage [appImagePriority]="eager()"
          [src]="src()"
          [appImageSources]="sources()"
          [appImageSizes]="sizes()"
          [alt]="alt()"
          (appImageFailed)="failed.set(true)"
        />
        @if (hoverSrc() && !hoverFailed()) {
          <img appImage
            class="alt"
            [src]="hoverSrc()"
            [appImageSources]="hoverSources()"
            [appImageSizes]="sizes()"
            alt=""
            aria-hidden="true"
            (appImageFailed)="hoverFailed.set(true)"
          />
        }
      } @else {
        <span class="media-fallback" [attr.role]="alt() ? 'img' : null" [attr.aria-label]="alt() || null">
          <app-icon name="image" />
        </span>
      }
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      display: block;
      position: relative;
      border-radius: inherit;
    }
    .photo {
      position: relative;
      width: 100%;
      border-radius: inherit;
      overflow: hidden;
      background: var(--sunken);
    }
    img,
    .media-fallback {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    img {
      object-fit: cover;
      transition:
        transform var(--dur-slow) var(--ease),
        opacity var(--dur-base) var(--ease);
    }
    .contain img {
      object-fit: contain;
      padding: 12%;
    }
    .alt {
      opacity: 0;
    }
    :host-context(.pcard:hover) .alt,
    :host-context(.pcard:focus-within) .alt {
      opacity: 1;
    }
    @media (hover: hover) and (prefers-reduced-motion: no-preference) {
      :host-context(.pcard:hover) img {
        transform: scale(1.03);
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PhotoComponent {
  readonly src = input<string | null | undefined>(null);
  readonly sources = input<readonly ImageSource[] | undefined>();
  readonly sizes = input('100vw');
  /** Accessible name; leave empty when an adjacent caption already names the item. */
  readonly alt = input('');
  /** CSS `aspect-ratio` value. */
  readonly ratio = input('3/4');
  readonly hoverSrc = input<string | null | undefined>(null);
  readonly hoverSources = input<readonly ImageSource[] | undefined>();
  /** `contain` for logos (brands, vendors) so transparent marks are not cropped. */
  readonly fit = input<'cover' | 'contain'>('cover');
  /** Above-the-fold media (PDP main image): load eagerly with high priority. */
  readonly eager = input(false);
  /** @deprecated No longer used (gradient fallback removed); kept so existing bindings compile. */
  readonly seed = input(0);

  readonly failed = linkedSignal({ source: () => [this.src(), this.sources()], computation: () => false });
  readonly hoverFailed = linkedSignal({ source: () => [this.hoverSrc(), this.hoverSources()], computation: () => false });
  readonly showImage = computed(() => !!this.src() && !this.failed());
}
