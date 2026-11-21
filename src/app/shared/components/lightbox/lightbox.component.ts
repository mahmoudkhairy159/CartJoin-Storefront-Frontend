import { AppImageComponent } from '@cartjoin/dashboard-core/image';
import { ChangeDetectionStrategy, Component, inject, linkedSignal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { FocusTrapDirective } from '@shared/effects';
import { IconComponent } from '@shared/icons';
import { LightboxService } from './lightbox.service';

/**
 * `<app-lightbox>` — rendered by the layout. Focus moves into the dialog, Tab stays
 * inside, Escape or a click outside the image closes, and focus returns to the trigger.
 */
@Component({
  selector: 'app-lightbox',
  imports: [AppImageComponent, TranslatePipe, IconComponent, FocusTrapDirective],
  host: { '(document:keydown.escape)': 'lightbox.isOpen() && lightbox.close()' },
  template: `
    @if (lightbox.url(); as url) {
      <div
        class="lightbox"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="lightbox.alt() || ('designCatalog.imageViewer' | translate)"
        appFocusTrap
        (click)="lightbox.close()"
      >
        <button
          type="button"
          class="x"
          (click)="lightbox.close()"
          [attr.aria-label]="'common.close' | translate"
        >
          <app-icon name="x" />
        </button>
        @if (failed()) {
          <p class="image-error" role="status">{{ 'designCatalog.imageUnavailable' | translate }}</p>
        } @else {
          <img appImage [appImagePriority]="true" [appImagePlaceholder]="true" class="img"
            [src]="url" [appImageSources]="lightbox.sources()" appImageSizes="min(90vw, 1200px)"
            [alt]="lightbox.alt()" (click)="$event.stopPropagation()" (appImageFailed)="failed.set(true)" />
        }
      </div>
    }
  `,
  styles: `
    .lightbox {
      position: fixed;
      inset: 0;
      z-index: 210;
      background: color-mix(in oklab, var(--paper) 94%, transparent);
      display: grid;
      place-items: center;
      padding: 24px;
      animation: lb-in var(--dur-slow) var(--ease);
    }

    .img {
      inline-size: min(90vw, 1200px);
      block-size: min(calc(100dvh - 9rem), 800px);
      object-fit: contain;
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-3);
      background: var(--sunken);
    }

    .image-error {
      color: var(--ink);
      text-align: center;
    }

    .x {
      position: absolute;
      inset-block-start: 24px;
      inset-inline-end: 24px;
      width: 44px;
      height: 44px;
      border-radius: var(--radius-full);
      display: grid;
      place-items: center;
      background: var(--elevated);
      color: var(--ink);
      border: 1px solid var(--border);
      font-size: var(--cj-text-xl);
      transition: transform var(--dur-fast) var(--ease);

      &:active {
        transform: scale(0.98);
      }
    }

    @keyframes lb-in {
      from {
        opacity: 0;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .lightbox {
        animation: none;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LightboxComponent {
  readonly lightbox = inject(LightboxService);
  readonly failed = linkedSignal({ source: this.lightbox.url, computation: () => false });
}
