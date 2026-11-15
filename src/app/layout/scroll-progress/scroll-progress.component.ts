import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { ScrollService } from '@shared/effects/scroll.service';

/** `<app-scroll-progress>` — the 2px accent hairline along the top edge showing read progress. */
@Component({
  selector: 'app-scroll-progress',
  template: `<div
    class="progress"
    aria-hidden="true"
    [style.width.%]="scroll.progress() * 100"
  ></div>`,
  styles: `
    .progress {
      position: fixed;
      inset-block-start: 0;
      inset-inline-start: 0;
      height: 2px;
      background: var(--accent);
      width: 0;
      z-index: 60;
      transition:
        color 160ms var(--ease),
        background-color 160ms var(--ease),
        border-color 160ms var(--ease),
        opacity 160ms var(--ease);
      pointer-events: none;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScrollProgressComponent {
  readonly scroll = inject(ScrollService);
}
