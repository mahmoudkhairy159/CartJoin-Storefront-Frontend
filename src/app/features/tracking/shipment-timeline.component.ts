import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { TimelineStep, timelineProgress } from './shipment-timeline';

/** Vertical parcel timeline (`.timeline` / `.tl`) with the filling rail. */
@Component({
  selector: 'app-shipment-timeline',
  imports: [DatePipe, TranslatePipe],
  template: `
    <div class="timeline">
      <div class="fill" [style.--h]="progress() + '%'"></div>
      @for (step of steps(); track step.key) {
        <div class="tl" [class]="'tl ' + step.state">
          <i></i>
          <div>
            <b>{{ step.labelKey | translate }}</b>
            @if (step.description || step.location) {
              <small
                >{{ step.description }}
                @if (step.description && step.location) {
                  ·
                }
                {{ step.location }}</small
              >
            }
          </div>
          <span class="when">
            @if (step.when) {
              {{ step.when | date: 'EEE d · HH:mm' }}
            } @else if (step.state === 'next') {
              —
            }
          </span>
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }

    .timeline {
      display: grid;
      gap: 0;
      margin-block-start: 20px;
      position: relative;

      &::before {
        content: '';
        position: absolute;
        inset-block-start: 8px;
        inset-block-end: 8px;
        inset-inline-start: 9px;
        width: 2px;
        background: var(--line);
      }

      .fill {
        position: absolute;
        inset-block-start: 8px;
        inset-inline-start: 9px;
        width: 2px;
        height: var(--h, 0%);
        background: var(--accent-2);
        transition:
          color 160ms var(--ease),
          background-color 160ms var(--ease),
          border-color 160ms var(--ease),
          opacity 160ms var(--ease);
      }
    }

    .tl {
      display: grid;
      grid-template-columns: 20px 1fr auto;
      gap: 16px;
      padding: 12px 0;
      align-items: start;

      i {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        background: var(--paper-3);
        border: 2px solid var(--line);
        position: relative;
        z-index: 1;
      }

      &.done i {
        background: var(--accent-2);
        border-color: var(--accent-2);

        &::after {
          content: '';
          position: absolute;
          inset: 5px;
          border-radius: 50%;
          background: var(--paper);
        }
      }

      &.now i {
        background: var(--accent);
        border-color: var(--accent);
      }

      &.next {
        opacity: 0.45;
      }

      b {
        display: block;
        font-size: 15px;
      }

      small {
        color: var(--ink-2);
        font-size: 12px;
      }

      .when {
        font-size: 12px;
        color: var(--ink-2);
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShipmentTimelineComponent {
  readonly steps = input.required<TimelineStep[]>();
  readonly progress = computed(() => timelineProgress(this.steps()));
}
