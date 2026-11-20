import { AppImageComponent } from '@cartjoin/dashboard-core/image';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { I18nService } from '@core/i18n/i18n.service';
import { ThemeService } from '@core/preferences/theme.service';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { ToastHostComponent } from '../toast-host/toast-host.component';
import { HeaderComponent } from '../header/header.component';
import { TemplateCopyComponent } from '../template-copy/template-copy.component';
import { IconComponent } from '@shared/icons';

/**
 * `<app-auth-layout>` — the split auth screen: an ink side panel with the
 * store name and a plain headline, and the auth pages (sign-in, forgot /
 * reset password) in the main column via `<router-outlet>`.
 */
@Component({
  selector: 'app-auth-layout',
  imports: [
    AppImageComponent,
    RouterOutlet,
    TemplateCopyComponent,
    RouterLink,
    TranslatePipe,
    ToastHostComponent,
    IconComponent,
    HeaderComponent,
  ],
  template: `
    @let storeName = siteName() || ('app.name' | translate);
    <a class="skip-link" href="#main">{{ 'common.skipToContent' | translate }}</a>
    <div class="auth">
      <aside class="side">
        <a class="logo" routerLink="/" [attr.aria-label]="storeName">
          @if (logoUrl(); as url) {
            <img appImage [appImagePriority]="true" [appImagePlaceholder]="true" [src]="url" alt="" height="32" />
          }
          @if (!logoUrl() || siteName()) {
            <bdi>{{ storeName }}</bdi>
          }
        </a>
        <div class="copy">
          <span class="eyebrow">{{ 'authLayout.members' | translate }}</span>
          <h2 class="display">
            {{ 'authLayout.line1' | translate }} {{ 'authLayout.line2' | translate }}
            {{ 'authLayout.line3' | translate }}
          </h2>
          <p>{{ 'authLayout.blurb' | translate }}</p>
        </div>
        <div class="side-foot">
          <button
            type="button"
            class="tool"
            (click)="i18n.toggle()"
            [attr.title]="'nav.language' | translate"
          >
            <app-icon name="languages" />
            @if (i18n.language() === 'en') {
              <span lang="ar">العربية</span>
            } @else {
              <span lang="en">English</span>
            }
          </button>
          <button
            type="button"
            class="tool"
            (click)="theme.toggle()"
            [attr.title]="'header.toggleTheme' | translate"
          >
            <app-icon [name]="theme.theme() === 'noir' ? 'sun' : 'moon'" />
            {{ (theme.theme() === 'noir' ? 'header.themeLight' : 'header.themeDark') | translate }}
          </button>
        </div>
      </aside>
      <div class="form">
        <app-header class="auth-header" />
        <main id="main" class="form-main" tabindex="-1">
          <app-storefront-template-copy />
          <router-outlet />
        </main>
      </div>
    </div>
    <app-toast-host />
  `,
  styles: `
    :host {
      display: block;
    }

    .auth {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      min-height: 100vh;
      position: relative;
    }

    .side {
      background: var(--ink);
      color: var(--paper);
      padding: var(--gutter);
      padding-block-start: calc(var(--gutter) + 72px);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: var(--cj-space-10);

      .eyebrow {
        color: color-mix(in oklab, var(--paper) 72%, var(--ink));
      }

      h2 {
        font-size: clamp(var(--cj-text-4xl), 4vw, var(--cj-text-5xl));
        color: var(--paper);
        margin-block-start: var(--cj-space-3);
        max-width: 14ch;
      }

      p {
        color: color-mix(in oklab, var(--paper) 80%, var(--ink));
        margin-block-start: var(--cj-space-4);
        max-width: 40ch;
      }
    }

    .logo {
      display: inline-flex;
      align-items: center;
      gap: var(--cj-space-2);
      min-height: var(--cj-size-touch);
      font: 600 var(--cj-text-xl) / 1.2 var(--font-body);
      color: var(--paper);

      img {
        block-size: 32px;
        inline-size: clamp(48px, 10vw, 120px);
        object-fit: contain;
      }
    }

    .side-foot {
      display: flex;
      align-items: center;
      gap: var(--cj-space-2);
      flex-wrap: wrap;
    }

    .tool {
      display: inline-flex;
      align-items: center;
      gap: var(--cj-space-2);
      min-height: var(--cj-size-touch);
      padding: 0 var(--cj-space-4);
      border-radius: var(--radius-sm);
      border: 1px solid color-mix(in oklab, var(--paper) 35%, var(--ink));
      background: transparent;
      color: var(--paper);
      font: 500 var(--cj-text-md) / 1.2 var(--font-body);
      transition:
        background-color var(--dur-fast) var(--ease),
        border-color var(--dur-fast) var(--ease);

      &:hover {
        border-color: var(--paper);
        background: color-mix(in oklab, var(--paper) 10%, var(--ink));
      }
      &:active {
        transform: scale(0.98);
      }
    }

    .form {
      padding: var(--gutter);
      padding-block-start: calc(var(--gutter) + 72px);
      display: flex;
      flex-direction: column;
      justify-content: center;
      min-inline-size: 0;

      /* The site header rides above the auth card so guests keep nav/cart. */
      .auth-header {
        position: absolute;
        inset-block-start: 0;
        inset-inline: 0;
      }
    }

    .form-main {
      display: flex;
      flex-direction: column;
      gap: var(--cj-space-4);
      width: 100%;
      max-width: 480px;
      margin-inline: auto;
      outline: none;
    }

    @media (max-width: 1023.98px) {
      .auth {
        grid-template-columns: minmax(0, 1fr);
      }

      .side {
        order: 2;
        padding-block-start: var(--gutter);
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthLayoutComponent {
  private readonly settings = inject(StorefrontSettingsStore);
  readonly siteName = this.settings.siteName;
  readonly logoUrl = this.settings.logoUrl;
  readonly i18n = inject(I18nService);
  readonly theme = inject(ThemeService);
}
