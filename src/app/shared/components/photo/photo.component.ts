import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { gradientFor } from '@core/placeholders';

/**
 * `<app-photo>` — the photo slot used by cards, rails, thumbnails and the
 * peek preview. Paints `src` over a gradient fallback (`--img` / `--c`) so a
 * tile is never flat before the image lands, sits muted (`saturate(.45)`) at
 * rest and blooms to full colour over 1.4s on hover (the Luxury reveal), and
 * carries an inset hairline frame. `hoverSrc` crossfades a second image in.
 */
@Component({
  selector: 'app-photo',
  template: `
    <div
      class="photo"
      [class.has-img]="!!src()"
      [style.--img]="imgVar()"
      [style.--img2]="hoverVar()"
      [style.--c]="gradientValue()"
      [style.aspect-ratio]="ratio()"
      [attr.role]="alt() ? 'img' : null"
      [attr.aria-label]="alt() || null"
      [attr.aria-hidden]="alt() ? null : true"
    >
      @if (hoverVar()) {
        <div class="alt" aria-hidden="true"></div>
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
      isolation: isolate;
      background-color: var(--paper-2);
      background-image: var(--img, none), var(--c, none);
      background-size: cover;
      background-position: center;
      filter: saturate(0.45) contrast(1.04);
      transition:
        filter 1.4s var(--ease),
        transform 1.4s var(--ease);

      &::after {
        content: '';
        position: absolute;
        inset: 0;
        border-radius: inherit;
        box-shadow: inset 0 0 0 1px var(--line);
        pointer-events: none;
        z-index: 2;
      }
    }

    .alt {
      position: absolute;
      inset: 0;
      opacity: 0;
      transition: opacity 0.9s var(--ease);
      background-image: var(--img2);
      background-size: cover;
      background-position: center;
    }

    :host(:hover) .photo,
    :host-context(.card:hover) .photo,
    :host-context(a.media:hover) .photo {
      filter: saturate(1) contrast(1);

      .alt {
        opacity: 1;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .photo {
        filter: none;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PhotoComponent {
  readonly src = input<string | null | undefined>(null);
  /** CSS gradient fallback; defaults to `gradientFor(seed)`. */
  readonly gradient = input<string | undefined>(undefined);
  readonly seed = input(0);
  readonly alt = input('');
  /** CSS `aspect-ratio` value. */
  readonly ratio = input('3/4');
  readonly hoverSrc = input<string | null | undefined>(null);

  readonly gradientValue = computed(() => this.gradient() ?? gradientFor(this.seed()));
  readonly imgVar = computed(() => toUrl(this.src()));
  readonly hoverVar = computed(() => toUrl(this.hoverSrc()));
}

function toUrl(value: string | null | undefined): string | null {
  return value ? `url("${value.replace(/["\\]/g, encodeURIComponent)}")` : null;
}
