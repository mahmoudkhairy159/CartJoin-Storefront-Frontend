import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { gradientFor } from '@core/placeholders';

/** Product photography with an optional second-image crossfade. */
@Component({
  selector: 'app-photo',
  template: `
    <div class="photo" [style.aspect-ratio]="ratio()">
      @if (src(); as url) {
        <img [src]="url" [alt]="alt()" loading="lazy" />
      }
      @if (hoverSrc(); as url) {
        <img class="alt" [src]="url" alt="" aria-hidden="true" loading="lazy" />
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
      background: var(--paper-2);
    }
    img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .alt {
      opacity: 0;
      transition: opacity 160ms var(--ease);
    }
    :host(:hover) .alt,
    :host-context(.card:hover) .alt,
    :host-context(.card:focus-within) .alt {
      opacity: 1;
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
