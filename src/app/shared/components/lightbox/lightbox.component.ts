import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { LucideAngularModule, X } from 'lucide-angular';

import { provideLucideIcons } from '@shared/icons';
import { LightboxService } from './lightbox.service';

/** `<app-lightbox>` — rendered by the layout; click outside or Escape closes. */
@Component({
  selector: 'app-lightbox',
  imports: [TranslatePipe, LucideAngularModule],
  providers: [provideLucideIcons({ X })],
  host: { '(document:keydown.escape)': 'lightbox.close()' },
  template: `
    @if (lightbox.url(); as url) {
      <div class="lightbox" role="dialog" aria-modal="true" (click)="lightbox.close()">
        <button type="button" class="x" (click)="lightbox.close()" [attr.aria-label]="'common.close' | translate">
          <lucide-icon name="x" />
        </button>
        <img class="img" [src]="url" alt="" (click)="$event.stopPropagation()" />
      </div>
    }
  `,
  styles: `
    .lightbox {
      position: fixed;
      inset: 0;
      z-index: 210;
      background: color-mix(in srgb, var(--paper) 92%, transparent);
      display: grid;
      place-items: center;
      padding: 24px;
      animation: kin 0.4s var(--ease);
    }

    .img {
      max-width: min(90vw, 1200px);
      max-height: 86vh;
      width: auto;
      height: auto;
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-2);
      background: var(--paper-2);
    }

    .x {
      position: absolute;
      top: 24px;
      inset-inline-end: 24px;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      background: var(--ink);
      color: var(--paper);
    }

    @keyframes kin {
      from {
        opacity: 0;
        transform: translateY(-14px) scale(0.98);
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LightboxComponent {
  readonly lightbox = inject(LightboxService);
}
