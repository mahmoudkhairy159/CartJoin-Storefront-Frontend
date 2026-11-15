import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { PreferencesStore } from '@core/preferences/preferences.store';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';

/**
 * `<app-cookie-consent>` — shown only when the tenant enabled
 * `cookie_consent_enabled` and no choice is stored yet. The answer lands in
 * `PreferencesStore.cookieConsent` (`essential` | `all`).
 */
@Component({
  selector: 'app-cookie-consent',
  imports: [TranslatePipe],
  template: `
    @if (show()) {
      <div class="cookie" role="dialog" [attr.aria-label]="'cookie.title' | translate">
        <b class="display">{{ 'cookie.title' | translate }}</b>
        {{ 'cookie.body' | translate }}
        <div class="row">
          <button type="button" class="btn sm" (click)="choose('essential')">
            {{ 'cookie.essential' | translate }}
          </button>
          <button type="button" class="btn sm ghost" (click)="choose('all')">
            {{ 'cookie.all' | translate }}
          </button>
        </div>
      </div>
    }
  `,
  styles: `
    .cookie {
      position: fixed;
      inset-block-end: 24px;
      inset-inline-end: 24px;
      width: min(380px, 92vw);
      background: var(--ink);
      color: var(--paper);
      padding: 20px;
      border-radius: var(--radius-lg);
      z-index: 70;
      box-shadow: var(--shadow-2);
      font-size: 14px;
      opacity: 1;

      b {
        font-size: 20px;
        font-weight: 500;
        display: block;
        margin-block-end: 8px;
      }

      .row {
        display: flex;
        gap: 8px;
        margin-block-start: 16px;
        flex-wrap: wrap;
      }

      .btn {
        border-color: var(--paper);
        background: var(--paper);
        color: var(--ink);

        &.ghost {
          background: transparent;
          color: var(--paper);
          border-color: color-mix(in srgb, var(--paper) 40%, transparent);
        }
      }
    }

    @media (max-width: 860px) {
      .cookie {
        inset-block-end: calc(16px + var(--mobile-nav-height, 0px));
        inset-inline: 16px;
        width: auto;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CookieConsentComponent {
  private readonly settings = inject(StorefrontSettingsStore);
  private readonly prefs = inject(PreferencesStore);

  readonly show = computed(
    () => !!this.settings.settings()?.cookie_consent_enabled && this.prefs.cookieConsent() === null,
  );

  choose(cookieConsent: 'essential' | 'all'): void {
    this.prefs.patch({ cookieConsent });
  }
}
