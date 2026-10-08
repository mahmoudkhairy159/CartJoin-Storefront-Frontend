import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { BadgeTone } from '@domain/enums/order-status.enum';

/** `<app-status-badge [tone] [label]>` — the dotted `.badge` pill (global styles). */
@Component({
  selector: 'app-status-badge',
  template: `<span class="badge" [class]="tone()">{{ label() }}</span>`,
  styles: `
    :host {
      display: inline-flex;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatusBadgeComponent {
  readonly tone = input<BadgeTone>('pending');
  readonly label = input.required<string>();
}
