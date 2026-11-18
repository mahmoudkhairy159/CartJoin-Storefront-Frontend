import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { I18nService } from '@core/i18n/i18n.service';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';

/**
 * A static announcement, shown only when enabled by the tenant.
 *
 * Tenants author one bilingual string — Arabic and English separated by " | ".
 * The active language picks its segment; a string without the separator
 * (single-language announcement) is shown as-is for both languages.
 */
@Component({
  selector: 'app-ticker',
  template: `
    @if (settings.announcement(); as bar) {
      <div class="ticker">
        @if (bar.url) {
          <a [href]="bar.url">{{ localizedText() }}</a>
        } @else {
          {{ localizedText() }}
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
  private readonly i18n = inject(I18nService);
  readonly settings = inject(StorefrontSettingsStore);

  readonly localizedText = computed(() => {
    const bar = this.settings.announcement();
    if (!bar?.text) {
      return '';
    }
    // Arabic is authored first, English second — match the tenant's authoring
    // order rather than assuming a fixed position for either segment.
    const segments = bar.text.split('|').map((part) => part.trim());
    if (segments.length < 2) {
      return bar.text;
    }
    return this.i18n.language() === 'ar' ? (segments[0] ?? '') : (segments[1] ?? segments[0]);
  });
}
