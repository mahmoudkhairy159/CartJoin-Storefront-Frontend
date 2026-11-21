import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { IconComponent } from '@shared/icons';

let nextId = 0;

/** Collapsible filter section: sentence-case title, selected count and a chevron. */
@Component({
  selector: 'app-filter-section',
  imports: [IconComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3 class="head">
      <button type="button" [attr.aria-expanded]="open()" [attr.aria-controls]="bodyId" (click)="open.set(!open())">
        <span class="title">{{ title() }}</span>
        @if (count()) {
          <span class="count">
            {{ count() }}<span class="sr-only"> {{ 'shopFilters.selected' | translate }}</span>
          </span>
        }
        <span class="chev" aria-hidden="true"><app-icon name="chevron-down" /></span>
      </button>
    </h3>
    <div class="body" [id]="bodyId" [hidden]="!open()">
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      display: block;
      border-block-end: 1px solid var(--hairline);
      padding-block: var(--cj-space-1) var(--cj-space-3);
    }
    .head {
      margin: 0;
    }
    button {
      display: flex;
      align-items: center;
      gap: var(--cj-space-2);
      inline-size: 100%;
      min-block-size: 44px;
      padding: 0;
      background: none;
      border: 0;
      color: var(--ink);
      font: 600 var(--cj-text-md) / 1.4 var(--font-body);
      text-align: start;
      cursor: pointer;
    }
    .title {
      flex: 1;
    }
    .count {
      min-inline-size: 20px;
      block-size: 20px;
      padding-inline: 6px;
      border-radius: var(--radius-full);
      background: var(--accent-soft);
      color: var(--accent-text);
      font-size: var(--cj-text-xs);
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      display: inline-grid;
      place-items: center;
    }
    .chev {
      display: inline-grid;
      place-items: center;
      inline-size: 20px;
      color: var(--muted);
      font-size: var(--cj-text-lg);
      transition: transform var(--dur-base) var(--ease);
    }
    button[aria-expanded='false'] .chev {
      transform: rotate(-90deg);
    }
    :host-context([dir='rtl']) button[aria-expanded='false'] .chev {
      transform: rotate(90deg);
    }
    .body {
      padding-block-start: var(--cj-space-1);
    }
    @media (prefers-reduced-motion: reduce) {
      .chev {
        transition: none;
      }
    }
  `,
})
export class FilterSectionComponent {
  readonly title = input.required<string>();
  readonly count = input(0);
  readonly open = model(true);
  protected readonly bodyId = `filter-section-${++nextId}`;
}
