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
      <section class="cookie" role="region" aria-labelledby="cookie-title">
        <h2 id="cookie-title" class="display">{{ 'cookie.title' | translate }}</h2>
        <p>{{ 'cookie.body' | translate }}</p>
        <div class="row">
          <button type="button" class="btn sm" (click)="choose('essential')">
            {{ 'cookie.essential' | translate }}
          </button>
          <button type="button" class="btn sm ghost" (click)="choose('all')">
            {{ 'cookie.all' | translate }}
          </button>
        </div>
      </section>
    }
  `,
  styles: `
    /* Non-modal banner: it never blocks the page or steals focus. */
    .cookie {
      position: fixed;
      inset-block-end: var(--cj-space-6);
      inset-inline-end: var(--cj-space-6);
      width: min(380px, calc(100vw - 32px));
      background: var(--elevated);
      color: var(--text);
      border: 1px solid var(--hairline);
      padding: var(--cj-space-5);
      border-radius: var(--radius-lg);
      z-index: 70;
      box-shadow: var(--shadow-3);
      font-size: var(--cj-text-md);
      animation: rise var(--dur-slow) var(--ease);

      h2 {
        font-size: var(--cj-text-xl);
        color: var(--ink);
        margin: 0 0 var(--cj-space-2);
      }

      p {
        margin: 0;
        line-height: var(--cj-leading-normal);
      }

      .row {
        display: flex;
        min-block-size: var(--cj-size-touch);
        gap: var(--cj-space-2);
        margin-block-start: var(--cj-space-4);
        flex-wrap: wrap;
      }

      .btn {
        min-height: var(--cj-size-touch);
      }
    }

    @keyframes rise {
      from {
        opacity: 0;
        transform: translateY(8px);
      }
    }

    @media (max-width: 1023.98px) {
      .cookie {
        inset-block-end: calc(var(--cj-space-4) + var(--mobile-nav-height, 0px));
        inset-inline: var(--cj-space-4);
        width: auto;

        .row {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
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
