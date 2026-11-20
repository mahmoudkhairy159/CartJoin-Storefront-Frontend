import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { ScrollService } from '@shared/effects/scroll.service';

/** `<app-scroll-progress>` — the 2px accent hairline along the top edge showing read progress. */
@Component({
  selector: 'app-scroll-progress',
  template: `<div
    class="progress"
    aria-hidden="true"
    [style.transform]="'scaleX(' + scroll.progress() + ')'"
  ></div>`,
  styles: `
    .progress {
      position: fixed;
      inset-block-start: 0;
      inset-inline-start: 0;
      height: 2px;
      background: var(--accent);
      inset-inline-end: 0;
      transform: scaleX(0);
      transform-origin: left center;
      z-index: 60;
      pointer-events: none;
    }
    :host-context(html[dir='rtl']) .progress {
      transform-origin: right center;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScrollProgressComponent {
  readonly scroll = inject(ScrollService);
}
