import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';

const REPEATS = [0, 1, 2, 3, 4, 5];

/**
 * `<app-ticker>` — the announcement marquee from
 * `storefront/settings.announcement_bar`. Renders nothing when disabled.
 * Two identical halves scroll for a seamless loop; hover pauses.
 */
@Component({
  selector: 'app-ticker',
  template: `
    @if (settings.announcement(); as bar) {
      <div class="ticker" role="marquee">
        <div class="ticker-track">
          <span>
            @for (i of repeats; track i) {
              <i></i>
              @if (bar.link_url) {
                <a [href]="bar.link_url">{{ bar.text }}</a>
              } @else {
                {{ bar.text }}
              }
            }
          </span>
          <span aria-hidden="true">
            @for (i of repeats; track i) {
              <i></i>{{ bar.text }}
            }
          </span>
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }

    .ticker {
      background: var(--ink);
      color: var(--paper);
      font-size: 12px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      overflow: hidden;
      white-space: nowrap;
      height: 34px;
      display: flex;
      align-items: center;

      &:hover .ticker-track {
        animation-play-state: paused;
      }
    }

    .ticker-track {
      display: inline-flex;
      animation: tick 40s linear infinite;
    }

    :host-context(html[dir='rtl']) .ticker-track {
      animation-name: tick-rtl;
    }

    span {
      padding-inline: 28px;
      display: inline-flex;
      align-items: center;
      gap: 28px;
    }

    i {
      display: inline-block;
      width: 6px;
      height: 6px;
      background: var(--accent);
      border-radius: 50%;
      flex: none;
    }

    a:hover {
      text-decoration: underline;
    }

    @keyframes tick {
      to {
        transform: translateX(-50%);
      }
    }

    @keyframes tick-rtl {
      to {
        transform: translateX(50%);
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TickerComponent {
  readonly settings = inject(StorefrontSettingsStore);
  readonly repeats = REPEATS;
}
