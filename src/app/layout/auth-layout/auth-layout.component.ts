import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LucideAngularModule, Moon, Sun } from 'lucide-angular';

import { I18nService } from '@core/i18n/i18n.service';
import { ThemeService } from '@core/preferences/theme.service';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { provideLucideIcons } from '@shared/icons';
import { ToastHostComponent } from '../toast-host/toast-host.component';
import { HeaderComponent } from '../header/header.component';
import { TemplateCopyComponent } from '../template-copy/template-copy.component';

/**
 * `<app-auth-layout>` — the split auth screen: an ink-dark side with the
 * "Your basket, your wallet, *your souk*." headline and the auth pages
 * (sign-in, forgot / reset password) in the light column via `<router-outlet>`.
 */
@Component({
  selector: 'app-auth-layout',
  imports: [
    RouterOutlet,
    TemplateCopyComponent,
    RouterLink,
    TranslatePipe,
    ToastHostComponent,
    LucideAngularModule,
    HeaderComponent,
  ],
  providers: [provideLucideIcons({ Sun, Moon })],
  template: `
    <div class="auth">
      <aside class="side">
        <a class="logo" routerLink="/"
          ><img
            class="cartjoin-mark"
            [src]="designLogo() || 'cartjoin-mark.svg'"
            width="32"
            height="32"
            alt=""
            aria-hidden="true"
          />
          <bdi>{{ siteName() }}</bdi>
        </a>
        <div class="copy">
          <span class="eyebrow">{{ 'authLayout.members' | translate }}</span>
          <h2 class="display">
            <span class="ln"
              ><span>{{ 'authLayout.line1' | translate }}</span></span
            >
            <span class="ln"
              ><span>{{ 'authLayout.line2' | translate }}</span></span
            >
            <span class="ln"
              ><span
                ><em>{{ 'authLayout.line3' | translate }}</em></span
              ></span
            >
          </h2>
          <p>{{ 'authLayout.blurb' | translate }}</p>
        </div>
        <div class="side-foot">
          <small>{{ 'authLayout.tenantNote' | translate }}</small>
          <div class="ctl">
            <button
              type="button"
              class="icon-btn"
              (click)="i18n.toggle()"
              [attr.aria-label]="'nav.language' | translate"
            >
              {{ i18n.language() === 'en' ? 'ع' : 'EN' }}
            </button>
            <button
              type="button"
              class="icon-btn"
              (click)="theme.toggle()"
              [attr.aria-label]="'header.toggleTheme' | translate"
            >
              <lucide-icon [name]="theme.theme() === 'noir' ? 'sun' : 'moon'" />
            </button>
          </div>
        </div>
      </aside>
      <section class="form">
        <app-header class="auth-header" />
        <app-storefront-template-copy />
        <router-outlet />
      </section>
    </div>
    <app-toast-host />
  `,
  styles: `
    :host {
      display: block;
    }

    .auth {
      display: grid;
      grid-template-columns: 1fr 1fr;
      min-height: 100vh;
      position: relative;
    }

    .side {
      background: var(--ink);
      color: var(--paper);
      padding: var(--gutter);
      padding-block-start: calc(var(--gutter) + 64px);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      position: relative;
      overflow: hidden;
      gap: 40px;
      isolation: isolate;

      .eyebrow {
        color: color-mix(in srgb, var(--paper) 60%, transparent);
      }

      h2 {
        font-size: clamp(40px, 5vw, 84px);
        color: var(--paper);
        margin-block-start: 12px;

        em {
          color: inherit;
          font-style: normal;
          font-weight: 400;
        }
      }

      p {
        opacity: 0.7;
        margin-block-start: 16px;
        max-width: 40ch;
      }
    }

    .cartjoin-mark {
      width: 32px;
      height: 32px;
      flex: 0 0 auto;
    }

    .logo {
      font-family: var(--font-display);
      font-size: 26px;
      font-weight: 500;
      letter-spacing: 0;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      color: var(--paper);
    }

    .side-foot {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;

      small {
        opacity: 0.5;
        font-size: 12px;
      }

      .ctl {
        display: flex;
        gap: 8px;
      }

      .icon-btn {
        border-color: color-mix(in srgb, var(--paper) 25%, transparent);
        color: var(--paper);
        font-size: 12px;
        font-weight: 500;

        &:hover {
          background: var(--paper);
          color: var(--ink);
        }
      }
    }

    .form {
      padding: var(--gutter);
      padding-block-start: calc(var(--gutter) + 64px);
      display: flex;
      flex-direction: column;
      justify-content: center;
      max-width: 520px;
      min-inline-size: 0;
      margin: 0 auto;
      width: 100%;
      gap: 16px;

      /* The site header rides above the auth card so guests keep nav/cart. */
      .auth-header {
        position: absolute;
        inset-block-start: 0;
        inset-inline: 0;
      }
    }

    @media (max-width: 860px) {
      .auth {
        grid-template-columns: minmax(0, 1fr);
      }

      .side {
        min-height: 280px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthLayoutComponent {
  private readonly settings = inject(StorefrontSettingsStore);
  readonly siteName = this.settings.siteName;
  readonly designLogo = this.settings.designLogo;
  readonly i18n = inject(I18nService);
  readonly theme = inject(ThemeService);
}
