import { ChangeDetectionStrategy, Component, CUSTOM_ELEMENTS_SCHEMA, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { I18nService } from '@core/i18n/i18n.service';
import { ThemeService } from '@core/preferences/theme.service';
import { StorefrontDesignPreviewService } from '@core/state/storefront-design-preview.service';

@Component({
  selector: 'app-root',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [RouterOutlet, TranslatePipe],
  template: `
    @if (navigation()) {
      <cj-page-loader></cj-page-loader>
    }
    @if (preview.state(); as state) {
      <aside class="preview-bar">
        <strong role="status">{{ 'designPreview.' + state | translate }}</strong>
        @if (state === 'applied') {
          <button
            type="button"
            class="btn sm ghost"
            [attr.aria-label]="'nav.language' | translate"
            (click)="i18n.use(i18n.language() === 'en' ? 'ar' : 'en', false)"
          >
            {{ i18n.language() === 'en' ? 'العربية' : 'English' }}
          </button>
          <button
            type="button"
            class="btn sm ghost"
            (click)="theme.set(theme.theme() === 'noir' ? 'ivory' : 'noir', false)"
          >
            {{ 'header.toggleTheme' | translate }}
          </button>
        }
      </aside>
    }
    <div class="storefront" [attr.inert]="preview.state() ? '' : null">
      <router-outlet />
    </div>
  `,
  styles: `
    .storefront {
      display: contents;
    }
    .preview-bar {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
      padding-block: 10px;
      padding-inline: var(--gutter);
      color: var(--ink);
      background: var(--paper);
      border-block-end: 1px solid var(--line);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly navigation = inject(Router).currentNavigation;
  readonly preview = inject(StorefrontDesignPreviewService);
  readonly i18n = inject(I18nService);
  readonly theme = inject(ThemeService);
}
