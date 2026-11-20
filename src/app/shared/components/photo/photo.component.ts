import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';

import { IconComponent } from '@shared/icons';

/**
 * Product (or other catalogue) media as a real `<img>`, with an optional
 * second-image crossfade on hover. When there is no URL, or the image fails
 * to load, the slot keeps its size and shows the neutral `.media-fallback`.
 */
@Component({
  selector: 'app-photo',
  imports: [IconComponent],
  template: `
    <div class="photo" [class.contain]="fit() === 'contain'" [style.aspect-ratio]="ratio()">
      @if (showImage()) {
        <img
          [src]="src()"
          [alt]="alt()"
          [attr.loading]="eager() ? 'eager' : 'lazy'"
          [attr.fetchpriority]="eager() ? 'high' : null"
          decoding="async"
          (error)="failed.set(true)"
        />
        @if (hoverSrc() && !hoverFailed()) {
          <img
            class="alt"
            [src]="hoverSrc()"
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            (error)="hoverFailed.set(true)"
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
  /** Accessible name; leave empty when an adjacent caption already names the item. */
  readonly alt = input('');
  /** CSS `aspect-ratio` value. */
  readonly ratio = input('3/4');
  readonly hoverSrc = input<string | null | undefined>(null);
  /** `contain` for logos (brands, vendors) so transparent marks are not cropped. */
  readonly fit = input<'cover' | 'contain'>('cover');
  /** Above-the-fold media (PDP main image): load eagerly with high priority. */
  readonly eager = input(false);
  /** @deprecated No longer used (gradient fallback removed); kept so existing bindings compile. */
  readonly seed = input(0);

  /** Reset whenever the URL changes, so a new URL gets a fresh chance to load. */
  readonly failed = linkedSignal({ source: this.src, computation: () => false });
  readonly hoverFailed = linkedSignal({ source: this.hoverSrc, computation: () => false });
  readonly showImage = computed(() => !!this.src() && !this.failed());
}
