import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export type SkeletonKind = 'card' | 'line' | 'block';

/**
 * `<app-skeleton kind count>` — loading placeholders (never a spinner).
 * `card` mirrors a product card (4/5 photo + three lines) and flows into the
 * parent grid thanks to `display: contents`; `line` is a text row; `block`
 * a rounded rectangle that fills its container.
 */
@Component({
  selector: 'app-skeleton',
  template: `
    @for (i of items(); track i) {
      @switch (kind()) {
        @case ('card') {
          <div class="sk-card" aria-hidden="true">
            <div class="skel ph"></div>
            <div class="skel l1"></div>
            <div class="skel l2"></div>
            <div class="skel l3"></div>
          </div>
        }
        @case ('line') {
          <div class="skel line" aria-hidden="true"></div>
        }
        @default {
          <div class="skel block" aria-hidden="true"></div>
        }
      }
    }
  `,
  styles: `
    :host {
      display: contents;
    }

    .sk-card {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .ph {
      aspect-ratio: 4/5;
      border-radius: var(--radius-md);
    }

    .l1 {
      height: 16px;
      width: 75%;
    }

    .l2 {
      height: 12px;
      width: 45%;
    }

    .l3 {
      height: 16px;
      width: 30%;
    }

    .line {
      height: 14px;
      width: 100%;
      margin-block: 8px;
    }

    .block {
      width: 100%;
      min-height: 120px;
      height: 100%;
      border-radius: var(--radius-md);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SkeletonComponent {
  readonly kind = input<SkeletonKind>('block');
  readonly count = input(1);

  readonly items = computed(() => Array.from({ length: Math.max(1, this.count()) }, (_, i) => i));
}
