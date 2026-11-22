import { AppImageComponent, type ImageSource } from '@cartjoin/dashboard-core/image';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { IconComponent } from '@shared/icons';
import { LightboxService } from '../lightbox/lightbox.service';

/**
 * Product (or other catalogue) media as a real `<img>`, with an optional
 * second-image crossfade on hover. When there is no URL, or the image fails
 * to load, the slot keeps its size and shows the neutral `.media-fallback`.
 */
@Component({
  selector: 'app-photo',
  imports: [AppImageComponent, IconComponent, TranslatePipe],
  template: `
    <div class="photo" [class.contain]="fit() === 'contain'" [style.aspect-ratio]="ratio()">
      @if (showImage()) {
        <img appImage [appImagePriority]="eager()"
          [src]="src()"
          [appImageSources]="sources()"
          [appImageSizes]="sizes()"
          [alt]="alt()"
          [class.arrived]="arrived()"
          (load)="arrived.set(true)"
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
        @if (preview()) {
          <button
            class="preview"
            [class.corner]="preview() === 'corner'"
            type="button"
            aria-haspopup="dialog"
            [attr.aria-label]="('designCatalog.enlargeImage' | translate) + (alt() ? ' · ' + alt() : '')"
            [title]="'designCatalog.enlargeImage' | translate"
            (click)="openPreview($event)"
          >
            <app-icon name="search" />
          </button>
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
    /* The photograph fades in once it has loaded. A missed load event only
       skips the fade; the image itself is never held hidden. */
    img.arrived {
      animation: photo-arrive var(--dur-slow) var(--ease);
    }
    @keyframes photo-arrive {
      from {
        opacity: 0;
      }
    }
    .contain img {
      object-fit: contain;
      padding: 12%;
    }
    .alt {
      opacity: 0;
    }
    .preview {
      position: absolute;
      inset: 0;
      display: grid;
      align-items: end;
      justify-items: end;
      padding: var(--cj-space-1);
      background: transparent;
      border: 0;
      cursor: zoom-in;
    }
    .preview:focus-visible {
      outline-offset: -2px;
    }
    .preview.corner {
      inset: auto;
      inset-inline-end: var(--cj-space-2);
      inset-block-end: var(--photo-preview-bottom, var(--cj-space-2));
      z-index: 1;
      padding: 0;
      min-inline-size: var(--cj-size-touch);
      min-block-size: var(--cj-size-touch);
      place-items: center;
    }
    .preview app-icon {
      display: grid;
      place-items: center;
      inline-size: var(--cj-space-6);
      block-size: var(--cj-space-6);
      border-radius: var(--radius-full);
      background: var(--elevated);
      color: var(--ink);
      border: 1px solid var(--border);
      font-size: var(--cj-text-sm);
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
  private readonly lightbox = inject(LightboxService);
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
  readonly preview = input<boolean | 'corner'>(false);
  /** @deprecated No longer used (gradient fallback removed); kept so existing bindings compile. */
  readonly seed = input(0);

  readonly failed = linkedSignal({ source: () => [this.src(), this.sources()], computation: () => false });
  readonly hoverFailed = linkedSignal({ source: () => [this.hoverSrc(), this.hoverSources()], computation: () => false });
  readonly arrived = linkedSignal({ source: () => [this.src(), this.sources()], computation: () => false });
  readonly showImage = computed(() => !!this.src() && !this.failed());

  protected openPreview(event: MouseEvent): void {
    event.stopPropagation();
    const url = this.src();
    if (url) {
      this.lightbox.open(url, this.alt(), this.sources());
    }
  }
}
