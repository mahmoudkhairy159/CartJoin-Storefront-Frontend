import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';

/** A static announcement, shown only when enabled by the tenant. */
@Component({
  selector: 'app-ticker',
  template: `
    @if (settings.announcement(); as bar) {
      <div class="ticker">
        @if (bar.url) {
          <a [href]="bar.url">{{ bar.text }}</a>
        } @else {
          {{ bar.text }}
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .ticker {
      background: var(--paper-2);
      color: var(--ink-2);
      padding: 8px var(--gutter);
      font-size: 12px;
      line-height: 1.6;
      text-align: center;
      border-block-end: 1px solid var(--line);
    }
    a {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      &:hover {
        text-decoration: underline;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TickerComponent {
  readonly settings = inject(StorefrontSettingsStore);
}
