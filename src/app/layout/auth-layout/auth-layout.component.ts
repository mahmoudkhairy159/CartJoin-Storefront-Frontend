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
import { LanguageSwitchComponent } from '@shared/components/language-switch/language-switch.component';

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
    LanguageSwitchComponent,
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
          <app-language-switch [full]="true" [inverse]="true" />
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
        <main id="main" class="form-main" tabindex="-1" [attr.aria-busy]="i18n.switching() || null">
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
      --focus: var(--paper);
      background: var(--ink);
      color: var(--paper);
      padding: var(--gutter);
      padding-block-start: calc(var(--gutter) + 72px);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: var(--cj-space-10);

      .eyebrow {
        color: var(--paper);
      }

      h2 {
        font-size: clamp(var(--cj-text-4xl), 4vw, var(--cj-text-5xl));
        color: var(--paper);
        margin-block-start: var(--cj-space-3);
        max-width: 14ch;
      }

      p {
        color: var(--paper);
        margin-block-start: var(--cj-space-4);
        max-width: 40ch;
      }
    }

    .copy {
      position: relative;

      &::before {
        position: absolute;
        content: '';
        inset-block-start: calc(-1 * var(--cj-space-3));
        inset-inline-start: 0;
        inline-size: var(--cj-space-5);
        border-block-start: 1px solid currentColor;
        pointer-events: none;
      }
    }

    .logo {
      display: inline-flex;
      align-items: center;
      gap: var(--cj-space-2);
      min-height: var(--cj-size-touch);
      font: 600 var(--cj-text-xl) / 1.2 var(--font-body);
      color: var(--paper);
      overflow-wrap: anywhere;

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
